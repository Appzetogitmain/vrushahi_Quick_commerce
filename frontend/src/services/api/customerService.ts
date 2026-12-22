import api from './config';

export interface CustomerProfile {
  id: string;
  name: string;
  phone: string;
  email: string;
  dateOfBirth?: string;
  registrationDate: string;
  status: string;
  refCode: string;
  walletAmount: number;
  totalOrders: number;
  totalSpent: number;
}

export interface GetProfileResponse {
  success: boolean;
  message: string;
  data: CustomerProfile;
}

export interface UpdateProfileData {
  name?: string;
  email?: string;
  dateOfBirth?: string;
}

export interface UpdateProfileResponse {
  success: boolean;
  message: string;
  data: CustomerProfile;
}

/**
 * Get customer profile
 */
export const getProfile = async (): Promise<GetProfileResponse> => {
  const response = await api.get<GetProfileResponse>('/customer/profile');
  return response.data;
};

/**
 * Update customer profile
 */
export const updateProfile = async (
  data: UpdateProfileData,
  token?: string
): Promise<UpdateProfileResponse> => {
  // `token` lets callers update the profile right after OTP login, before the
  // session has been stored.
  const response = await api.put<UpdateProfileResponse>(
    '/customer/profile',
    data,
    token ? { headers: { Authorization: `Bearer ${token}` } } : undefined
  );
  return response.data;
};

/**
 * Send OTP for account deletion
 */
export const sendDeleteOtp = async (): Promise<{ success: boolean; message: string; sessionId?: string }> => {
  const response = await api.post<{ success: boolean; message: string; sessionId?: string }>('/customer/profile/delete-otp');
  return response.data;
};

/**
 * Delete customer account securely
 */
export const deleteAccount = async (data: { otp: string; confirmText: string }): Promise<{ success: boolean; message: string }> => {
  const response = await api.delete<{ success: boolean; message: string }>('/customer/profile', { data });
  return response.data;
};

