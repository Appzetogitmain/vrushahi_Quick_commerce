import type { GatewayRefund, Order } from "../../../services/api/admin/adminOrderService";

/** Set on an order while its automatic refund is being sent */
const REFUND_LOCK = "AUTO_REFUND_IN_PROGRESS";

export const getMainOrderNumber = (order: Order) =>
  (typeof order.parentOrder === "object" && order.parentOrder?.orderNumber) || order.orderNumber;

export const getStoreNames = (order: Order) => {
  const names = (order.items || []).map((item: any) => item?.seller?.storeName).filter(Boolean);
  return [...new Set<string>(names)].join(", ");
};

export const isRefundInProgress = (order: Order) =>
  order.adminRefundStatus === "Pending" && order.adminRefundReference === REFUND_LOCK;

/** What this store order still has to give back, or gave back */
export const getRefundAmount = (order: Order) =>
  order.adminRefundStatus === "Refunded"
    ? order.adminRefundAmount ?? order.total ?? 0
    : (order.total ?? 0) - (order.adminRefundAmount ?? 0);

export const GATEWAY_REFUND_LABELS: Record<GatewayRefund["status"], { text: string; className: string }> = {
  pending: { text: "Sent, waiting for Razorpay", className: "bg-amber-100 text-amber-800" },
  processed: { text: "Confirmed by Razorpay", className: "bg-green-100 text-green-800" },
  failed: { text: "Failed", className: "bg-red-100 text-red-800" },
};
