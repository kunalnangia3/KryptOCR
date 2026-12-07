import crypto from 'crypto';

// Verhoeff multiplication table
const D_TABLE: number[][] = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  [1, 2, 3, 4, 0, 6, 7, 8, 9, 5],
  [2, 3, 4, 0, 1, 7, 8, 9, 5, 6],
  [3, 4, 0, 1, 2, 8, 9, 5, 6, 7],
  [4, 0, 1, 2, 3, 9, 5, 6, 7, 8],
  [5, 9, 8, 7, 6, 0, 4, 3, 2, 1],
  [6, 5, 9, 8, 7, 1, 0, 4, 3, 2],
  [7, 6, 5, 9, 8, 2, 1, 0, 4, 3],
  [8, 7, 6, 5, 9, 3, 2, 1, 0, 4],
  [9, 8, 7, 6, 5, 4, 3, 2, 1, 0],
];

// Verhoeff permutation table
const P_TABLE: number[][] = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  [1, 5, 7, 6, 2, 8, 3, 0, 9, 4],
  [5, 8, 0, 3, 7, 9, 6, 1, 4, 2],
  [8, 9, 1, 6, 0, 4, 3, 5, 2, 7],
  [9, 4, 5, 3, 1, 2, 6, 8, 7, 0],
  [4, 2, 8, 6, 5, 7, 3, 9, 0, 1],
  [2, 7, 9, 3, 8, 0, 6, 4, 1, 5],
  [7, 0, 4, 6, 9, 1, 3, 2, 5, 8],
];

const INV_TABLE: number[] = [0, 4, 3, 2, 1, 5, 6, 7, 8, 9];

export function validateVerhoeff(numStr: string): boolean {
  const digits = numStr.replace(/\D/g, '');
  if (!/^\d{12}$/.test(digits)) return false;
  // Synthetic test numbers must not start with 0 or 1 in Aadhaar format
  if (digits[0] === '0' || digits[0] === '1') return false;
  let c = 0;
  const arr = digits.split('').map(Number).reverse();
  for (let i = 0; i < arr.length; i++) {
    c = D_TABLE[c][P_TABLE[i % 8][arr[i]]];
  }
  return c === 0;
}

export function generateVerhoeffCheckDigit(base11Digits: string): string {
  const arr = base11Digits.split('').map(Number).reverse();
  let c = 0;
  for (let i = 0; i < arr.length; i++) {
    c = D_TABLE[c][P_TABLE[(i + 1) % 8][arr[i]]];
  }
  return String(INV_TABLE[c]);
}

export function generateSyntheticAadhaar(seedNum: number): string {
  // Deterministic 11-digit synthetic base starting with 99 (clearly synthetic range)
  const middle = String(100000000 + ((seedNum * 79193 + 13579) % 899999999)).slice(0, 9);
  const base11 = `99${middle}`;
  const check = generateVerhoeffCheckDigit(base11);
  return `${base11}${check}`;
}

export function maskAadhaar(raw: string | null | undefined): string {
  if (!raw) return '';
  const digits = raw.replace(/\D/g, '');
  if (digits.length < 4) return 'XXXX-XXXX-XXXX';
  const last4 = digits.slice(-4);
  return `XXXX-XXXX-${last4}`;
}

export function hashSensitiveId(raw: string): string {
  const salt = process.env.SENSITIVE_HASH_SALT || 'dbskills-synthetic-vault-salt-2026';
  return crypto.createHmac('sha256', salt).update(raw.replace(/\D/g, '')).digest('hex');
}
