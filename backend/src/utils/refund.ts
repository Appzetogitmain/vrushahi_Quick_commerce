/** What a customer may see about the refund of their order, or null when there is none */
export const getCustomerRefund = (order: any) => {
  const status = order?.adminRefundStatus;
  if (status !== "Pending" && status !== "Refunded") return null;
  const isRefunded = status === "Refunded";
  const reference = isRefunded ? order.adminRefundReference || "" : "";
  return {
    status,
    // While pending, what was refunded so far is already back
    amount: isRefunded ? order.adminRefundAmount ?? order.total ?? 0 : (order.total ?? 0) - (order.adminRefundAmount ?? 0),
    reference,
    refundedAt: isRefunded ? order.adminRefundedAt || null : null,
    // Razorpay refunds go back to where the customer paid from; the admin sends the others by hand
    toOriginalPayment: reference.startsWith("rfnd_"),
  };
};
