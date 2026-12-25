import { getSellerHeldEarnings } from "../../../services/earningHoldService";
import { fixGstPayerOfPastItems } from "../../../services/gstService";
import { parseSellerRadius } from "../../../services/radiusSettingsService";
import { Request, Response } from "express";
import Seller from "../../../models/Seller";
import AppSettings from "../../../models/AppSettings";
import { asyncHandler } from "../../../utils/asyncHandler";
import { notifySellerAccountStatus } from "../../../services/notificationService";

/**
 * Get all sellers (Admin only)
 */
export const getAllSellers = asyncHandler(
  async (req: Request, res: Response) => {
    const { status, search } = req.query;

    // Build query
    const query: any = {};
    if (status) {
      query.status = status;
    }
    if (search) {
      query.$or = [
        { sellerName: { $regex: search, $options: "i" } },
        { storeName: { $regex: search, $options: "i" } },
        { email: { $regex: search, $options: "i" } },
        { mobile: { $regex: search, $options: "i" } },
      ];
    }

    const sellers = await Seller.find(query)
      .select("-password +aadharNumber") // Exclude password
      .sort({ createdAt: -1 }); // Sort by newest first

    return res.status(200).json({
      success: true,
      message: "Sellers fetched successfully",
      data: sellers,
    });
  }
);

/**
 * Get seller by ID
 */
export const getSellerById = asyncHandler(
  async (req: Request, res: Response) => {
    const { id } = req.params;

    const seller = await Seller.findById(id).select("-password +aadharNumber");

    if (!seller) {
      return res.status(404).json({
        success: false,
        message: "Seller not found",
      });
    }

    return res.status(200).json({
      success: true,
      message: "Seller fetched successfully",
      data: { ...seller.toObject(), heldEarnings: await getSellerHeldEarnings(id) },
    });
  }
);

/**
 * Update seller status (Approve/Reject)
 */
export const updateSellerStatus = asyncHandler(
  async (req: Request, res: Response) => {
    const { id } = req.params;
    const { status, rejectionReason } = req.body;

    if (!status || !["Approved", "Pending", "Rejected"].includes(status)) {
      return res.status(400).json({
        success: false,
        message: "Valid status is required (Approved, Pending, or Rejected)",
      });
    }

    const sellerToUpdate = await Seller.findById(id);
    if (!sellerToUpdate) {
      return res.status(404).json({
        success: false,
        message: "Seller not found",
      });
    }

    const updateFields: any = { status };
    // Approving or rejecting closes an open document re-verification
    if (status === "Approved" || status === "Rejected") {
      updateFields.$unset = { documentReview: 1 };
    }
    if (status === "Rejected" && rejectionReason) {
      updateFields.rejectionReason = rejectionReason;
    } else if (status === "Approved") {
      updateFields.rejectionReason = ""; // Clear rejection reason on approval
      if (sellerToUpdate.businessModel === "Subscription" && sellerToUpdate.subscriptionStatus !== "Active") {
        updateFields.status = "Payment Pending";
      }
    }

    const seller = await Seller.findByIdAndUpdate(
      id,
      updateFields,
      { new: true, runValidators: true }
    ).select("-password");

    if (!seller) {
      return res.status(404).json({
        success: false,
        message: "Seller not found",
      });
    }

    await notifySellerAccountStatus(id, sellerToUpdate.status, seller.status, rejectionReason);

    return res.status(200).json({
      success: true,
      message: `Seller status updated to ${status}`,
      data: seller,
    });
  }
);

/**
 * Update seller details
 */
export const updateSeller = asyncHandler(
  async (req: Request, res: Response) => {
    const { id } = req.params;
    const updateData = req.body;

    // Remove password from update data if present
    delete updateData.password;

    // Validate mobile number
    if (updateData.mobile !== undefined) {
      if (!updateData.mobile) {
        return res.status(400).json({
          success: false,
          message: "Mobile number is required",
        });
      }

      if (updateData.mobile.length !== 10) {
        return res.status(400).json({
          success: false,
          message: "Mobile number must be exactly 10 digits",
        });
      }

      if (!/^[6-9]\d{9}$/.test(updateData.mobile)) {
        return res.status(400).json({
          success: false,
          message: "Please enter a valid phone number",
        });
      }

      // Check for duplicates
      const existingSeller = await Seller.findOne({ mobile: updateData.mobile, _id: { $ne: id } });
      if (existingSeller) {
        return res.status(400).json({
          success: false,
          message: "Phone number is already in use by another seller.",
        });
      }
    }

    // Handle location update (convert lat/lng to GeoJSON)
    if (updateData.latitude && updateData.longitude) {
      const latitude = parseFloat(updateData.latitude);
      const longitude = parseFloat(updateData.longitude);

      if (!isNaN(latitude) && !isNaN(longitude)) {
        // Update GeoJSON location for geospatial queries
        updateData.location = {
          type: "Point",
          coordinates: [longitude, latitude], // MongoDB GeoJSON: [longitude, latitude]
        };
        // Ensure string fields are also synchronized
        updateData.latitude = latitude.toString();
        updateData.longitude = longitude.toString();
      }
    }

    // Handle serviceRadiusKm update
    if (
      updateData.serviceRadiusKm !== undefined &&
      updateData.serviceRadiusKm !== null &&
      updateData.serviceRadiusKm !== ""
    ) {
      const { radius, error } = await parseSellerRadius(updateData.serviceRadiusKm);
      if (error) {
        return res.status(400).json({ success: false, message: error });
      }
      updateData.serviceRadiusKm = radius; // Ensure it's saved as a number
    } else if (
      updateData.serviceRadiusKm === "" ||
      updateData.serviceRadiusKm === null
    ) {
      // If empty string or null is sent, remove it from updates to keep existing value
      delete updateData.serviceRadiusKm;
    }

    if (["gstNumber", "taxNumber", "gstDocument"].some((key) => updateData[key] !== undefined)) {
      await fixGstPayerOfPastItems(id);
    }

    const previous = updateData.status
      ? await Seller.findById(id).select("status")
      : null;

    const seller = await Seller.findByIdAndUpdate(id, updateData, {
      new: true,
      runValidators: true,
    }).select("-password +aadharNumber");

    if (!seller) {
      return res.status(404).json({
        success: false,
        message: "Seller not found",
      });
    }

    if (previous) {
      await notifySellerAccountStatus(id, previous.status, seller.status, seller.rejectionReason);
    }

    return res.status(200).json({
      success: true,
      message: "Seller updated successfully",
      data: seller,
    });
  }
);

/**
 * Delete seller
 */
export const deleteSeller = asyncHandler(
  async (req: Request, res: Response) => {
    const { id } = req.params;

    const seller = await Seller.findByIdAndDelete(id);

    if (!seller) {
      return res.status(404).json({
        success: false,
        message: "Seller not found",
      });
    }

    // Emit socket event to notify the seller in real-time
    const io = req.app.get("io");
    if (io) {
      io.to(`seller-${id}`).emit("seller-account-deleted", {
        message: "Your seller account has been deleted by Vrushahi Platform."
      });
    }

    return res.status(200).json({
      success: true,
      message: "Seller deleted successfully",
    });
  }
);

/**
 * Block seller
 */
export const blockSeller = asyncHandler(
  async (req: Request, res: Response) => {
    const { id } = req.params;
    const { reason } = req.body;

    if (!reason || reason.trim() === "") {
      return res.status(400).json({
        success: false,
        message: "Block reason is required",
      });
    }

    const seller = await Seller.findById(id);

    if (!seller) {
      return res.status(404).json({
        success: false,
        message: "Seller not found",
      });
    }

    // Remember where the seller was, so unblocking does not skip a pending review
    if (seller.status !== "Blocked" && seller.status !== "Deleted") {
      seller.statusBeforeBlock = seller.status;
    }
    seller.status = "Blocked";
    seller.blockReason = reason;
    await seller.save();

    // Fetch support info for the notification
    const settings = await AppSettings.findOne();
    const supportEmail = settings?.supportEmail || "support@vrushahi.com";
    const supportPhone = settings?.supportPhone || "+91 9999999999";

    // Emit socket event to notify the seller in real-time
    const io = req.app.get("io");
    if (io) {
      io.to(`seller-${id}`).emit("seller-account-blocked", {
        message: "Your account has been blocked by Vrushahi Platform.",
        reason: reason,
        supportEmail,
        supportPhone,
      });
    }

    return res.status(200).json({
      success: true,
      message: "Seller blocked successfully",
    });
  }
);


/**
 * Unblock seller
 */
export const unblockSeller = asyncHandler(
  async (req: Request, res: Response) => {
    const { id } = req.params;

    const seller = await Seller.findById(id);

    if (!seller) {
      return res.status(404).json({
        success: false,
        message: "Seller not found",
      });
    }

    if (seller.status !== "Blocked") {
      return res.status(400).json({
        success: false,
        message: "Seller is not blocked",
      });
    }

    // Return to the status the seller had before the block. Sellers blocked
    // before this was recorded fall back to Approved, unless a document
    // re-verification is still open.
    seller.status = (seller.statusBeforeBlock ||
      (seller.documentReview ? "Pending" : "Approved")) as typeof seller.status;
    seller.statusBeforeBlock = undefined;
    seller.blockReason = undefined;
    await seller.save();

    // Emit socket event to notify the seller in real-time
    const io = req.app.get("io");
    if (io) {
      io.to(`seller-${id}`).emit("seller-account-unblocked", {
        message: "Your account has been unblocked by Vrushahi Platform.",
      });
    }

    return res.status(200).json({
      success: true,
      message: "Seller unblocked successfully",
    });
  }
);


