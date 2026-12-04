import { apiClient, refreshAccessToken } from './client';
import {
  CompleteRegistrationPayload,
  CompleteRegistrationResponse,
  LoginPayload,
  LoginResponse,
  RegisterPayload,
  RegisterResponse,
  ResendOtpResponse,
  VerifyOtpPayload,
  VerifyOtpResponse,
} from './types';

export const authApi = {
  async register(payload: RegisterPayload): Promise<RegisterResponse> {
    const { data } = await apiClient.post<RegisterResponse>('/auth/register/', payload);
    return data;
  },

  async verifyOtp(payload: VerifyOtpPayload): Promise<VerifyOtpResponse> {
    const { data } = await apiClient.post<VerifyOtpResponse>('/auth/verify-otp/', payload);
    return data;
  },

  async completeRegistration(
    payload: CompleteRegistrationPayload
  ): Promise<CompleteRegistrationResponse> {
    const { data } = await apiClient.post<CompleteRegistrationResponse>(
      '/auth/complete-registration/',
      payload
    );
    return data;
  },

  async resendOtp(phone: string): Promise<ResendOtpResponse> {
    const { data } = await apiClient.post<ResendOtpResponse>('/auth/resend-otp/', { phone });
    return data;
  },

  async login(payload: LoginPayload): Promise<LoginResponse> {
    const { data } = await apiClient.post<LoginResponse>('/auth/login/', payload);
    return data;
  },

  refreshToken: refreshAccessToken,

  async logout(): Promise<void> {
    await apiClient.post('/auth/logout/', {});
  },
};
