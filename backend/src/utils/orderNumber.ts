import mongoose from "mongoose";

/**
 * The order id people see (ORD-12345678), the same in every app, push and invoice.
 * The database id is for links and lookups only and must never be shown.
 */
export function getOrderNumber(order: any): string {
  if (order?.orderNumber) return order.orderNumber;
  const id = String(order?._id || order || "");
  return id ? `ORD-${id.slice(-8).toUpperCase()}` : "N/A";
}

/** Order number when only the order's database id is at hand */
export async function findOrderNumber(orderId: any): Promise<string> {
  const id = orderId?._id || orderId;
  // Subscription and GST payments use a receipt number here, not an order
  if (!mongoose.isValidObjectId(id)) return getOrderNumber(id);
  const order = await mongoose.model("Order").findById(id).select("orderNumber").lean();
  return getOrderNumber(order || id);
}

const DATABASE_ID = /\b[a-f0-9]{24}\b/gi;

/**
 * Wallet entries saved earlier have database ids in their text. Show the order
 * number instead; the saved entries themselves are not changed.
 */
export async function withReadableDescriptions(transactions: any[]): Promise<any[]> {
  const plain = transactions.map((t) => (t?.toObject ? t.toObject() : t));
  const ids = [...new Set(plain.flatMap((t) => String(t.description || "").match(DATABASE_ID) || []))];
  if (ids.length === 0) return plain;

  const [orders, returns] = await Promise.all([
    mongoose.model("Order").find({ _id: { $in: ids } }).select("orderNumber").lean(),
    mongoose.model("Return").find({ _id: { $in: ids } }).select("order").populate("order", "orderNumber").lean(),
  ]);
  const orderNumbers = new Map(orders.map((o: any) => [String(o._id), getOrderNumber(o)]));
  const returnOrderNumbers = new Map(
    returns.filter((r: any) => r.order).map((r: any) => [String(r._id), getOrderNumber(r.order)])
  );

  return plain.map((t) => ({
    ...t,
    description: String(t.description || "")
      .replace(/order item [a-f0-9]{24}/gi, "item")
      .replace(/for return ([a-f0-9]{24})/gi, (text, id) =>
        returnOrderNumbers.has(id) ? `for Order #${returnOrderNumbers.get(id)}` : text)
      .replace(DATABASE_ID, (id) => orderNumbers.get(id) || `#${id.slice(-8).toUpperCase()}`),
  }));
}
