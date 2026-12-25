import { Request, Response } from "express";
import { asyncHandler } from "../../../utils/asyncHandler";
import AppSettings from "../../../models/AppSettings";
import { notifySellersOfMaxRadius } from "../../../services/radiusSettingsService";
import { isValidGstin, normalizeGstin } from "../../../utils/gst";
import PaymentMethod from "../../../models/PaymentMethod";

/**
 * Get app settings
 */
export const getAppSettings = asyncHandler(
  async (_req: Request, res: Response) => {
    let settings = await AppSettings.findOne();

    // Create default settings if none exist
    if (!settings) {
      settings = await AppSettings.create({
        appName: "Kosil",
        contactEmail: "contact@kosil.com",
        contactPhone: "1234567890",
      });
    }

    return res.status(200).json({
      success: true,
      message: "App settings fetched successfully",
      data: settings,
    });
  }
);

/**
 * Update app settings
 */
export const updateAppSettings = asyncHandler(
  async (req: Request, res: Response) => {
    const updateData = req.body;
    updateData.updatedBy = req.user?.userId;

    let settings = await AppSettings.findOne();
    const previousMaxSellerRadius = settings?.maxSellerRadiusKm;

    const priorityRadius = Number(updateData.riderPriorityRadiusKm ?? settings?.riderPriorityRadiusKm ?? 7);
    const maxRadius = Number(updateData.riderMaxRadiusKm ?? settings?.riderMaxRadiusKm ?? 25);
    if (priorityRadius > maxRadius) {
      return res.status(400).json({
        success: false,
        message: "Rider priority radius cannot be more than the maximum search radius",
      });
    }

    if (updateData.companyGstin !== undefined) {
      updateData.companyGstin = normalizeGstin(updateData.companyGstin);
      if (updateData.companyGstin && !isValidGstin(updateData.companyGstin)) {
        return res.status(400).json({
          success: false,
          message: "Your GST number is not valid. Please check it against your GST certificate.",
        });
      }
    }

    if (!settings) {
      settings = await AppSettings.create(updateData);
    } else {
      settings = await AppSettings.findOneAndUpdate({}, updateData, {
        new: true,
        runValidators: true,
      });
    }

    // Applies to every seller straight away; let them know in the background
    if (settings && settings.maxSellerRadiusKm !== previousMaxSellerRadius) {
      notifySellersOfMaxRadius(settings.maxSellerRadiusKm).catch((err) =>
        console.error("Error notifying sellers of the new radius:", err)
      );
    }

    return res.status(200).json({
      success: true,
      message: "App settings updated successfully",
      data: settings,
    });
  }
);

/**
 * Get payment methods
 */
export const getPaymentMethods = asyncHandler(
  async (_req: Request, res: Response) => {
    const paymentMethods = await PaymentMethod.find().sort({ order: 1 });

    return res.status(200).json({
      success: true,
      message: "Payment methods fetched successfully",
      data: paymentMethods,
    });
  }
);

/**
 * Update payment methods
 */
export const updatePaymentMethods = asyncHandler(
  async (req: Request, res: Response) => {
    const { paymentMethods } = req.body; // Array of payment method objects

    if (!Array.isArray(paymentMethods)) {
      return res.status(400).json({
        success: false,
        message: "Payment methods array is required",
      });
    }

    // Update or create each payment method
    const updatePromises = paymentMethods.map((pm: any) =>
      PaymentMethod.findOneAndUpdate({ name: pm.name }, pm, {
        upsert: true,
        new: true,
        runValidators: true,
      })
    );

    await Promise.all(updatePromises);

    const updatedMethods = await PaymentMethod.find().sort({ order: 1 });

    return res.status(200).json({
      success: true,
      message: "Payment methods updated successfully",
      data: updatedMethods,
    });
  }
);

/**
 * Get SMS gateway settings
 */
export const getSMSGatewaySettings = asyncHandler(
  async (_req: Request, res: Response) => {
    const settings = await AppSettings.findOne().select("smsGateway");

    return res.status(200).json({
      success: true,
      message: "SMS gateway settings fetched successfully",
      data: settings?.smsGateway || null,
    });
  }
);

/**
 * Update SMS gateway settings
 */
export const updateSMSGatewaySettings = asyncHandler(
  async (req: Request, res: Response) => {
    const { smsGateway } = req.body;

    let settings = await AppSettings.findOne();

    if (!settings) {
      settings = await AppSettings.create({
        appName: "Kosil",
        contactEmail: "contact@kosil.com",
        contactPhone: "1234567890",
        smsGateway,
      });
    } else {
      settings.smsGateway = smsGateway;
      settings.updatedBy = req.user?.userId as any;
      await settings.save();
    }

    return res.status(200).json({
      success: true,
      message: "SMS gateway settings updated successfully",
      data: settings.smsGateway,
    });
  }
);
/**
 * Get public app settings (for customer side)
 */
export const getPublicAppSettings = asyncHandler(
  async (_req: Request, res: Response) => {
    const settings = await AppSettings.findOne().select(
      "appName supportEmail supportPhone maxSellerRadiusKm"
    );

    return res.status(200).json({
      success: true,
      message: "Public app settings fetched successfully",
      data: settings,
    });
  }
);
