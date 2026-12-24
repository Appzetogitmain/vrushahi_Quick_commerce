import mongoose from "mongoose";
import Product from "../models/Product";
import Seller from "../models/Seller";

export interface ClosedShopProduct {
  productId: string;
  storeName: string;
}

/**
 * The given products whose shop is closed right now.
 * A shop without the setting counts as open, as everywhere else.
 */
export async function getClosedShopProducts(productIds: any[]): Promise<ClosedShopProduct[]> {
  const ids = productIds.filter((id) => mongoose.isValidObjectId(id));
  if (ids.length === 0) return [];

  const products = await Product.find({ _id: { $in: ids } }).select("seller").lean();
  const closedSellers = await Seller.find({
    _id: { $in: products.map((product) => product.seller) },
    isShopOpen: false,
  }).select("storeName").lean();
  const closedNames = new Map(
    closedSellers.map((seller) => [String(seller._id), seller.storeName || "This shop"])
  );

  return products
    .filter((product) => closedNames.has(String(product.seller)))
    .map((product) => ({
      productId: String(product._id),
      storeName: closedNames.get(String(product.seller))!,
    }));
}
