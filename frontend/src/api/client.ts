import axios, { AxiosError, InternalAxiosRequestConfig } from 'axios';
import { clearAccessToken, getAccessToken, setAccessToken } from './tokenStore';

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || '/api';

export const apiClient = axios.create({
  baseURL: API_BASE_URL,
  withCredentials: true,
});

let activeRefreshPromise: Promise<string | null> | null = null;
let onAuthExpiredHandler: (() => void) | null = null;

export function registerAuthExpiredHandler(handler: () => void): void {
  onAuthExpiredHandler = handler;
}

function isDevelopHostPage(): boolean {
  return typeof window !== 'undefined' && window.location.pathname.startsWith('/develop');
}

export async function refreshAccessToken(): Promise<string | null> {
  if (activeRefreshPromise) {
    return activeRefreshPromise;
  }

  activeRefreshPromise = (async () => {
    try {
      const headers: Record<string, string> = {};
      if (isDevelopHostPage()) {
        headers['X-Pishkar-Main'] = '1';
      }
      const response = await axios.post<{ access: string }>(
        `${API_BASE_URL}/auth/token/refresh/`,
        {},
        { withCredentials: true, headers }
      );
      const nextAccess = response.data.access;
      setAccessToken(nextAccess);
      return nextAccess;
    } catch {
      clearAccessToken();
      return null;
    } finally {
      activeRefreshPromise = null;
    }
  })();

  return activeRefreshPromise;
}

const SKIP_REFRESH_PATHS = [
  '/auth/login/',
  '/auth/register/',
  '/auth/verify-otp/',
  '/auth/complete-registration/',
  '/auth/resend-otp/',
  '/auth/token/refresh/',
  '/auth/logout/',
];

apiClient.interceptors.request.use((config: InternalAxiosRequestConfig) => {
  const token = getAccessToken();
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  if (isDevelopHostPage()) {
    config.headers['X-Pishkar-Main'] = '1';
  }
  return config;
});

apiClient.interceptors.response.use(
  (response) => response,
  async (error: AxiosError) => {
    const originalRequest = error.config as
      | (InternalAxiosRequestConfig & { _retry?: boolean })
      | undefined;

    if (!originalRequest || error.response?.status !== 401) {
      return Promise.reject(error);
    }

    const requestUrl = originalRequest.url || '';
    const shouldSkip = SKIP_REFRESH_PATHS.some((path) => requestUrl.includes(path));
    if (shouldSkip || originalRequest._retry) {
      return Promise.reject(error);
    }

    originalRequest._retry = true;
    const newToken = await refreshAccessToken();
    if (!newToken) {
      onAuthExpiredHandler?.();
      return Promise.reject(error);
    }

    originalRequest.headers.Authorization = `Bearer ${newToken}`;
    return apiClient(originalRequest);
  }
);

export function extractApiErrorMessage(
  error: unknown,
  fallback = 'خطایی در ارتباط با سرور رخ داد.'
): string {
  if (!axios.isAxiosError(error)) {
    return fallback;
  }

  const raw = error.response?.data as unknown;
  if (!raw) {
    return fallback;
  }

  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith('<')) {
      return fallback;
    }
    return trimmed;
  }

  if (typeof raw !== 'object' || Array.isArray(raw)) {
    return fallback;
  }

  const data = raw as Record<string, unknown>;
  if (typeof data.detail === 'string' && data.detail.trim()) {
    return data.detail;
  }

  for (const value of Object.values(data)) {
    if (typeof value === 'string' && value.trim()) {
      return value;
    }
    if (Array.isArray(value) && value.length > 0 && typeof value[0] === 'string') {
      return value[0];
    }
  }

  return fallback;
}
