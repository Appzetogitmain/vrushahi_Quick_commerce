import { Request, Response } from "express";
import mongoose from "mongoose";
import { asyncHandler } from "../../../utils/asyncHandler";
import { collectGst, getGstOverview, getSellerGst } from "../../../services/gstService";

/** GST due, collected and pending of all sellers */
export const getOverview = asyncHandler(async (_req: Request, res: Response) => {
  return res.status(200).json({ success: true, message: "GST fetched", data: await getGstOverview() });
});

/** Product-wise GST and payments of one seller */
export const getSeller = asyncHandler(async (req: Request, res: Response) => {
  const { sellerId } = req.params;
  if (!mongoose.isValidObjectId(sellerId)) {
    return res.status(400).json({ success: false, message: "Invalid seller" });
  }
  try {
    return res.status(200).json({ success: true, message: "GST fetched", data: await getSellerGst(sellerId) });
  } catch (error: any) {
    if (error.isGstError) return res.status(404).json({ success: false, message: error.message });
    throw error;
  }
});

/** Deduct GST from the seller's earnings, or record cash received */
export const collect = asyncHandler(async (req: Request, res: Response) => {
  const { sellerId } = req.params;
  const { amount, method, note } = req.body;
  if (!mongoose.isValidObjectId(sellerId)) {
    return res.status(400).json({ success: false, message: "Invalid seller" });
  }
  if (method !== "Earnings" && method !== "Cash") {
    return res.status(400).json({ success: false, message: "Method must be Earnings or Cash" });
  }
  try {
    await collectGst({
      sellerId,
      method,
      amount: Number(amount),
      adminId: (req as any).user.userId,
      note: note ? String(note).slice(0, 300) : undefined,
    });
  } catch (error: any) {
    if (error.isGstError) return res.status(400).json({ success: false, message: error.message });
    throw error;
  }
  return res.status(200).json({ success: true, message: "GST collected", data: await getSellerGst(sellerId) });
});
