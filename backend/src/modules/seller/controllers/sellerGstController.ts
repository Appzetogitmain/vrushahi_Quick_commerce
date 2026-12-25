import { Request, Response } from "express";
import { asyncHandler } from "../../../utils/asyncHandler";
import {
  getSellerGst,
  recoverGstPayments,
  startGstPayment,
  verifyGstPayment,
} from "../../../services/gstService";

/** GST the seller owes the admin, product by product */
export const getMyGst = asyncHandler(async (req: Request, res: Response) => {
  const sellerId = req.user!.userId;
  await recoverGstPayments(sellerId);
  return res.status(200).json({ success: true, message: "GST fetched", data: await getSellerGst(sellerId) });
});

/** Start paying GST through Razorpay */
export const createPayment = asyncHandler(async (req: Request, res: Response) => {
  const { amount } = req.body;
  try {
    const data = await startGstPayment(req.user!.userId, amount === undefined ? undefined : Number(amount));
    return res.status(201).json({ success: true, message: "Payment started", data });
  } catch (error: any) {
    if (error.isGstError) return res.status(400).json({ success: false, message: error.message });
    throw error;
  }
});

/** Confirm a Razorpay payment */
export const verifyPayment = asyncHandler(async (req: Request, res: Response) => {
  const sellerId = req.user!.userId;
  const { razorpayOrderId, razorpayPaymentId, razorpaySignature } = req.body;
  if (![razorpayOrderId, razorpayPaymentId, razorpaySignature].every((v) => typeof v === "string" && v)) {
    return res.status(400).json({ success: false, message: "Missing payment details" });
  }
  try {
    await verifyGstPayment(sellerId, { razorpayOrderId, razorpayPaymentId, razorpaySignature });
  } catch (error: any) {
    if (error.isGstError) return res.status(400).json({ success: false, message: error.message });
    throw error;
  }
  return res.status(200).json({ success: true, message: "GST paid", data: await getSellerGst(sellerId) });
});
