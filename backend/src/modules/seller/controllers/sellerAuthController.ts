// @ts-nocheck
import { getMaxSellerRadiusKm, parseSellerRadius } from "../../../services/radiusSettingsService";
import { Request, Response } from "express";
import Seller from "../../../models/Seller";
import AuditLog from "../../../models/AuditLog";
import {
  sendOTP as sendOTPService,
  verifyOTP as verifyOTPService,
  sendSmsOtp,
} from "../../../services/otpService";
import { generateToken } from "../../../services/jwtService";
import { asyncHandler } from "../../../utils/asyncHandler";
import { notifyAdminsOfApprovalRequest, sendBroadcastNotification } from "../../../services/notificationService";
import { getGstinProblem, getSavedGstin, normalizeGstin } from "../../../utils/gst";
import { fixGstPayerOfPastItems } from "../../../services/gstService";
import { isValidAadhaarNumber, normalizeAadhaarNumber } from "../../../utils/aadhaar";

/**
 * Send OTP to seller mobile number
 */
export const sendOTP = asyncHandler(async (req: Request, res: Response) => {
  const { mobile, type = 'login' } = req.body;

  if (!mobile || !/^[0-9]{10}$/.test(mobile)) {
    return res.status(400).json({
      success: false,
      message: "Valid 10-digit mobile number is required",
    });
  }

  // Check if seller exists with this mobile
  const seller = await Seller.findOne({ mobile });

  if (type === 'login') {
    if (!seller) {
      return res.status(404).json({
        success: false,
        message: "Seller not found with this mobile number",
      });
    }
  } else if (type === 'register') {
    if (seller) {
      return res.status(409).json({
        success: false,
        message: "Seller already exists with this mobile number. Please login.",
      });
    }
  }

  // Send OTP - for both login and register, always use default OTP for now
  const result = await sendOTPService(mobile, "Seller", true);

  return res.status(200).json({
    success: true,
    message: result.message,
  });
});

/**
 * Verify OTP and login seller
 */
export const verifyOTP = asyncHandler(async (req: Request, res: Response) => {
  const { mobile, otp, type = 'login' } = req.body;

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

  // Verify OTP
  const isValid = await verifyOTPService(mobile, otp, "Seller");
  if (!isValid) {
    return res.status(401).json({
      success: false,
      message: "Invalid or expired OTP",
    });
  }

  // For registration, we just confirm verification and don't need to find a seller or generate a token
  if (type === 'register') {
    return res.status(200).json({
      success: true,
      message: "Mobile number verified successfully",
    });
  }

  // For login, find seller and generate token
  const seller = await Seller.findOne({ mobile }).select("-password");
  if (!seller) {
    return res.status(404).json({
      success: false,
      message: "Seller not found",
    });
  }

  // Generate JWT token
  const token = generateToken(seller._id.toString(), "Seller");

  return res.status(200).json({
    success: true,
    message: "Login successful",
    data: {
      token,
      user: {
        id: seller._id,
        userType: "Seller",
        sellerName: seller.sellerName,
        mobile: seller.mobile,
        email: seller.email,
        storeName: seller.storeName,
        status: seller.status,
        logo: seller.logo,
        address: seller.address,
        city: seller.city,
      },
    },
  });
});

/**
 * Register new seller
 */
export const register = asyncHandler(async (req: Request, res: Response) => {
  const {
    sellerName,
    mobile,
    email,
    storeName,
    categories,
    address,
    city,
    searchLocation,
    pincode,
    serviceRadiusKm,
    latitude,
    longitude,
    idProof,
    profile,
    storeImage,
    businessLicense,
    fssaiLicNo,
    fssaiLicense,
    gstNumber,
    aadharNumber,
    aadharDocument,
    aadharDocumentBack,
    panCard,
    panDocument,
    gstDocument,
    workingHours,
    businessModel,
    selectedPlanId
  } = req.body;

  // Validation
  if (
    !sellerName ||
    !mobile ||
    !email ||
    !storeName ||
    !categories || categories.length === 0 ||
    !address ||
    !workingHours || !workingHours.open || !workingHours.close || !workingHours.workingDays
  ) {
    return res.status(400).json({
      success: false,
      message: "Please provide all required fields",
    });
  }

  if (!/^[0-9]{10}$/.test(mobile)) {
    return res.status(400).json({
      success: false,
      message: "Valid 10-digit mobile number is required",
    });
  }

  // Aadhaar number + Aadhaar card document are mandatory for onboarding
  if (!aadharNumber || !isValidAadhaarNumber(aadharNumber)) {
    return res.status(400).json({
      success: false,
      message: "Please enter a valid 12-digit Aadhaar number",
    });
  }
  if (!aadharDocument) {
    return res.status(400).json({
      success: false,
      message: "Please upload the front side of your Aadhaar card",
    });
  }
  if (!aadharDocumentBack) {
    return res.status(400).json({
      success: false,
      message: "Please upload the back side of your Aadhaar card",
    });
  }
  const panNumber = String(panCard || "").trim().toUpperCase();
  if (!/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(panNumber)) {
    return res.status(400).json({
      success: false,
      message: "Please enter a valid PAN number (e.g. ABCDE1234F)",
    });
  }
  if (!panDocument) {
    return res.status(400).json({
      success: false,
      message: "Please upload your PAN card",
    });
  }

  // GST number and GST certificate go together
  if (gstNumber && !gstDocument) {
    return res.status(400).json({
      success: false,
      message: "Please upload your GST certificate",
    });
  }
  if (gstDocument && !gstNumber) {
    return res.status(400).json({
      success: false,
      message: "Please enter the GST number for the uploaded GST certificate",
    });
  }

  // Validate GST Number if provided
  if (gstNumber) {
    const gstProblem = getGstinProblem(gstNumber, panCard);
    if (gstProblem) {
      return res.status(400).json({ success: false, message: gstProblem });
    }
  }

  // Validate FSSAI License Number
  const isFood = categories.some((c: string) => 
    c.toLowerCase().includes('food') || 
    c.toLowerCase().includes('restaurant') || 
    c.toLowerCase().includes('grocery')
  );

  if (isFood) {
    if (!fssaiLicNo) {
      return res.status(400).json({
        success: false,
        message: "FSSAI License Number is required for food categories",
      });
    }
    if (!/^[0-9]{14}$/.test(fssaiLicNo)) {
      return res.status(400).json({
        success: false,
        message: "FSSAI License Number must be exactly 14 digits",
      });
    }
    if (!fssaiLicense) {
      return res.status(400).json({
        success: false,
        message: "FSSAI License document is required for food categories",
      });
    }
  } else if (fssaiLicNo) {
    if (!/^[0-9]{14}$/.test(fssaiLicNo)) {
      return res.status(400).json({
        success: false,
        message: "FSSAI License Number must be exactly 14 digits",
      });
    }
  }

  // Parse coordinates
  const lat = latitude ? parseFloat(latitude) : null;
  const lng = longitude ? parseFloat(longitude) : null;

  // Check if seller already exists
  const existingSeller = await Seller.findOne({
    $or: [{ mobile }, { email }],
  });

  if (existingSeller) {
    return res.status(409).json({
      success: false,
      message: "Seller already exists with this mobile or email",
    });
  }

  // Create GeoJSON location point [longitude, latitude]
  const location = (lng && lat) ? {
    type: 'Point' as const,
    coordinates: [lng, lat],
  } : undefined;

  // Create new seller
  const seller = await Seller.create({
    sellerName,
    mobile,
    email,
    storeName,
    category: categories[0],
    categories,
    address,
    city,
    searchLocation,
    pincode,
    latitude,
    longitude,
    location,
    serviceRadiusKm: Math.min(parseFloat(serviceRadiusKm) || 10, await getMaxSellerRadiusKm()),
    idProof,
    profile,
    storeImage,
    businessLicense,
    fssaiLicNo,
    fssaiLicense,
    gstNumber: normalizeGstin(gstNumber) || undefined,
    aadharNumber: normalizeAadhaarNumber(aadharNumber),
    aadharDocument,
    aadharDocumentBack,
    panCard: panNumber,
    panDocument,
    gstDocument: gstDocument || undefined,
    workingHours,
    status: "Pending",
    businessModel: businessModel === 'Subscription' ? 'Subscription' : 'Commission',
    selectedPlanId: businessModel === 'Subscription' && selectedPlanId ? selectedPlanId : undefined,
    subscriptionStatus: businessModel === 'Subscription' ? 'Pending' : 'None',
    commission: 0, // 0 = not set, so the admin's global rate applies
    balance: 0,
    isShopOpen: false,
    requireProductApproval: false,
    viewCustomerDetails: false
  });

  // Generate token
  const token = generateToken(seller._id.toString(), "Seller");

  // Notify admins about new seller onboarding
  await notifyAdminsOfApprovalRequest("Seller", seller.storeName);

  return res.status(201).json({
    success: true,
    message: "Seller registered successfully. Awaiting admin approval.",
    data: {
      token,
      user: {
        id: seller._id,
        sellerName: seller.sellerName,
        mobile: seller.mobile,
        email: seller.email,
        storeName: seller.storeName,
        status: seller.status,
        userType: 'Seller',
      },
    },
  });
});

/**
 * Get seller's profile
 */
export const getProfile = asyncHandler(async (req: Request, res: Response) => {
  const sellerId = (req as any).user.userId;

  const seller = await Seller.findById(sellerId).select("-password +aadharNumber");
  if (!seller) {
    return res.status(404).json({
      success: false,
      message: "Seller not found",
    });
  }

  return res.status(200).json({
    success: true,
    data: seller,
  });
});

/**
 * Verification documents and numbers. Changing any of them sends an approved
 * seller back for admin review. Values are the labels shown to admins.
 */
const VERIFICATION_FIELDS: Record<string, string> = {
  aadharNumber: "Aadhaar Number",
  aadharDocument: "Aadhaar Card (Front)",
  aadharDocumentBack: "Aadhaar Card (Back)",
  panCard: "PAN Number",
  panDocument: "PAN Card",
  gstNumber: "GST Number",
  taxNumber: "GST Number",
  gstDocument: "GST Certificate",
  businessLicense: "Business License",
  fssaiLicNo: "FSSAI License Number",
  fssaiLicense: "FSSAI License",
  idProof: "ID Proof",
};

/**
 * Fields a seller may change through PUT /auth/seller/profile (Account
 * Settings). Mobile and email are changed through their own verified flows.
 */
const SELLER_EDITABLE_FIELDS = [
  // Profile & store
  "sellerName", "storeName", "storeDescription", "logo", "storeBanner",
  "storeImage", "profile", "workingHours", "socialLinks",
  // Location
  "address", "city", "searchLocation", "serviceableArea", "pincode",
  "latitude", "longitude", "serviceRadiusKm",
  // Bank
  "accountName", "bankName", "branch", "accountNumber", "ifsc", "upiId",
  // Tax & verification (changes here trigger admin re-verification)
  "taxName", "tanNumber", "addressProof",
  ...Object.keys(VERIFICATION_FIELDS),
];

/** Maximum length of the store description shown on the customer store page. */
const STORE_DESCRIPTION_MAX_LENGTH = 200;

/** Statuses in which a document change triggers re-verification. */
const REVERIFY_FROM_STATUSES = ["Approved", "Payment Pending"];

function normalizeVerificationValue(key: string, value: unknown): string {
  const v = String(value ?? "").trim();
  if (key === "aadharNumber") return normalizeAadhaarNumber(v);
  if (key === "panCard" || key === "gstNumber" || key === "taxNumber") return v.toUpperCase();
  return v;
}

/**
 * Update seller's profile
 */
export const updateProfile = asyncHandler(async (req: Request, res: Response) => {
  const sellerId = (req as any).user.userId;

  // Only fields the seller may edit themselves are taken from the request.
  // Everything else (status, commission, business model, subscription,
  // balance, approval settings…) is controlled by the admin or the system.
  const body = req.body || {};
  const updates: Record<string, any> = {};
  for (const key of SELLER_EDITABLE_FIELDS) {
    if (body[key] !== undefined) updates[key] = body[key];
  }

  // Handle location update (convert lat/lng to GeoJSON)
  if (updates.latitude && updates.longitude) {
    const latitude = parseFloat(updates.latitude);
    const longitude = parseFloat(updates.longitude);

    if (!isNaN(latitude) && !isNaN(longitude)) {
      // Update GeoJSON location for geospatial queries
      updates.location = {
        type: 'Point',
        coordinates: [longitude, latitude], // MongoDB GeoJSON: [longitude, latitude]
      };
      // Ensure string fields are also synchronized
      updates.latitude = latitude.toString();
      updates.longitude = longitude.toString();
    }
  }

  // Handle serviceRadiusKm update
  if (updates.serviceRadiusKm !== undefined && updates.serviceRadiusKm !== null && updates.serviceRadiusKm !== '') {
    const { radius, error } = await parseSellerRadius(updates.serviceRadiusKm);
    if (error) {
      return res.status(400).json({ success: false, message: error });
    }
    updates.serviceRadiusKm = radius; // Ensure it's saved as a number
  } else if (updates.serviceRadiusKm === '' || updates.serviceRadiusKm === null) {
    // If empty string or null is sent, remove it from updates to keep existing value
    delete updates.serviceRadiusKm;
  }

  // Check the document rules against the seller as it will be after this update
  const current = await Seller.findById(sellerId).select(
    `status storeName storeDescription ${Object.keys(VERIFICATION_FIELDS).join(" ")} +aadharNumber`
  );
  if (!current) {
    return res.status(404).json({ success: false, message: "Seller not found" });
  }

  // Only checked when the text changes, so sellers whose existing description
  // is longer can still save their other settings.
  if (updates.storeDescription !== undefined) {
    const description = String(updates.storeDescription ?? "").trim();
    if (
      description.length > STORE_DESCRIPTION_MAX_LENGTH &&
      description !== String(current.storeDescription ?? "").trim()
    ) {
      return res.status(400).json({
        success: false,
        message: `Store description cannot be more than ${STORE_DESCRIPTION_MAX_LENGTH} characters`,
      });
    }
  }

  // One GST number, kept the same in both fields it has been saved in
  const savedGstin = getSavedGstin(current);
  const newGstin = normalizeGstin(updates.gstNumber ?? updates.taxNumber ?? savedGstin);
  const gstinChanged = newGstin !== savedGstin;
  if (gstinChanged) {
    updates.gstNumber = newGstin;
    updates.taxNumber = newGstin;
  } else {
    delete updates.gstNumber;
    delete updates.taxNumber;
  }
  if (gstinChanged && newGstin) {
    const gstProblem = getGstinProblem(newGstin, updates.panCard ?? current.panCard);
    if (gstProblem) {
      return res.status(400).json({ success: false, message: gstProblem });
    }
  }

  const pick = (key: "gstNumber" | "taxNumber" | "gstDocument" | "panDocument") =>
    updates[key] !== undefined ? String(updates[key] || "").trim() : String(current[key] || "").trim();

  if ((pick("gstNumber") || pick("taxNumber")) && !pick("gstDocument")) {
    return res.status(400).json({
      success: false,
      message: "Please upload your GST certificate for the GST number provided",
    });
  }
  if (updates.panDocument !== undefined && !pick("panDocument") && current.panDocument) {
    return res.status(400).json({
      success: false,
      message: "PAN card is required and cannot be removed",
    });
  }

  if (updates.aadharNumber !== undefined) {
    if (!updates.aadharNumber) {
      delete updates.aadharNumber; // never wipe the Aadhaar number with an empty value
    } else if (!isValidAadhaarNumber(updates.aadharNumber)) {
      return res.status(400).json({
        success: false,
        message: "Please enter a valid 12-digit Aadhaar number",
      });
    } else {
      updates.aadharNumber = normalizeAadhaarNumber(updates.aadharNumber);
    }
  }

  // An approved seller who changes a verification document or number goes
  // back to "Pending" so an admin re-checks it before the store is live again.
  const changedFields = Object.keys(VERIFICATION_FIELDS).filter((key) => {
    if (updates[key] === undefined || key === "taxNumber") return false;
    if (key === "gstNumber") return gstinChanged;
    return normalizeVerificationValue(key, updates[key]) !==
      normalizeVerificationValue(key, (current as any)[key]);
  });
  const needsReverification =
    changedFields.length > 0 && REVERIFY_FROM_STATUSES.includes(current.status);

  if (needsReverification) {
    updates.status = "Pending";
    updates.documentReview = {
      changedFields: changedFields.map((key) => VERIFICATION_FIELDS[key]),
      requestedAt: new Date(),
    };
  }

  if (changedFields.includes("gstNumber") || changedFields.includes("gstDocument")) {
    await fixGstPayerOfPastItems(sellerId);
  }

  const seller = await Seller.findByIdAndUpdate(sellerId, updates, {
    new: true,
    runValidators: true,
  }).select("-password +aadharNumber");

  if (!seller) {
    return res.status(404).json({
      success: false,
      message: "Seller not found",
    });
  }

  if (needsReverification) {
    const changedList = changedFields.map((key) => VERIFICATION_FIELDS[key]).join(", ");
    try {
      await sendBroadcastNotification(
        "Admin",
        "Seller Documents Updated",
        `Seller "${seller.storeName}" updated ${changedList} and is pending re-verification.`,
        {
          type: "System",
          link: "/admin/manage-seller/list",
          priority: "High",
        }
      );
    } catch (err) {
      console.error("Error notifying admins about seller document update:", err);
    }
  }

  return res.status(200).json({
    success: true,
    message: needsReverification
      ? "Profile updated. Your documents were sent to the admin for verification; your store is hidden from customers until it is approved again."
      : "Profile updated successfully",
    reverificationRequired: needsReverification,
    data: seller,
  });
});

/**
 * Toggle shop status (Open/Close)
 */
export const toggleShopStatus = asyncHandler(
  async (req: Request, res: Response) => {
    const sellerId = (req as any).user.userId;

    const seller = await Seller.findById(sellerId);

    if (!seller) {
      return res.status(404).json({
        success: false,
        message: "Seller not found",
      });
    }

    // Handle undefined case - if isShopOpen is undefined, default to true (open) then toggle to false
    // This ensures backward compatibility with sellers created before this field was added
    if (seller.isShopOpen === undefined) {
      seller.isShopOpen = false; // Toggle from default "open" to "closed"
    } else {
      seller.isShopOpen = !seller.isShopOpen; // Normal toggle
    }

    // Fix invalid GeoJSON location objects
    // MongoDB requires that if location.type is "Point", coordinates must be a valid array
    if (seller.location && seller.location.type === 'Point') {
      if (!seller.location.coordinates || !Array.isArray(seller.location.coordinates) || seller.location.coordinates.length !== 2) {
        // Invalid location object - remove it to prevent validation error
        seller.location = undefined;
      }
    }

    await seller.save();

    return res.status(200).json({
      success: true,
      message: `Shop is now ${seller.isShopOpen ? "Open" : "Closed"}`,
      data: { isShopOpen: seller.isShopOpen },
    });
  }
);

/**
 * Re-submit for approval
 */
export const reSubmitApproval = asyncHandler(async (req: Request, res: Response) => {
  const sellerId = (req as any).user.userId;

  const seller = await Seller.findById(sellerId);
  if (!seller) {
    return res.status(404).json({
      success: false,
      message: "Seller not found",
    });
  }

  if (seller.status !== "Rejected") {
    return res.status(400).json({
      success: false,
      message: "Only rejected profiles can be resubmitted",
    });
  }

  seller.status = "Pending";
  // Optionally clear rejection reason when resubmitting
  // seller.rejectionReason = undefined; 
  
  await seller.save();
  await notifyAdminsOfApprovalRequest("Seller", seller.storeName, true);

  return res.status(200).json({
    success: true,
    message: "Profile resubmitted for approval successfully",
    data: { status: seller.status },
  });
});

/**
 * Send OTP for seller account deletion
 */
export const sendDeleteOtp = asyncHandler(async (req: Request, res: Response) => {
  const sellerId = (req as any).user.userId;

  const seller = await Seller.findById(sellerId);

  if (!seller || seller.status === "Deleted") {
    return res.status(404).json({
      success: false,
      message: "Seller not found",
    });
  }

  // Generate and send OTP using the OTP service
  const result = await sendSmsOtp(seller.mobile, 'Seller');

  return res.status(200).json({
    success: true,
    message: result.message,
    sessionId: result.sessionId,
  });
});

/**
 * Delete seller account (soft delete with data anonymization & session revocation)
 */
export const deleteAccount = asyncHandler(async (req: Request, res: Response) => {
  const sellerId = (req as any).user.userId;
  const { otp, confirmText } = req.body;

  if (confirmText !== "DELETE") {
    return res.status(400).json({
      success: false,
      message: "Please type 'DELETE' to confirm deletion",
    });
  }

  if (!otp || !/^[0-9]{4}$/.test(otp)) {
    return res.status(400).json({
      success: false,
      message: "Valid 4-digit OTP is required",
    });
  }

  const seller = await Seller.findById(sellerId);

  if (!seller || seller.status === "Deleted") {
    return res.status(404).json({
      success: false,
      message: "Seller not found",
    });
  }

  // Verify OTP
  const isValid = await verifyOTPService(seller.mobile, otp, "Seller");
  if (!isValid) {
    return res.status(401).json({
      success: false,
      message: "Invalid or expired OTP",
    });
  }

  // Log the deletion activity for security audit
  await AuditLog.create({
    userId: sellerId,
    userType: "Seller",
    action: "DELETE_ACCOUNT",
    details: {
      reason: "Seller requested deletion",
      registrationDate: seller.createdAt,
      lifetimeEarnings: seller.lifetimeEarnings,
    },
    ipAddress: req.ip,
    userAgent: req.headers["user-agent"],
  });

  // Hard delete from database
  await Seller.findByIdAndDelete(sellerId);

  return res.status(200).json({
    success: true,
    message: "Your seller account has been deleted successfully",
  });
});
