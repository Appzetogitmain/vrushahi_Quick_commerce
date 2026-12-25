import api from "./config";

export interface GstTotals {
  due: number;
  collected: number;
  pending: number;
  /** Paid for items that were returned later; it covers the next GST due */
  credit: number;
  /** GST of sellers with their own GST number; they pay it to the government themselves */
  ownGst: number;
}

export interface GstSellerRow extends GstTotals {
  sellerId: string;
  storeName: string;
  sellerName: string;
  mobile: string;
  /** The seller's own valid GST number; empty when they sell under the admin's */
  ownGstin: string;
  availableEarnings: number;
  taxedSales: number;
}

export interface GstProductRow {
  key: string;
  productName: string;
  variationName: string;
  gstRate: number;
  paidBy: "Admin" | "Seller";
  quantity: number;
  sales: number;
  due: number;
  collected: number;
  pending: number;
}

export interface GstPaymentRow {
  _id: string;
  amount: number;
  method: "Earnings" | "Cash" | "Razorpay";
  note?: string;
  razorpayPaymentId?: string;
  paidAt: string;
}

export interface SellerGst {
  totals: GstTotals;
  ownGstin: string;
  /** A GST number was entered, but it is not valid or has no certificate */
  gstinNotAccepted: boolean;
  availableEarnings: number;
  products: GstProductRow[];
  payments: GstPaymentRow[];
}

export const formatRupees = (amount: number) =>
  `₹${amount.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

// Admin
export const getGstOverview = async (): Promise<{ totals: GstTotals; sellers: GstSellerRow[] }> =>
  (await api.get("/admin/wallet/gst")).data.data;

export const getGstOfSeller = async (sellerId: string): Promise<SellerGst> =>
  (await api.get(`/admin/wallet/gst/${sellerId}`)).data.data;

export const collectGst = async (
  sellerId: string,
  body: { amount: number; method: "Earnings" | "Cash"; note?: string }
): Promise<SellerGst> => (await api.post(`/admin/wallet/gst/${sellerId}/collect`, body)).data.data;

// Seller
export const getMyGst = async (): Promise<SellerGst> => (await api.get("/seller/wallet/gst")).data.data;

export const startGstPayment = async (
  amount: number
): Promise<{ razorpayOrderId: string; razorpayKey: string; amount: number; currency: string }> =>
  (await api.post("/seller/wallet/gst/pay", { amount })).data.data;

export const verifyGstPayment = async (body: {
  razorpayOrderId: string;
  razorpayPaymentId: string;
  razorpaySignature: string;
}): Promise<SellerGst> => (await api.post("/seller/wallet/gst/verify", body)).data.data;
