import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { authApi } from '../api/authApi';
import { registerAuthExpiredHandler } from '../api/client';
import { profileApi } from '../api/profileApi';
import {
  clearAccessToken,
  getPendingDevCode,
  getPendingPhone,
  setAccessToken,
  setPendingDevCode,
  setPendingPhone,
} from '../api/tokenStore';
import {
  LoginPayload,
  RegisterPayload,
  RegisterResponse,
  ResendOtpResponse,
  User,
  UserRole,
  VerifyOtpPayload,
} from '../api/types';

interface AuthContextValue {
  user: User | null;
  isBootstrapping: boolean;
  pendingPhone: string | null;
  devCode: string | null;
  register: (payload: RegisterPayload) => Promise<RegisterResponse>;
  verifyOtp: (payload: VerifyOtpPayload) => Promise<User>;
  resendOtp: (phone: string) => Promise<ResendOtpResponse>;
  login: (payload: LoginPayload) => Promise<User>;
  selectRole: (role: UserRole) => Promise<User>;
  refreshUser: () => Promise<User | null>;
  logout: () => Promise<void>;
  setPendingVerification: (phone: string | null, code?: string | null) => void;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [isBootstrapping, setIsBootstrapping] = useState(true);
  const [pendingPhone, setPendingPhoneState] = useState<string | null>(() => getPendingPhone());
  const [devCode, setDevCodeState] = useState<string | null>(() => getPendingDevCode());

  const setPendingVerification = useCallback((phone: string | null, code: string | null = null) => {
    setPendingPhoneState(phone);
    setPendingPhone(phone);
    setDevCodeState(code);
    setPendingDevCode(code);
  }, []);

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
              setPendingVerification(null, null);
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
      setPendingVerification(response.phone, response.dev_code ?? null);
      return response;
    },
    [setPendingVerification]
  );

  const verifyOtp = useCallback(
    async (payload: VerifyOtpPayload): Promise<User> => {
      const response = await authApi.verifyOtp(payload);
      setAccessToken(response.access);
      setUser(response.user);
      setPendingVerification(null, null);
      return response.user;
    },
    [setPendingVerification]
  );

  const resendOtp = useCallback(
    async (phone: string): Promise<ResendOtpResponse> => {
      const response = await authApi.resendOtp(phone);
      setPendingVerification(phone, response.dev_code ?? null);
      return response;
    },
    [setPendingVerification]
  );

  const login = useCallback(
    async (payload: LoginPayload): Promise<User> => {
      const response = await authApi.login(payload);
      setAccessToken(response.access);
      setUser(response.user);
      setPendingVerification(null, null);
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
      setPendingVerification(null, null);
    }
  }, [setPendingVerification]);

  return (
    <AuthContext.Provider
      value={{
        user,
        isBootstrapping,
        pendingPhone,
        devCode,
        register,
        verifyOtp,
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
    throw new Error('useAuth must be used within AuthProvider');
  }
  return ctx;
}
