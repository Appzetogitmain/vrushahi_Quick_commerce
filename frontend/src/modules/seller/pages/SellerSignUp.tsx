import { limitRadius, useMaxSellerRadius } from '../../../hooks/useMaxSellerRadius';
import { useState, useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
import {
  register,
  sendOTP,
  verifyOTP,
} from "../../../services/api/auth/sellerAuthService";
import OTPInput from "../../../components/OTPInput";
import GoogleMapsAutocomplete from "../../../components/GoogleMapsAutocomplete";
import { useAuth } from "../../../context/AuthContext";
import {
  getHeaderCategoriesPublic,
  HeaderCategory,
} from "../../../services/api/headerCategoryService";
import LocationPickerMap from "../../../components/LocationPickerMap";
import FileUpload from "../../../components/FileUpload";
import { isValidAadhaarNumber } from "../../../utils/aadhaar";

/** Indian PAN: 5 letters, 4 digits, 1 letter (e.g. ABCDE1234F). */
const PAN_REGEX = /^[A-Z]{5}[0-9]{4}[A-Z]$/;
import { useToast } from "../../../context/ToastContext";
import { validateEmail } from "../../../utils/validation";
import { reverseGeocode, getCurrentCoords, movedEnough, isValidPincode } from "../../../utils/shopLocation";
const sellerLogo = "/assets/WhatsApp_Image_2026-07-29_at_16.30.58-removebg-preview.png";

import { getActiveSubscriptionPlans } from "../../../services/api/subscription/sellerSubscriptionService";

type Step = 1 | 2 | 3 | 4 | 5 | 6 | 7; // 7 is success step

const EMPTY_FORM = {
  sellerName: "",
  mobile: "",
  email: "",
  storeName: "",
  categories: [] as string[],
  address: "",
  city: "",
  searchLocation: "",
  pincode: "",
  latitude: "",
  longitude: "",
  serviceRadiusKm: "10",
  aadharNumber: "",
  aadharDocument: "",
  aadharDocumentBack: "",
  panCard: "",
  panDocument: "",
  profile: "",
  storeImage: "",
  businessLicense: "",
  fssaiLicNo: "",
  fssaiLicense: "",
  gstNumber: "",
  gstDocument: "",
  workingHours: {
    open: "09:00",
    close: "21:00",
    workingDays: ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]
  },
  businessModel: "",
  selectedPlanId: "",
};

// The sign up progress is kept in sessionStorage so that a page refresh (or a
// visit to the Privacy Policy page) returns to the same step with the same
// details. The browser deletes it when the tab is closed.
const DRAFT_KEY = "sellerSignUpDraft";

const loadDraft = () => {
  const empty = {
    currentStep: 1 as Step,
    isOTPVerified: false,
    showOTPFields: false,
    currentPlanIndex: 0,
    formData: EMPTY_FORM,
  };
  try {
    const saved = JSON.parse(sessionStorage.getItem(DRAFT_KEY) || "null");
    if (!saved) return empty;
    return {
      ...empty,
      ...saved,
      formData: { ...EMPTY_FORM, ...saved.formData },
    } as typeof empty;
  } catch {
    return empty;
  }
};

const clearDraft = () => {
  try {
    sessionStorage.removeItem(DRAFT_KEY);
  } catch {
    // Storage unavailable - nothing to clear
  }
};

export default function SellerSignUp() {
  const navigate = useNavigate();
  const { login } = useAuth();
  const { showToast } = useToast();
  const maxSellerRadius = useMaxSellerRadius();
  const [locating, setLocating] = useState(false);
  // Coordinates the current address/pincode were last resolved for, so moving the
  // pin only triggers a reverse-geocode when it actually lands somewhere new.
  const lastGeocodedRef = useRef<{ lat: number; lng: number } | null>(null);
  
  const [savedDraft] = useState(loadDraft);
  const [currentStep, setCurrentStep] = useState<Step>(savedDraft.currentStep);
  const [isOTPVerified, setIsOTPVerified] = useState(savedDraft.isOTPVerified);
  const [showOTPFields, setShowOTPFields] = useState(savedDraft.showOTPFields);
  const [fssaiError, setFssaiError] = useState<string | null>(null);
  const [gstError, setGstError] = useState<string | null>(null);
  const [aadharError, setAadharError] = useState<string | null>(null);
  const [panError, setPanError] = useState<string | null>(null);
  
  const [formData, setFormData] = useState(savedDraft.formData);

  const [subscriptionPlans, setSubscriptionPlans] = useState<any[]>([]);
  const [currentPlanIndex, setCurrentPlanIndex] = useState(savedDraft.currentPlanIndex);

  // Save progress on every change; step 7 means registration is complete
  useEffect(() => {
    if (currentStep === 7) {
      clearDraft();
      return;
    }
    try {
      sessionStorage.setItem(
        DRAFT_KEY,
        JSON.stringify({ currentStep, isOTPVerified, showOTPFields, currentPlanIndex, formData })
      );
    } catch {
      // Storage unavailable - the form still works, it just won't survive a refresh
    }
  }, [currentStep, isOTPVerified, showOTPFields, currentPlanIndex, formData]);


  const [loading, setLoading] = useState(false);
  const [categories, setCategories] = useState<HeaderCategory[]>([]);

  useEffect(() => {
    const fetchCatsAndPlans = async () => {
      try {
        const [catsRes, plansRes] = await Promise.all([
          getHeaderCategoriesPublic(),
          getActiveSubscriptionPlans()
        ]);
        if (Array.isArray(catsRes)) {
          setCategories(catsRes.filter((cat) => cat.status === "Published"));
        } else if (catsRes && (catsRes as any).data && Array.isArray((catsRes as any).data)) {
          setCategories((catsRes as any).data.filter((cat: any) => cat.status === "Published"));
        }
        
        if (plansRes && plansRes.success && Array.isArray(plansRes.data)) {
          setSubscriptionPlans(plansRes.data);
        }
      } catch (err) {
        console.error("Error fetching data:", err);
      }
    };
    fetchCatsAndPlans();
  }, []);

  const applyReverseGeocode = async (lat: number, lng: number) => {
    lastGeocodedRef.current = { lat, lng };
    const res = await reverseGeocode(lat, lng);
    if (!res) return;
    setFormData(prev => ({
      ...prev,
      searchLocation: res.address,
      address: res.address,
      city: res.city || prev.city,
      pincode: res.pincode || prev.pincode,
    }));
  };

  const handleUseCurrentLocation = async () => {
    setLocating(true);
    try {
      const { lat, lng } = await getCurrentCoords();
      setFormData(prev => ({ ...prev, latitude: lat.toString(), longitude: lng.toString() }));
      await applyReverseGeocode(lat, lng);
    } catch (err) {
      showToast((err as Error).message, "error");
    } finally {
      setLocating(false);
    }
  };

  // Pin moved on the map: refresh address/pincode if it actually moved.
  const handleMapLocationSelect = (lat: number, lng: number) => {
    setFormData(prev => ({ ...prev, latitude: lat.toString(), longitude: lng.toString() }));
    if (movedEnough(lastGeocodedRef.current, lat, lng)) applyReverseGeocode(lat, lng);
  };

  const handleInputChange = (
    e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>
  ) => {
    const { name, value } = e.target;
    
    if (name === "sellerName") {
      if (value !== "" && /[^a-zA-Z\s]/.test(value)) {
        showToast("Only alphabetic characters and spaces are allowed in seller name", "error");
        return;
      }
      setFormData((prev) => ({ ...prev, [name]: value }));
    } else if (name === "city") {
      if (value !== "" && /[^a-zA-Z\s]/.test(value)) {
        showToast("Only alphabetic characters and spaces are allowed in city name", "error");
        return;
      }
      setFormData((prev) => ({ ...prev, [name]: value }));
    } else if (name === "mobile") {
      setFormData((prev) => ({
        ...prev,
        [name]: value.replace(/\D/g, "").slice(0, 10),
      }));
    } else if (name === "aadharNumber") {
      const digits = value.replace(/\D/g, "").slice(0, 12);
      setFormData((prev) => ({ ...prev, aadharNumber: digits }));
      if (digits.length === 12 && isValidAadhaarNumber(digits)) setAadharError(null);
    } else if (name === "panCard") {
      const pan = value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 10);
      setFormData((prev) => ({ ...prev, panCard: pan }));
      if (PAN_REGEX.test(pan)) setPanError(null);
    } else if (name === "fssaiLicNo") {
      const numericValue = value.replace(/\D/g, "").slice(0, 14);
      setFormData((prev) => ({ ...prev, [name]: numericValue }));
      if (numericValue.length === 14) {
        setFssaiError(null);
      }
    } else if (name === "gstNumber") {
      const cleanVal = value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 15);
      setFormData((prev) => ({ ...prev, [name]: cleanVal }));
      if (cleanVal.length === 15) {
        const gstRegex = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;
        if (gstRegex.test(cleanVal)) {
          setGstError(null);
        } else {
          setGstError("Invalid GST Number format");
        }
      } else if (cleanVal.length === 0) {
        setGstError(null);
      }
    } else if (name === "serviceRadiusKm") {
      const cleanedValue = value.replace(/[^0-9.]/g, "");
      const parts = cleanedValue.split(".");
      const finalValue = parts.length > 2 ? `${parts[0]}.${parts[1]}` : cleanedValue;
      setFormData((prev) => ({ ...prev, [name]: finalValue }));
    } else if (name === "open" || name === "close") {
      setFormData(prev => ({
        ...prev,
        workingHours: { ...prev.workingHours, [name]: value }
      }));
    } else {
      setFormData((prev) => ({ ...prev, [name]: value }));
    }
  };

  const toggleCategory = (catName: string) => {
    setFormData((prev) => {
      const exists = prev.categories.includes(catName);
      const nextCategories = exists
        ? prev.categories.filter((c) => c !== catName)
        : [...prev.categories, catName];
      return { ...prev, categories: nextCategories };
    });
  };

  const toggleWorkingDay = (day: string) => {
    setFormData(prev => {
      const exists = prev.workingHours.workingDays.includes(day);
      const nextDays = exists 
        ? prev.workingHours.workingDays.filter(d => d !== day)
        : [...prev.workingHours.workingDays, day];
      return {
        ...prev,
        workingHours: { ...prev.workingHours, workingDays: nextDays }
      };
    });
  };

  const handleSendOTP = async () => {
    if (formData.mobile.length !== 10) {
      showToast("Please enter a valid 10-digit mobile number", "error");
      return;
    }
    try {
      await sendOTP(formData.mobile, "register");
      setShowOTPFields(true);
      showToast("Verification code sent successfully!", "success");
    } catch (err: any) {
      showToast(err.response?.data?.message || "Failed to send OTP", "error");
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyOTP = async (otp: string) => {
    setLoading(true);
    try {
      const response = await verifyOTP(formData.mobile, otp, 'register');
      if (response.success) {
        setIsOTPVerified(true);
        setShowOTPFields(false);
        showToast("Mobile number verified!", "success");
      }
    } catch (err: any) {
      showToast(err.response?.data?.message || "Invalid OTP code", "error");
    } finally {
      setLoading(false);
    }
  };

  const handleFssaiBlur = () => {
    if (formData.fssaiLicNo.length > 0 && formData.fssaiLicNo.length !== 14) {
      setFssaiError("FSSAI License must be exactly 14 digits");
      showToast("Invalid FSSAI License format", "error");
    } else {
      setFssaiError(null);
    }
  };

  const handleAadharBlur = () => {
    if (formData.aadharNumber.length > 0 && !isValidAadhaarNumber(formData.aadharNumber)) {
      setAadharError("Please enter a valid 12-digit Aadhaar number");
    } else {
      setAadharError(null);
    }
  };

  const handlePanBlur = () => {
    if (formData.panCard.length > 0 && !PAN_REGEX.test(formData.panCard)) {
      setPanError("Invalid PAN number (e.g. ABCDE1234F)");
    } else {
      setPanError(null);
    }
  };

  const handleGstBlur = () => {
    if (formData.gstNumber.length > 0 && formData.gstNumber.length !== 15) {
      setGstError("GST Number must be exactly 15 characters");
      showToast("GST Number must be exactly 15 characters", "error");
    } else if (formData.gstNumber.length === 15) {
      const gstRegex = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;
      if (!gstRegex.test(formData.gstNumber)) {
        setGstError("Invalid GST Number format (e.g. 22AAAAA1111A1Z1)");
        showToast("Invalid GST Number format", "error");
      } else {
        setGstError(null);
      }
    } else {
      setGstError(null);
    }
  };

  const nextStep = () => {
    // Validation for current step
    if (currentStep === 1) {
      if (!formData.sellerName) return showToast("Seller name is required", "error");
      if (!/^[a-zA-Z\s]+$/.test(formData.sellerName)) {
        return showToast("Name should only contain alphabets (a-z)", "error");
      }
      
      const emailValidation = validateEmail(formData.email);
      if (!emailValidation.isValid) {
        return showToast(emailValidation.error || "Invalid email", "error");
      }

      if (!formData.mobile) return showToast("Phone number is required", "error");
      if (formData.mobile.length !== 10) {
        return showToast("Mobile number must be exactly 10 digits", "error");
      }
      if (!isOTPVerified) return showToast("Please verify your mobile number to continue", "error");
    } else if (currentStep === 2) {
      if (!formData.storeName) return showToast("Shop name is required", "error");
      if (formData.categories.length === 0) return showToast("Please select at least one category", "error");
    } else if (currentStep === 3) {
      if (!formData.latitude || !formData.longitude) return showToast("Please select your shop location on the map", "error");
      if (!isValidPincode(formData.pincode)) return showToast("Please enter a valid 6-digit PIN code", "error");
      if (!formData.city) return showToast("City name is required", "error");
      if (!/^[a-zA-Z\s]+$/.test(formData.city)) {
        return showToast("City should only contain alphabetic characters and spaces", "error");
      }
    } else if (currentStep === 4) {
      if (!formData.aadharNumber) {
        setAadharError("Aadhaar number is required");
        return showToast("Aadhaar number is required", "error");
      }
      if (!isValidAadhaarNumber(formData.aadharNumber)) {
        setAadharError("Please enter a valid 12-digit Aadhaar number");
        return showToast("Please enter a valid 12-digit Aadhaar number", "error");
      }
      if (!formData.aadharDocument) return showToast("Please upload the front side of your Aadhaar card", "error");
      if (!formData.aadharDocumentBack) return showToast("Please upload the back side of your Aadhaar card", "error");
      if (!formData.panCard) {
        setPanError("PAN number is required");
        return showToast("PAN number is required", "error");
      }
      if (!PAN_REGEX.test(formData.panCard)) {
        setPanError("Invalid PAN number (e.g. ABCDE1234F)");
        return showToast("Invalid PAN number (e.g. ABCDE1234F)", "error");
      }
      if (!formData.panDocument) return showToast("Please upload your PAN card", "error");
      if (!formData.profile) return showToast("Please upload owner photo", "error");
      if (!formData.businessLicense) return showToast("Please upload business license", "error");
      if (!formData.storeImage) return showToast("Please upload real store image", "error");
      
      // Validate GST Number if provided
      if (formData.gstNumber) {
        if (formData.gstNumber.length !== 15) {
          return showToast("GST Number must be exactly 15 characters", "error");
        }
        const gstRegex = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;
        if (!gstRegex.test(formData.gstNumber)) {
          return showToast("Invalid GST Number format", "error");
        }
        if (!formData.gstDocument) return showToast("Please upload your GST certificate", "error");
      } else if (formData.gstDocument) {
        return showToast("Please enter the GST number for the uploaded GST certificate", "error");
      }

      const isFood = formData.categories.some(c => 
        c.toLowerCase().includes('food') || 
        c.toLowerCase().includes('restaurant') ||
        c.toLowerCase().includes('grocery')
      );
      if (isFood) {
        if (!formData.fssaiLicNo) return showToast("FSSAI license number is required for food categories", "error");
        if (formData.fssaiLicNo.length !== 14) {
          setFssaiError("FSSAI License must be exactly 14 digits");
          return showToast("FSSAI License must be exactly 14 digits", "error");
        }
        if (!formData.fssaiLicense) return showToast("Please upload your FSSAI license", "error");
      } else {
        if (formData.fssaiLicNo && formData.fssaiLicNo.length !== 14) {
          setFssaiError("FSSAI License must be exactly 14 digits");
          return showToast("FSSAI License must be exactly 14 digits", "error");
        }
      }
    } else if (currentStep === 5) {
      if (formData.workingHours.workingDays.length === 0) return showToast("Please select at least one working day", "error");
      
      if (formData.workingHours.open && formData.workingHours.close) {
        if (formData.workingHours.open >= formData.workingHours.close) {
          return showToast("Opening time must be earlier than closing time", "error");
        }
      }
    } else if (currentStep === 6) {
      if (!formData.businessModel) return showToast("Please select a business model", "error");
      if (formData.businessModel === 'Subscription' && !formData.selectedPlanId) {
        return showToast("Please select a subscription plan", "error");
      }

      handleFinalSubmit();
      return;
    }

    setCurrentStep((prev) => (prev + 1) as Step);
  };

  const prevStep = () => {
    setCurrentStep((prev) => (prev - 1) as Step);
  };

  const handleFinalSubmit = async () => {
    setLoading(true);
    try {
      const response = await register(formData);
      if (response.success) {
        clearDraft();
        showToast("Registration successful!", "success");
        
        // Log in automatically
        if (response.data.token && response.data.user) {
          login(response.data.token, {
            ...response.data.user,
            userType: "Seller"
          });
        }
        
        setCurrentStep(7);
      }
    } catch (err: any) {
      showToast(err.response?.data?.message || "Registration failed. Please check all details.", "error");
    } finally {
      setLoading(false);
    }
  };

  const StepIndicator = () => (
    <div className="shrink-0 flex items-center justify-between px-4 pt-1 pb-4 border-b border-neutral-100">
      {[1, 2, 3, 4, 5, 6].map((step) => (
        <div key={step} className="flex items-center flex-1 last:flex-none">
          <div className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold transition-all duration-300 ${
            currentStep === step ? 'bg-green-600 text-white ring-4 ring-green-100' : 
            currentStep > step ? 'bg-green-100 text-green-600' : 'bg-neutral-100 text-neutral-400'
          }`}>
            {currentStep > step ? '✓' : step}
          </div>
          {step < 6 && (
            <div className={`h-1 flex-1 mx-2 rounded-full transition-all duration-300 ${
              currentStep > step ? 'bg-green-600' : 'bg-neutral-100'
            }`} />
          )}
        </div>
      ))}
    </div>
  );

  const isFoodCategory = formData.categories.some(c => 
    c.toLowerCase().includes('food') || 
    c.toLowerCase().includes('restaurant') || 
    c.toLowerCase().includes('grocery')
  );

  if (currentStep === 7) {
    return (
      <div className="min-h-screen bg-neutral-50 flex flex-col items-center justify-center px-4 py-8">
        <div className="w-full max-w-md bg-white rounded-[2.5rem] shadow-[0_20px_50px_rgba(0,0,0,0.08)] p-10 text-center animate-in fade-in zoom-in duration-500">
          <div className="w-20 h-20 bg-green-100 rounded-full flex items-center justify-center mx-auto mb-6">
            <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" className="text-green-600">
              <polyline points="20 6 9 17 4 12" />
            </svg>
          </div>
          <h1 className="text-3xl font-bold text-neutral-800 mb-4">Registration Successful!</h1>
          <p className="text-neutral-500 mb-8">
            Your profile is currently <span className="text-yellow-600 font-bold">Pending Approval</span>. 
            vrushahi will review your details soon.
          </p>
          <div className="bg-green-50 rounded-2xl p-6 mb-8 text-left">
            <p className="text-sm text-green-800 font-medium">
              "Profile incomplete. Complete remaining details to start selling."
            </p>
          </div>
          <button
            onClick={() => navigate("/seller/settings")}
            className="w-full py-4 bg-green-600 text-white rounded-2xl font-bold text-lg hover:bg-green-700 transition-all shadow-lg shadow-green-200"
          >
            Go to Profile Settings
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="h-[100dvh] bg-[radial-gradient(ellipse_at_top_left,_var(--tw-gradient-stops))] from-green-50 via-white to-teal-50 flex flex-col items-center justify-center px-4 py-4 sm:py-8">
      <div className="w-full max-w-md max-h-full flex flex-col bg-white rounded-[2.5rem] shadow-[0_20px_50px_rgba(0,0,0,0.08)] overflow-hidden border border-white/50 animate-in fade-in slide-in-from-bottom-4 duration-500">
        
        {/* Header and step indicator - stay fixed while the form below scrolls */}
        <div className="shrink-0 px-8 pt-6 pb-4 text-center">
          <img src={sellerLogo} alt="vrushahi" className="h-20 sm:h-28 w-auto mx-auto mb-3 object-contain" />
          <h1 className="text-2xl font-bold text-neutral-800">Explore New Opportunities</h1>
          <p className="text-neutral-500 text-sm mt-1">Hyperlocal Multi-Vendor Onboarding</p>
        </div>

        <StepIndicator />

        {/* Form Body - keyed by step so each step starts at the top */}
        <div key={currentStep} className="flex-1 min-h-0 overflow-y-auto overscroll-contain scrollbar-hide px-8 pt-6 pb-10">
          <div className="space-y-6">
            {/* Step 1: Basic Info */}
            {currentStep === 1 && (
              <div className="space-y-4">
                <h2 className="text-lg font-bold text-neutral-800 mb-2">Basic Information</h2>
                <div>
                  <label className="block text-xs font-bold text-neutral-400 uppercase tracking-widest mb-2 ml-1">Seller Name</label>
                  <input
                    type="text"
                    name="sellerName"
                    value={formData.sellerName}
                    onChange={handleInputChange}
                    placeholder="Enter your name"
                    className="w-full px-4 py-3 bg-neutral-50 border border-neutral-100 rounded-xl focus:ring-4 focus:ring-green-500/10 focus:border-green-500 transition-all"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-neutral-400 uppercase tracking-widest mb-2 ml-1">Email Address</label>
                  <input
                    type="email"
                    name="email"
                    value={formData.email}
                    onChange={handleInputChange}
                    placeholder="name@example.com"
                    className="w-full px-4 py-3 bg-neutral-50 border border-neutral-100 rounded-xl focus:ring-4 focus:ring-green-500/10 focus:border-green-500 transition-all"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-neutral-400 uppercase tracking-widest mb-2 ml-1">Phone Number</label>
                  <div className="flex flex-col sm:flex-row gap-3">
                    <div className="flex flex-1 items-center bg-neutral-50 border border-neutral-100 rounded-xl focus-within:ring-4 focus-within:ring-green-500/10 focus-within:border-green-500 transition-all overflow-hidden">
                      <span className="px-4 py-3 text-neutral-500 font-bold border-r border-neutral-200 bg-neutral-100/50">+91</span>
                      <input
                        type="tel"
                        name="mobile"
                        value={formData.mobile}
                        onChange={handleInputChange}
                        placeholder="9876543210"
                        disabled={isOTPVerified || showOTPFields}
                        className="flex-1 px-4 py-3 bg-transparent border-none focus:outline-none focus:ring-0 transition-all disabled:text-neutral-400 w-full"
                      />
                    </div>
                    {!isOTPVerified && !showOTPFields && (
                      <button 
                        onClick={handleSendOTP}
                        disabled={loading || formData.mobile.length !== 10}
                        className="w-full sm:w-auto px-6 py-3 bg-green-600 text-white text-sm font-bold rounded-xl hover:bg-green-700 disabled:bg-neutral-200 transition-all whitespace-nowrap"
                      >
                        {loading ? '...' : 'Verify'}
                      </button>
                    )}
                  </div>
                </div>

                {showOTPFields && (
                  <div className="pt-4 border-t border-neutral-100 animate-in fade-in duration-300">
                    <p className="text-xs text-neutral-500 mb-4 text-center">Enter 4-digit OTP sent to your mobile</p>
                    <OTPInput onComplete={handleVerifyOTP} disabled={loading} />
                    <button 
                      onClick={() => setShowOTPFields(false)}
                      className="w-full mt-4 text-xs font-bold text-neutral-400 uppercase tracking-widest hover:text-green-600 transition-colors"
                    >
                      Change Number
                    </button>
                  </div>
                )}

                {isOTPVerified && (
                  <div className="flex items-center gap-2 p-3 bg-green-50 text-green-700 text-xs font-bold rounded-xl animate-in zoom-in duration-300">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3">
                      <polyline points="20 6 9 17 4 12" />
                    </svg>
                    Mobile Number Verified
                  </div>
                )}

                {/* Policy Links */}
                <div className="pt-2 text-center">
                  <p className="text-[11px] text-neutral-400 font-medium px-4 leading-relaxed">
                    By proceeding, you agree to our{" "}
                    <button
                      onClick={() => navigate("/seller/terms-and-conditions")}
                      className="text-green-600 hover:underline font-bold"
                    >
                      Terms & Conditions
                    </button>{" "}
                    and{" "}
                    <button
                      onClick={() => {
                        navigate("/seller/privacy-policy");
                      }}
                      className="text-green-600 hover:underline font-bold"
                    >
                      Privacy Policy
                    </button>
                  </p>
                </div>
              </div>
            )}

            {/* Step 2: Store Setup */}
            {currentStep === 2 && (
              <div className="space-y-4">
                <h2 className="text-lg font-bold text-neutral-800 mb-2">Store Setup</h2>
                <div>
                  <label className="block text-xs font-bold text-neutral-400 uppercase tracking-widest mb-2 ml-1">Shop Name</label>
                  <input
                    type="text"
                    name="storeName"
                    value={formData.storeName}
                    onChange={handleInputChange}
                    placeholder="Enter shop name"
                    className="w-full px-4 py-3 bg-neutral-50 border border-neutral-100 rounded-xl focus:ring-4 focus:ring-green-500/10 focus:border-green-500 transition-all"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-neutral-400 uppercase tracking-widest mb-4 ml-1">Categories (Choose multiple)</label>
                  <div className="grid grid-cols-2 gap-2 max-h-[250px] overflow-y-auto p-2 border border-neutral-50 rounded-2xl bg-neutral-50/30">
                    {categories.map((cat) => (
                      <button
                        key={cat._id}
                        type="button"
                        onClick={() => toggleCategory(cat.name)}
                        className={`px-3 py-4 text-left text-xs font-bold rounded-xl transition-all border-2 ${
                          formData.categories.includes(cat.name) 
                          ? 'border-green-600 bg-green-50 text-green-700' 
                          : 'border-transparent bg-white text-neutral-600 hover:bg-neutral-50'
                        }`}
                      >
                        {cat.name}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* Step 3: Location */}
            {currentStep === 3 && (
              <div className="space-y-4">
                <h2 className="text-lg font-bold text-neutral-800 mb-2">Shop Location</h2>
                <div>
                  <label className="block text-xs font-bold text-neutral-400 uppercase tracking-widest mb-2 ml-1">Search Address</label>
                  <GoogleMapsAutocomplete
                    value={formData.searchLocation}
                    onChange={(address, lat, lng, _name, components) => {
                      lastGeocodedRef.current = { lat, lng };
                      setFormData(prev => ({
                        ...prev,
                        searchLocation: address,
                        latitude: lat.toString(),
                        longitude: lng.toString(),
                        address: address,
                        city: components?.city || prev.city,
                        pincode: components?.pincode || ""
                      }));
                      // Search results for areas often lack a pincode: look it up from the coordinates.
                      if (!components?.pincode) applyReverseGeocode(lat, lng);
                    }}
                  />
                  <button
                    type="button"
                    onClick={handleUseCurrentLocation}
                    disabled={locating}
                    className="mt-3 w-full flex items-center justify-center gap-2 py-3 rounded-xl border-2 border-green-600 text-green-700 font-bold text-sm hover:bg-green-50 transition-all disabled:opacity-60"
                  >
                    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="w-5 h-5">
                      <circle cx="12" cy="12" r="3" />
                      <path d="M12 2v3M12 19v3M2 12h3M19 12h3" />
                      <circle cx="12" cy="12" r="7" />
                    </svg>
                    {locating ? "Detecting your location..." : "Use my current location"}
                  </button>
                </div>

                {formData.latitude && formData.longitude && (
                  <div className="rounded-2xl overflow-hidden border-2 border-neutral-100 shadow-sm animate-in zoom-in duration-300">
                    <LocationPickerMap
                      initialLat={parseFloat(formData.latitude)}
                      initialLng={parseFloat(formData.longitude)}
                      onLocationSelect={handleMapLocationSelect}
                    />
                    <div className="flex items-start gap-2 px-4 py-3 bg-green-50 text-sm">
                      <span className="mt-0.5 text-green-600">📍</span>
                      <div className="flex-1 min-w-0">
                        <p className="text-neutral-700 leading-snug">{formData.address || "Move the map to place the pin on your shop"}</p>
                        <p className="mt-1 font-bold text-green-700">PIN Code: {formData.pincode || "—"}</p>
                      </div>
                    </div>
                  </div>
                )}

                <div>
                  <label className="block text-xs font-bold text-neutral-400 uppercase tracking-widest mb-2 ml-1">PIN Code</label>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    value={formData.pincode}
                    onChange={(e) => setFormData(prev => ({ ...prev, pincode: e.target.value.replace(/\D/g, "").slice(0, 6) }))}
                    placeholder="e.g. 400001"
                    className="w-full px-4 py-3 bg-neutral-50 border border-neutral-100 rounded-xl focus:ring-4 focus:ring-green-500/10 focus:border-green-500 transition-all"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-neutral-400 uppercase tracking-widest mb-2 ml-1">Delivery Radius (KM)</label>
                  <div className="flex items-center gap-4 bg-neutral-50 p-4 rounded-2xl">
                    <input
                      type="range"
                      min={limitRadius(1, maxSellerRadius)}
                      max={maxSellerRadius ?? 50}
                      name="serviceRadiusKm"
                      value={limitRadius(Number(formData.serviceRadiusKm), maxSellerRadius)}
                      onChange={handleInputChange}
                      className="flex-1 accent-green-600"
                    />
                    <span className="text-lg font-bold text-green-600 min-w-[50px]">{limitRadius(Number(formData.serviceRadiusKm), maxSellerRadius)} KM</span>
                  </div>
                  {maxSellerRadius !== null && (
                    <p className="mt-2 ml-1 text-xs text-neutral-500">Maximum radius allowed for sellers: {maxSellerRadius} km</p>
                  )}
                </div>
                
                <div>
                  <label className="block text-xs font-bold text-neutral-400 uppercase tracking-widest mb-2 ml-1">City</label>
                  <input
                    type="text"
                    name="city"
                    value={formData.city}
                    onChange={handleInputChange}
                    placeholder="e.g. Mumbai"
                    className="w-full px-4 py-3 bg-neutral-50 border border-neutral-100 rounded-xl focus:ring-4 focus:ring-green-500/10 focus:border-green-500 transition-all"
                  />
                </div>
              </div>
            )}

            {/* Step 4: Identity Verification */}
            {currentStep === 4 && (
              <div className="space-y-4">
                <h2 className="text-lg font-bold text-neutral-800 mb-2">Verify Identity</h2>
                <div>
                  <label className="block text-xs font-bold text-neutral-400 uppercase tracking-widest mb-2 ml-1">
                    Aadhaar Number <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    autoComplete="off"
                    name="aadharNumber"
                    value={formData.aadharNumber.replace(/(\d{4})(?=\d)/g, "$1 ")}
                    onChange={handleInputChange}
                    onBlur={handleAadharBlur}
                    placeholder="XXXX XXXX XXXX"
                    className={`w-full px-4 py-3 bg-neutral-50 border rounded-xl focus:ring-4 transition-all tracking-wider ${
                      aadharError
                        ? 'border-red-500 focus:ring-red-500/20'
                        : 'border-neutral-100 focus:ring-green-500/10 focus:border-green-500'
                    }`}
                  />
                  {aadharError && (
                    <p className="text-xs text-red-500 mt-1.5 font-medium ml-1">{aadharError}</p>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-bold text-neutral-400 uppercase tracking-widest mb-2 ml-1">
                    PAN Number <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    autoComplete="off"
                    name="panCard"
                    value={formData.panCard}
                    onChange={handleInputChange}
                    onBlur={handlePanBlur}
                    placeholder="e.g. ABCDE1234F"
                    className={`w-full px-4 py-3 bg-neutral-50 border rounded-xl focus:ring-4 transition-all tracking-wider uppercase ${
                      panError
                        ? 'border-red-500 focus:ring-red-500/20'
                        : 'border-neutral-100 focus:ring-green-500/10 focus:border-green-500'
                    }`}
                  />
                  {panError && (
                    <p className="text-xs text-red-500 mt-1.5 font-medium ml-1">{panError}</p>
                  )}
                </div>

                <div>
                  <p className="block text-xs font-bold text-neutral-400 uppercase tracking-widest mb-2 ml-1">
                    Aadhaar Card <span className="text-red-500">*</span>
                    <span className="normal-case tracking-normal font-medium text-neutral-400"> (upload both sides)</span>
                  </p>
                  <div className="grid grid-cols-2 gap-4">
                    <FileUpload
                      label="Front Side"
                      required
                      value={formData.aadharDocument}
                      onUploadSuccess={(url) => setFormData(prev => ({ ...prev, aadharDocument: url }))}
                    />
                    <FileUpload
                      label="Back Side"
                      required
                      value={formData.aadharDocumentBack}
                      onUploadSuccess={(url) => setFormData(prev => ({ ...prev, aadharDocumentBack: url }))}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-4 pt-2">
                  <FileUpload
                    label="PAN Card"
                    required
                    value={formData.panDocument}
                    onUploadSuccess={(url) => setFormData(prev => ({ ...prev, panDocument: url }))}
                  />
                  <FileUpload 
                    label="Owner Photo"
                    required
                    value={formData.profile}
                    onUploadSuccess={(url) => setFormData(prev => ({ ...prev, profile: url }))}
                  />
                </div>

                <div className="grid grid-cols-2 gap-4 pt-2">
                  <FileUpload 
                    label="Business License"
                    required
                    value={formData.businessLicense}
                    onUploadSuccess={(url) => setFormData(prev => ({ ...prev, businessLicense: url }))}
                  />
                  <FileUpload 
                    label="Real Store Image"
                    required
                    value={formData.storeImage}
                    onUploadSuccess={(url) => setFormData(prev => ({ ...prev, storeImage: url }))}
                  />
                </div>

                <div>
                  <div className="mt-2 p-3 bg-red-50 rounded-xl border border-red-100">
                    <p className="text-[10px] text-red-600 font-bold uppercase tracking-tight flex items-center gap-1.5">
                      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3">
                        <path d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" />
                        <line x1="12" y1="9" x2="12" y2="13" />
                        <line x1="12" y1="17" x2="12.01" y2="17" />
                      </svg>
                      WARNING: Real store image ONLY
                    </p>
                    <p className="text-[11px] text-red-500 mt-1 leading-tight">
                      Please upload a real image of your store. AI-generated or fake images will lead to <span className="font-bold">permanent rejection</span> and you will never be approved.
                    </p>
                  </div>
                </div>
                
                <div className="pt-2 animate-in slide-in-from-top-2 duration-300">
                  <label className="block text-xs font-bold text-neutral-400 uppercase tracking-widest mb-2 ml-1">GST Number (Optional)</label>
                  <input
                    type="text"
                    name="gstNumber"
                    value={formData.gstNumber}
                    onChange={handleInputChange}
                    onBlur={handleGstBlur}
                    placeholder="e.g. 22AAAAA1111A1Z1"
                    className={`w-full px-4 py-3 bg-neutral-50 border rounded-xl focus:ring-4 transition-all ${
                      gstError 
                        ? 'border-red-500 focus:ring-red-500/20' 
                        : 'border-neutral-100 focus:ring-green-500/10 focus:border-green-500'
                    }`}
                  />
                  {gstError && (
                    <p className="text-xs text-red-500 mt-1.5 font-medium ml-1">{gstError}</p>
                  )}
                  <p className="text-xs text-neutral-500 mt-1.5 ml-1">
                    With your own GST number you pay GST to the government yourself. Without one, you sell under the
                    admin's GST and hand over the GST amount to the admin.
                  </p>
                </div>

                <FileUpload
                  label={formData.gstNumber ? "GST Certificate" : "GST Certificate (Optional)"}
                  required={!!formData.gstNumber}
                  value={formData.gstDocument}
                  onUploadSuccess={(url) => setFormData(prev => ({ ...prev, gstDocument: url }))}
                />
                
                <div className="pt-2 animate-in slide-in-from-top-2 duration-300">
                  <label className="block text-xs font-bold text-neutral-400 uppercase tracking-widest mb-2 ml-1">
                    FSSAI License Number {isFoodCategory ? <span className="text-red-500">*</span> : <span className="text-neutral-400 font-normal">(Optional)</span>}
                  </label>
                  <input
                    type="text"
                    name="fssaiLicNo"
                    value={formData.fssaiLicNo}
                    onChange={handleInputChange}
                    onBlur={handleFssaiBlur}
                    placeholder="14-digit FSSAI number"
                    className={`w-full px-4 py-3 bg-neutral-50 border rounded-xl focus:ring-4 transition-all ${
                      fssaiError 
                        ? 'border-red-500 focus:ring-red-500/20' 
                        : 'border-neutral-100 focus:ring-green-500/10 focus:border-green-500'
                    }`}
                  />
                  {fssaiError && (
                    <p className="text-xs text-red-500 mt-1.5 font-medium ml-1">{fssaiError}</p>
                  )}
                </div>

                <FileUpload
                  label={isFoodCategory ? "FSSAI License" : "FSSAI License (Optional)"}
                  required={isFoodCategory}
                  value={formData.fssaiLicense}
                  onUploadSuccess={(url) => setFormData(prev => ({ ...prev, fssaiLicense: url }))}
                />
              </div>
            )}

            {/* Step 5: Operations */}
            {currentStep === 5 && (
              <div className="space-y-4">
                <h2 className="text-lg font-bold text-neutral-800 mb-2">Business Operations</h2>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-neutral-400 uppercase tracking-widest mb-2 ml-1">Opening Time</label>
                    <input
                      type="time"
                      name="open"
                      value={formData.workingHours.open}
                      onChange={handleInputChange}
                      className="w-full px-4 py-3 bg-neutral-50 border border-neutral-100 rounded-xl focus:ring-4 focus:ring-green-500/10 focus:border-green-500 transition-all"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-neutral-400 uppercase tracking-widest mb-2 ml-1">Closing Time</label>
                    <input
                      type="time"
                      name="close"
                      value={formData.workingHours.close}
                      onChange={handleInputChange}
                      className="w-full px-4 py-3 bg-neutral-50 border border-neutral-100 rounded-xl focus:ring-4 focus:ring-green-500/10 focus:border-green-500 transition-all"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-bold text-neutral-400 uppercase tracking-widest mb-3 ml-1">Working Days</label>
                  <div className="flex flex-wrap gap-2">
                    {["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"].map(day => (
                      <button
                        key={day}
                        type="button"
                        onClick={() => toggleWorkingDay(day)}
                        className={`px-3 py-2 text-xs font-bold rounded-full border-2 transition-all ${
                          formData.workingHours.workingDays.includes(day)
                          ? 'bg-green-600 text-white border-green-600'
                          : 'bg-white text-neutral-500 border-neutral-100 hover:border-green-200'
                        }`}
                      >
                        {day.slice(0, 3)}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* Step 6: Business Model */}
            {currentStep === 6 && (
              <div className="space-y-6">
                <h2 className="text-lg font-bold text-neutral-800 mb-2">Select Business Model</h2>
                <div className="space-y-4">
                  <div
                    onClick={() => {
                      setFormData(prev => ({ ...prev, businessModel: "Commission", selectedPlanId: "" }));
                    }}
                    className={`p-4 rounded-xl border-2 cursor-pointer transition-all ${
                      formData.businessModel === 'Commission' ? 'border-green-600 bg-green-50' : 'border-neutral-200 bg-white hover:border-green-200'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <div className={`w-5 h-5 rounded-full border-2 flex items-center justify-center ${
                        formData.businessModel === 'Commission' ? 'border-green-600' : 'border-neutral-300'
                      }`}>
                        {formData.businessModel === 'Commission' && <div className="w-2.5 h-2.5 bg-green-600 rounded-full" />}
                      </div>
                      <span className="font-bold text-neutral-800">Commission Based</span>
                    </div>
                    <p className="mt-2 text-sm text-neutral-500 ml-8">Pay a fixed commission percentage on every successful order.</p>
                  </div>
                  
                  <div
                    onClick={() => {
                      setFormData(prev => ({ ...prev, businessModel: "Subscription" }));
                    }}
                    className={`p-4 rounded-xl border-2 cursor-pointer transition-all ${
                      formData.businessModel === 'Subscription' ? 'border-green-600 bg-green-50' : 'border-neutral-200 bg-white hover:border-green-200'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <div className={`w-5 h-5 rounded-full border-2 flex items-center justify-center ${
                        formData.businessModel === 'Subscription' ? 'border-green-600' : 'border-neutral-300'
                      }`}>
                        {formData.businessModel === 'Subscription' && <div className="w-2.5 h-2.5 bg-green-600 rounded-full" />}
                      </div>
                      <span className="font-bold text-neutral-800">Subscription Based</span>
                    </div>
                    <p className="mt-2 text-sm text-neutral-500 ml-8">Pay a fixed periodic fee and keep 100% of your earnings.</p>
                  </div>
                </div>

                {formData.businessModel === 'Subscription' && (
                  <div className="mt-6 space-y-4 animate-in fade-in slide-in-from-top-2 duration-300">
                    <h3 className="text-sm font-bold text-neutral-800">Select a Plan</h3>
                    {subscriptionPlans.length === 0 ? (
                      <p className="text-sm text-neutral-500">No active plans available. Please select commission model.</p>
                    ) : (
                      <div className="relative">
                        <div className="flex items-center justify-center">
                          <button
                            onClick={() => setCurrentPlanIndex(prev => prev > 0 ? prev - 1 : prev)}
                            disabled={currentPlanIndex === 0}
                            className="absolute left-0 z-10 w-10 h-10 flex items-center justify-center bg-white rounded-full shadow border border-neutral-200 disabled:opacity-30 disabled:cursor-not-allowed hover:bg-neutral-50 text-neutral-600"
                          >
                            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M15 18l-6-6 6-6"/></svg>
                          </button>
                          
                          <div className="w-full px-12 transition-all duration-300">
                            {(() => {
                              const plan = subscriptionPlans[currentPlanIndex];
                              if (!plan) return null;
                              const isSelected = formData.selectedPlanId === plan._id;
                              return (
                                <div
                                  key={plan._id}
                                  onClick={() => setFormData(prev => ({ ...prev, selectedPlanId: plan._id }))}
                                  className={`p-6 rounded-2xl border-2 cursor-pointer transition-all relative overflow-hidden ${
                                    isSelected 
                                      ? 'border-green-600 bg-green-50/40 shadow-lg transform scale-[1.02]' 
                                      : 'border-neutral-200 bg-white hover:border-green-300 hover:shadow-md'
                                  }`}
                                >
                                  {isSelected && (
                                    <div className="absolute top-0 left-0 w-full h-1.5 bg-green-500"></div>
                                  )}
                                  
                                  {plan.savings > 0 && (
                                    <div className="absolute top-4 right-4 bg-red-500 text-white text-[11px] font-bold px-3 py-1 rounded-full shadow-sm">
                                      Save ₹{plan.savings}
                                    </div>
                                  )}
                                  
                                  <h4 className={`font-black text-xl ${isSelected ? 'text-green-800' : 'text-neutral-800'}`}>{plan.name}</h4>
                                  
                                  <div className="mt-4 flex items-baseline gap-2">
                                    <span className={`text-4xl font-black ${isSelected ? 'text-green-600' : 'text-neutral-800'}`}>
                                      ₹{plan.discountedPrice}
                                    </span>
                                    <span className="text-sm text-neutral-500 font-medium">/ {plan.duration} days</span>
                                  </div>
                                  
                                  {plan.actualPrice > plan.discountedPrice && (
                                    <p className="text-sm text-neutral-400 line-through mt-1">₹{plan.actualPrice}</p>
                                  )}
                                  
                                  {plan.description && (
                                    <p className={`mt-4 text-sm leading-relaxed ${isSelected ? 'text-green-800/80 font-medium' : 'text-neutral-500'}`}>
                                      {plan.description}
                                    </p>
                                  )}
                                  
                                  <div className="mt-6 flex items-center justify-center">
                                    <div className={`px-4 py-2 rounded-full text-sm font-bold w-full text-center transition-colors ${
                                      isSelected ? 'bg-green-600 text-white shadow-sm' : 'bg-neutral-100 text-neutral-600'
                                    }`}>
                                      {isSelected ? '✓ Selected' : 'Tap to Select'}
                                    </div>
                                  </div>
                                </div>
                              );
                            })()}
                          </div>

                          <button
                            onClick={() => setCurrentPlanIndex(prev => prev < subscriptionPlans.length - 1 ? prev + 1 : prev)}
                            disabled={currentPlanIndex === subscriptionPlans.length - 1}
                            className="absolute right-0 z-10 w-10 h-10 flex items-center justify-center bg-white rounded-full shadow border border-neutral-200 disabled:opacity-30 disabled:cursor-not-allowed hover:bg-neutral-50 text-neutral-600"
                          >
                            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M9 18l6-6-6-6"/></svg>
                          </button>
                        </div>
                        
                        {subscriptionPlans.length > 1 && (
                          <div className="flex justify-center gap-2 mt-5">
                            {subscriptionPlans.map((_, idx) => (
                              <button
                                key={idx}
                                onClick={() => setCurrentPlanIndex(idx)}
                                className={`h-2 rounded-full transition-all ${
                                  idx === currentPlanIndex ? 'w-6 bg-green-600' : 'w-2 bg-neutral-300 hover:bg-neutral-400'
                                }`}
                              />
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Navigation Buttons */}
            <div className="pt-6 flex gap-4">
              {currentStep > 1 && (
                <button
                  onClick={prevStep}
                  className="flex-1 py-4 bg-neutral-100 text-neutral-600 rounded-2xl font-bold hover:bg-neutral-200 transition-all"
                >
                  Back
                </button>
              )}
              <button
                onClick={nextStep}
                disabled={loading}
                className="flex-[2] py-4 bg-green-600 text-white rounded-2xl font-bold hover:bg-green-700 transition-all shadow-lg shadow-green-100 disabled:bg-neutral-200"
              >
                {loading ? 'Processing...' : currentStep === 6 ? 'Register Store' : 'Save & Continue'}
              </button>
            </div>

            <div className="text-center pt-4">
               <button
                  type="button"
                  onClick={() => navigate("/seller/login")}
                  className="text-xs font-bold text-neutral-400 uppercase tracking-widest hover:text-green-600 transition-all"
                >
                  Already have an account? Login
               </button>
            </div>
          </div>
        </div>
      </div>

    </div>
  );
}
