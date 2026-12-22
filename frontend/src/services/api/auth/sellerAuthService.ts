import api, { setAuthToken, removeAuthToken } from '../config';

export interface SendOTPResponse {
  success: boolean;
  message: string;
}

export interface VerifyOTPResponse {
  success: boolean;
  message: string;
  data: {
    token: string;
    user: {
      id: string;
      sellerName: string;
      mobile: string;
      email: string;
      storeName: string;
      status: string;
      logo?: string;
      address?: string;
      city?: string;
    };
  };
}

export interface RegisterData {
  sellerName: string;
  mobile: string;
  email: string;
  storeName: string;
  category?: string; // primary category (optional if categories array provided)
  categories: string[]; // multiple categories
  address: string;
  city: string;
  serviceableArea?: string;
  searchLocation?: string;
  pincode?: string;
  latitude?: string;
  longitude?: string;
  serviceRadiusKm?: string | number;
  fssaiLicNo?: string;
  fssaiLicense?: string;
  gstNumber?: string;
  gstDocument?: string;
  aadharNumber: string;
  aadharDocument: string;
  aadharDocumentBack: string;
  panCard: string;
  panDocument: string;
  profile?: string;
  storeImage?: string;
  businessLicense?: string;
}

export interface RegisterResponse {
  success: boolean;
  message: string;
  data: {
    token: string;
    user: {
      id: string;
      sellerName: string;
      mobile: string;
      email: string;
      storeName: string;
      status: string;
      categories?: string[];
    };
  };
}

/**
 * Send OTP to seller mobile number
 */
export const sendOTP = async (mobile: string, type: 'login' | 'register' = 'login'): Promise<SendOTPResponse> => {
  const response = await api.post<SendOTPResponse>('/auth/seller/send-otp', { mobile, type });
  return response.data;
};

/**
 * Verify OTP and login seller
 */
export const verifyOTP = async (mobile: string, otp: string, type: 'login' | 'register' = 'login'): Promise<VerifyOTPResponse> => {
  const response = await api.post<VerifyOTPResponse>('/auth/seller/verify-otp', { mobile, otp, type });
  return response.data;
};

/**
 * Register new seller
 */
export const register = async (data: RegisterData): Promise<RegisterResponse> => {
  const response = await api.post<RegisterResponse>('/auth/seller/register', data);
  return response.data;
};

/**
 * Get current seller profile
 */
export const getSellerProfile = async (): Promise<any> => {
  const response = await api.get('/auth/seller/profile');
  return response.data;
};

/**
 * Update seller profile
 */
export const updateSellerProfile = async (data: any): Promise<any> => {
  const response = await api.put('/auth/seller/profile', data);
  return response.data;
};

/**
 * Logout seller
 */
export const logout = (): void => {
  removeAuthToken();
};

/**
 * Toggle shop status (Open/Close)
 */
export const toggleShopStatus = async (): Promise<any> => {
  const response = await api.put('/auth/seller/toggle-shop-status');
  return response.data;
};

/**
 * Re-submit for approval
 */
export const reSubmitApproval = async (): Promise<any> => {
  const response = await api.put('/auth/seller/resubmit-approval');
  return response.data;
};

/**
 * Send OTP for seller account deletion
 */
export const sendDeleteOtp = async (): Promise<any> => {
  const response = await api.post('/auth/seller/profile/delete-otp');
  return response.data;
};

/**
 * Delete seller account securely
 */
export const deleteSellerAccount = async (data: { otp: string; confirmText: string }): Promise<any> => {
  const response = await api.delete('/auth/seller/profile', { data });
  return response.data;
};


