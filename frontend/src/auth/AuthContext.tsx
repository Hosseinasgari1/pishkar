import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { authApi } from '../api/authApi';
import { registerAuthExpiredHandler } from '../api/client';
import { profileApi } from '../api/profileApi';
import {
  clearAccessToken,
  getPendingDevCode,
  getPendingPhone,
  getRegistrationToken,
  setAccessToken,
  setPendingDevCode,
  setPendingPhone,
  setRegistrationToken,
} from '../api/tokenStore';
import {
  CompleteRegistrationPayload,
  LoginPayload,
  RegisterPayload,
  RegisterResponse,
  ResendOtpResponse,
  User,
  UserRole,
  VerifyOtpPayload,
} from '../api/types';

export type VerifyOtpResult =
  | { nextStep: 'complete_registration'; phone: string }
  | { nextStep: 'authenticated'; user: User };

interface AuthContextValue {
  user: User | null;
  isBootstrapping: boolean;
  pendingPhone: string | null;
  devCode: string | null;
  registrationToken: string | null;
  register: (payload: RegisterPayload) => Promise<RegisterResponse>;
  verifyOtp: (payload: VerifyOtpPayload) => Promise<VerifyOtpResult>;
  completeRegistration: (
    payload: Omit<CompleteRegistrationPayload, 'registration_token'>
  ) => Promise<User>;
  resendOtp: (phone: string) => Promise<ResendOtpResponse>;
  login: (payload: LoginPayload) => Promise<User>;
  selectRole: (role: UserRole) => Promise<User>;
  refreshUser: () => Promise<User | null>;
  logout: () => Promise<void>;
  setPendingVerification: (
    phone: string | null,
    code?: string | null,
    regToken?: string | null
  ) => void;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [isBootstrapping, setIsBootstrapping] = useState(true);
  const [pendingPhone, setPendingPhoneState] = useState<string | null>(() => getPendingPhone());
  const [devCode, setDevCodeState] = useState<string | null>(() => getPendingDevCode());
  const [registrationToken, setRegistrationTokenState] = useState<string | null>(() =>
    getRegistrationToken()
  );

  const setPendingVerification = useCallback(
    (phone: string | null, code: string | null = null, regToken: string | null = null) => {
      setPendingPhoneState(phone);
      setPendingPhone(phone);
      setDevCodeState(code);
      setPendingDevCode(code);
      setRegistrationTokenState(regToken);
      setRegistrationToken(regToken);
    },
    []
  );

  useEffect(() => {
    registerAuthExpiredHandler(() => {
      clearAccessToken();
      setUser(null);
    });
  }, []);

  useEffect(() => {
    let isMounted = true;

    async function bootstrapSession() {
      try {
        const token = await authApi.refreshToken();
        if (token && isMounted) {
          const me = await profileApi.getMe();
          if (isMounted) {
            setUser(me);
            if (me.is_phone_verified) {
              setPendingVerification(null, null, null);
            }
          }
        }
      } catch {
        clearAccessToken();
        if (isMounted) {
          setUser(null);
        }
      } finally {
        if (isMounted) {
          setIsBootstrapping(false);
        }
      }
    }

    void bootstrapSession();

    return () => {
      isMounted = false;
    };
  }, [setPendingVerification]);

  const register = useCallback(
    async (payload: RegisterPayload): Promise<RegisterResponse> => {
      const response = await authApi.register(payload);
      setPendingVerification(response.phone, response.dev_code ?? null, null);
      return response;
    },
    [setPendingVerification]
  );

  const verifyOtp = useCallback(
    async (payload: VerifyOtpPayload): Promise<VerifyOtpResult> => {
      const response = await authApi.verifyOtp(payload);
      if (response.next_step === 'complete_registration' && response.registration_token) {
        const verifiedPhone = response.phone || payload.phone;
        setPendingVerification(verifiedPhone, null, response.registration_token);
        return { nextStep: 'complete_registration', phone: verifiedPhone };
      }
      if (response.access && response.user) {
        setAccessToken(response.access);
        setUser(response.user);
        setPendingVerification(null, null, null);
        return { nextStep: 'authenticated', user: response.user };
      }
      throw new Error('پاسخ نامعتبر از سرور تایید کد.');
    },
    [setPendingVerification]
  );

  const completeRegistration = useCallback(
    async (payload: Omit<CompleteRegistrationPayload, 'registration_token'>): Promise<User> => {
      const token = registrationToken || getRegistrationToken();
      if (!token) {
        throw new Error('توکن تایید شماره موبایل یافت نشد. لطفاً دوباره ثبت‌نام کنید.');
      }
      const response = await authApi.completeRegistration({
        ...payload,
        registration_token: token,
      });
      setAccessToken(response.access);
      setUser(response.user);
      setPendingVerification(null, null, null);
      return response.user;
    },
    [registrationToken, setPendingVerification]
  );

  const resendOtp = useCallback(
    async (phone: string): Promise<ResendOtpResponse> => {
      const response = await authApi.resendOtp(phone);
      setPendingVerification(phone, response.dev_code ?? null, null);
      return response;
    },
    [setPendingVerification]
  );

  const login = useCallback(
    async (payload: LoginPayload): Promise<User> => {
      const response = await authApi.login(payload);
      setAccessToken(response.access);
      setUser(response.user);
      setPendingVerification(null, null, null);
      return response.user;
    },
    [setPendingVerification]
  );

  const selectRole = useCallback(async (role: UserRole): Promise<User> => {
    const response = await profileApi.selectRole(role);
    setUser(response.user);
    return response.user;
  }, []);

  const refreshUser = useCallback(async (): Promise<User | null> => {
    const me = await profileApi.getMe();
    setUser(me);
    return me;
  }, []);

  const logout = useCallback(async (): Promise<void> => {
    try {
      await authApi.logout();
    } finally {
      clearAccessToken();
      setUser(null);
      setPendingVerification(null, null, null);
    }
  }, [setPendingVerification]);

  return (
    <AuthContext.Provider
      value={{
        user,
        isBootstrapping,
        pendingPhone,
        devCode,
        registrationToken,
        register,
        verifyOtp,
        completeRegistration,
        resendOtp,
        login,
        selectRole,
        refreshUser,
        logout,
        setPendingVerification,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
