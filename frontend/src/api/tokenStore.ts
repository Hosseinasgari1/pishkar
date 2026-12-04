let accessTokenInMemory: string | null = null;

const PENDING_PHONE_KEY = 'pishkar_pending_phone';
const PENDING_DEV_CODE_KEY = 'pishkar_pending_dev_code';
const REGISTRATION_TOKEN_KEY = 'pishkar_registration_token';

export function getAccessToken(): string | null {
  return accessTokenInMemory;
}

export function setAccessToken(token: string | null): void {
  accessTokenInMemory = token;
}

export function clearAccessToken(): void {
  accessTokenInMemory = null;
}

export function getPendingPhone(): string | null {
  try {
    return sessionStorage.getItem(PENDING_PHONE_KEY);
  } catch {
    return null;
  }
}

export function setPendingPhone(phone: string | null): void {
  try {
    if (phone) {
      sessionStorage.setItem(PENDING_PHONE_KEY, phone);
    } else {
      sessionStorage.removeItem(PENDING_PHONE_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

export function getPendingDevCode(): string | null {
  try {
    return sessionStorage.getItem(PENDING_DEV_CODE_KEY);
  } catch {
    return null;
  }
}

export function setPendingDevCode(code: string | null): void {
  try {
    if (code) {
      sessionStorage.setItem(PENDING_DEV_CODE_KEY, code);
    } else {
      sessionStorage.removeItem(PENDING_DEV_CODE_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

export function getRegistrationToken(): string | null {
  try {
    return sessionStorage.getItem(REGISTRATION_TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setRegistrationToken(token: string | null): void {
  try {
    if (token) {
      sessionStorage.setItem(REGISTRATION_TOKEN_KEY, token);
    } else {
      sessionStorage.removeItem(REGISTRATION_TOKEN_KEY);
    }
  } catch {
    // ignore storage errors
  }
}
