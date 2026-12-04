const PERSIAN_ARABIC_DIGITS: Record<string, string> = {
  '۰': '0',
  '۱': '1',
  '۲': '2',
  '۳': '3',
  '۴': '4',
  '۵': '5',
  '۶': '6',
  '۷': '7',
  '۸': '8',
  '۹': '9',
  '٠': '0',
  '١': '1',
  '٢': '2',
  '٣': '3',
  '٤': '4',
  '٥': '5',
  '٦': '6',
  '٧': '7',
  '٨': '8',
  '٩': '9',
};

const LEGAL_ID_WEIGHTS = [29, 27, 23, 19, 17, 29, 27, 23, 19, 17];

export function toAsciiDigits(input: string): string {
  return input.replace(/[۰-۹٠-٩]/g, (ch) => PERSIAN_ARABIC_DIGITS[ch] ?? ch);
}

export function normalizeIranianPhoneClient(raw: string): string | null {
  let cleaned = toAsciiDigits(raw).trim().replace(/[\s\-().]+/g, '');
  if (cleaned.startsWith('+98')) {
    cleaned = `0${cleaned.slice(3)}`;
  } else if (cleaned.startsWith('0098')) {
    cleaned = `0${cleaned.slice(4)}`;
  } else if (cleaned.startsWith('98') && cleaned.length === 12) {
    cleaned = `0${cleaned.slice(2)}`;
  } else if (cleaned.startsWith('9') && cleaned.length === 10) {
    cleaned = `0${cleaned}`;
  }
  return /^09\d{9}$/.test(cleaned) ? cleaned : null;
}

export function normalizeIranianNationalCodeClient(raw: string): string | null {
  const cleaned = toAsciiDigits(raw).trim().replace(/[\s\-]+/g, '');
  if (!/^\d{10}$/.test(cleaned)) {
    return null;
  }
  if (/^(\d)\1{9}$/.test(cleaned)) {
    return null;
  }
  const digits = cleaned.split('').map(Number);
  const check = digits[9];
  let sum = 0;
  for (let i = 0; i < 9; i += 1) {
    sum += digits[i] * (10 - i);
  }
  const remainder = sum % 11;
  const expected = remainder < 2 ? remainder : 11 - remainder;
  return check === expected ? cleaned : null;
}

export function normalizeIranianLegalIdClient(raw: string): string | null {
  const cleaned = toAsciiDigits(raw).trim().replace(/[\s\-]+/g, '');
  if (!/^\d{11}$/.test(cleaned)) {
    return null;
  }
  if (/^(\d)\1{10}$/.test(cleaned)) {
    return null;
  }
  const digits = cleaned.split('').map(Number);
  const dec = digits[9] + 2;
  let sum = 0;
  for (let i = 0; i < 10; i += 1) {
    sum += (digits[i] + dec) * LEGAL_ID_WEIGHTS[i];
  }
  const remainder = sum % 11;
  const expected = remainder === 10 ? 0 : remainder;
  return digits[10] === expected ? cleaned : null;
}
