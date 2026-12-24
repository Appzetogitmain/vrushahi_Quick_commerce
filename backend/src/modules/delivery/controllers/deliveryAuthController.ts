import { Request, Response } from "express";
import Delivery from "../../../models/Delivery";
import {
  sendSmsOtp as sendSmsOtpService,
  verifySmsOtp as verifySmsOtpService,
} from "../../../services/otpService";
import { generateToken } from "../../../services/jwtService";
import { asyncHandler } from "../../../utils/asyncHandler";
import AppSettings from "../../../models/AppSettings";
import { notifyAdminsOfApprovalRequest } from "../../../services/notificationService";
import Order from "../../../models/Order";
// import { uploadDocument } from "../../../services/uploadService"; // File does not exist

/**
 * Send SMS OTP to delivery mobile number
 */
export const sendSmsOtp = asyncHandler(async (req: Request, res: Response) => {
  const { mobile } = req.body;

  if (!mobile || !/^[0-9]{10}$/.test(mobile)) {
    return res.status(400).json({
      success: false,
      message: "Valid 10-digit mobile number is required",
    });
  }

  // Check if delivery partner exists with this mobile
  const delivery = await Delivery.findOne({ mobile });
  if (!delivery) {
    return res.status(400).json({
      success: false,
      message: "Delivery partner not found with this mobile number. Please register first.",
    });
  }

  // Send SMS OTP
  const result = await sendSmsOtpService(mobile, 'Delivery');

  return res.status(200).json({
    success: true,
    message: result.message,
    sessionId: result.sessionId,
  });
});

/**
 * Verify SMS OTP and login delivery partner
 */
export const verifySmsOtp = asyncHandler(async (req: Request, res: Response) => {
  const { mobile, otp, sessionId } = req.body;

  if (!mobile || !/^[0-9]{10}$/.test(mobile)) {
    return res.status(400).json({
      success: false,
      message: "Valid 10-digit mobile number is required",
    });
  }

  if (!otp || !/^[0-9]{4}$/.test(otp)) {
    return res.status(400).json({
      success: false,
      message: "Valid 4-digit OTP is required",
    });
  }

  if (!sessionId) {
    return res.status(400).json({
      success: false,
      message: "Session ID is required"
    });
  }

  // Verify SMS OTP
  const isValid = await verifySmsOtpService(sessionId, otp, mobile, 'Delivery');

  if (!isValid) {
    return res.status(401).json({
      success: false,
      message: "Invalid or expired OTP",
    });
  }

  // Find delivery partner
  const delivery = await Delivery.findOne({ mobile }).select("-password");

  if (!delivery) {
    return res.status(401).json({
      success: false,
      message: "Delivery partner not found. Please Register first.",
    });
  }

  // Generate JWT token
  const token = generateToken(delivery._id.toString(), "Delivery");

  return res.status(200).json({
    success: true,
    message: "Login successful",
    data: {
      token,
      user: {
        id: delivery._id,
        userType: "Delivery",
        name: delivery.name,
        mobile: delivery.mobile,
        email: delivery.email,
        city: delivery.city,
        status: delivery.status,
      },
    },
  });
});

/**
 * Register new delivery partner
 */
export const register = asyncHandler(async (req: Request, res: Response) => {
  const {
    name,
    mobile,
    email,
    dateOfBirth,
    password,
    address,
    city,
    pincode,
    drivingLicense,
    nationalIdentityCard,
    accountName,
    bankName,
    accountNumber,
    ifscCode,
    vehicleNumber,
    vehicleType,
    policeVerificationForm,
  } = req.body;

  // Validation
  if (!name || !mobile || !email) {
    return res.status(400).json({
      success: false,
      message: "Name, mobile, and email are required",
    });
  }

  // Use mobile as password if not provided
  const registrationPassword = password || mobile;

  if (!/^[a-zA-Z\s]+$/.test(name)) {
    return res.status(400).json({
      success: false,
      message: "Name should only contain alphabets",
    });
  }

  if (city && !/^[a-zA-Z\s]+$/.test(city)) {
    return res.status(400).json({
      success: false,
      message: "City should only contain alphabets",
    });
  }

  if (pincode && !/^\d{6}$/.test(pincode)) {
    return res.status(400).json({
      success: false,
      message: "Pincode must be exactly 6 digits",
    });
  }

  if (!/^[0-9]{10}$/.test(mobile)) {
    return res.status(400).json({
      success: false,
      message: "Valid 10-digit mobile number is required",
    });
  }

  if (accountName && !/^[a-zA-Z\s]+$/.test(accountName)) {
    return res.status(400).json({
      success: false,
      message: "Account holder name should only contain alphabets",
    });
  }

  if (vehicleType && vehicleType !== "Bicycle") {
    const cleanVehicleNum = (vehicleNumber || "").replace(/[ -]/g, "").toUpperCase();
    if (!cleanVehicleNum || !/^[A-Z]{2}[0-9]{1,2}[A-Z]{0,3}[0-9]{4}$/.test(cleanVehicleNum)) {
      return res.status(400).json({
        success: false,
        message: "Please enter a valid vehicle number (e.g. MP04 AB 1234)",
      });
    }
  }

  // Check if delivery partner already exists
  const existingDelivery = await Delivery.findOne({
    $or: [{ mobile }, { email }],
  });

  if (existingDelivery) {
    return res.status(409).json({
      success: false,
      message: existingDelivery.mobile === mobile
        ? "This mobile number is already registered. Please tap Login to continue."
        : "This email is already registered. Please use another email, or tap Login if this is your account.",
    });
  }

  // Calculate Police Verification Deadline if form not provided
  let policeVerificationDeadline = undefined;
  if (!policeVerificationForm) {
    const settings = await AppSettings.getSettings();
    const days = settings.riderPoliceVerificationDays || 30;
    policeVerificationDeadline = new Date();
    policeVerificationDeadline.setDate(policeVerificationDeadline.getDate() + days);
  }

  // Create new delivery partner
  await Delivery.create({
    name,
    mobile,
    email,
    dateOfBirth: dateOfBirth ? new Date(dateOfBirth) : undefined,
    password: registrationPassword,

    address,
    city,
    pincode,
    drivingLicense,
    nationalIdentityCard,
    accountName,
    bankName,
    accountNumber,
    ifscCode,
    vehicleNumber: vehicleType === "Bicycle" ? undefined : vehicleNumber,
    vehicleType,
    policeVerificationForm,
    policeVerificationDeadline,
    status: "Inactive", // New delivery partners start as Inactive
    balance: 0,
    cashCollected: 0,
    location: {
      type: "Point",
      coordinates: [0, 0]
    }
  } as any);

  await notifyAdminsOfApprovalRequest("Delivery", name);

  // Generate token (Optional: usually registration doesn't login immediately if approval needed, but for seamless UX we can)
  // However, FE Flow: Register -> OTP -> Login. So we return success, then FE calls sendSmsOtp.

  return res.status(201).json({
    success: true,
    message: "Delivery partner registered successfully.",
    // No token returned here, flow continues to OTP
  });
});

/**
 * Get current delivery partner profile
 */
export const getProfile = asyncHandler(async (req: Request, res: Response) => {
  // @ts-ignore - req.user is added by middleware
  const userId = (req.user as any).userId;

  if (!userId) {
    return res.status(401).json({ success: false, message: "User not authenticated" });
  }

  const delivery = await Delivery.findById(userId).select("-password");

  if (!delivery) {
    return res.status(404).json({
      success: false,
      message: "Delivery partner not found",
    });
  }

  const settings = await AppSettings.getSettings();
  const deliveryConfig = {
    basePay: settings?.deliveryConfig?.deliveryBoyBasePay || 0,
    kmRate: settings?.deliveryConfig?.deliveryBoyKmRate || 0
  };

  const totalDeliveredCount = await Order.countDocuments({
    deliveryBoy: userId,
    status: "Delivered",
  });

  return res.status(200).json({
    success: true,
    data: {
      ...delivery.toObject(),
      deliveryConfig,
      totalDeliveredCount
    },
  });
});
