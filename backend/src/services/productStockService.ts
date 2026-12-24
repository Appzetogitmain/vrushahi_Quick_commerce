import mongoose from "mongoose";
import Product from "../models/Product";
import OrderItem from "../models/OrderItem";

type Session = mongoose.ClientSession | null;

/** A stock problem the customer can act on; its message is safe to show. */
export class StockError extends Error {
  isStockError = true;
}

const isObjectId = (value: string) => /^[a-f\d]{24}$/i.test(value);

/** Name of a product variant as shown to people, e.g. "500 g" */
export const getVariationName = (variation: any): string =>
  variation?.title ||
  variation?.value ||
  variation?.pack ||
  (variation?.name !== "Variation" && variation?.name) ||
  "";

/** Variant name of an order item, never a raw database id */
export const getOrderItemVariationName = (item: any): string =>
  item?.variationName ||
  (item?.variation && !isObjectId(String(item.variation)) ? String(item.variation) : "");

/** Position of the variant an id or name refers to, or -1 */
const findVariationIndex = (variations: any[], selector: unknown): number => {
  if (!selector) return -1;
  const wanted = String(selector);
  const byId = variations.findIndex((v) => v._id && String(v._id) === wanted);
  if (byId !== -1) return byId;
  const byLabel = variations.findIndex((v) => [v.value, v.title, v.pack].includes(wanted));
  if (byLabel !== -1) return byLabel;
  return variations.findIndex((v) => v.name && v.name !== "Variation" && v.name === wanted);
};

/** Filter and field that address exactly one variant, even if the list is reordered meanwhile */
const addressVariation = (variation: any, index: number, minStock?: number) => {
  const enough = minStock === undefined ? {} : { stock: { $gte: minStock } };
  if (variation._id) {
    return {
      filter: { variations: { $elemMatch: { _id: variation._id, ...enough } } },
      stockField: "variations.$.stock",
    };
  }
  // Very old products may have variants without an id
  return {
    filter: {
      [`variations.${index}.value`]: variation.value,
      ...(minStock === undefined ? {} : { [`variations.${index}.stock`]: { $gte: minStock } }),
    },
    stockField: `variations.${index}.stock`,
  };
};

/**
 * Take stock for an order from exactly the chosen variant.
 * Throws a StockError if that variant does not have enough left.
 */
export const takeProductStock = async (
  productId: any,
  quantity: number,
  selector: unknown,
  session: Session
) => {
  const current: any = await Product.findById(productId).session(session).lean();
  if (!current) {
    throw new StockError("A product in your cart is no longer available. Please remove it and try again.");
  }

  const variations: any[] = current.variations || [];
  let variation: any = null;
  let filter: any = { stock: { $gte: quantity } };
  let change: any = { stock: -quantity };
  let available = Number(current.stock) || 0;

  if (variations.length > 0) {
    // Without a chosen variant the app shows and sells the first one
    const index = selector ? findVariationIndex(variations, selector) : 0;
    if (index === -1) {
      throw new StockError(
        `The selected option of ${current.productName} is no longer available. Please remove it and add it again.`
      );
    }
    variation = variations[index];
    available = variation.status === "Sold out" ? 0 : Number(variation.stock) || 0;
    const address = addressVariation(variation, index, quantity);
    filter = address.filter;
    change = { [address.stockField]: -quantity, stock: -quantity };
  }

  const product =
    available >= quantity
      ? await Product.findOneAndUpdate(
          { _id: productId, ...filter },
          { $inc: change },
          { new: true, session: session || undefined }
        )
      : null;

  if (!product) {
    const name = [current.productName, getVariationName(variation)].filter(Boolean).join(" - ");
    throw new StockError(
      available > 0 && available < quantity
        ? `Only ${available} left of ${name}. Please reduce the quantity.`
        : `${name} is out of stock. Please remove it from your cart.`
    );
  }

  return { product, variation };
};

/**
 * Put the stock of a cancelled order item back on the variant it was sold from.
 * Safe to call more than once: each item is only ever returned a single time.
 */
export const returnOrderItemStock = async (orderItemId: any, session: Session = null) => {
  const options = { session: session || undefined };
  const item: any = await OrderItem.findOneAndUpdate(
    { _id: orderItemId, status: { $ne: "Cancelled" }, stockReturned: { $ne: true } },
    { $set: { stockReturned: true } },
    { new: true, ...options }
  );
  if (!item) return;

  try {
    const product: any = await Product.findById(item.product).session(session).lean();
    if (!product) return;

    const variations: any[] = product.variations || [];
    if (variations.length === 0) {
      await Product.updateOne({ _id: product._id }, { $inc: { stock: item.quantity } }, options);
      return;
    }

    let index = item.variation ? findVariationIndex(variations, item.variation) : 0;
    if (index === -1) index = findVariationIndex(variations, item.variationName);
    if (index === -1) {
      // The seller removed this variant; adding it to another one would oversell that one
      console.warn(`Stock of order item ${item._id} not returned: its variant no longer exists`);
      return;
    }

    const { filter, stockField } = addressVariation(variations[index], index);
    await Product.updateOne(
      { _id: product._id, ...filter },
      { $inc: { [stockField]: item.quantity, stock: item.quantity } },
      options
    );
  } catch (error) {
    // Inside a transaction everything is rolled back anyway
    if (!session) await OrderItem.updateOne({ _id: item._id }, { $set: { stockReturned: false } });
    throw error;
  }
};
