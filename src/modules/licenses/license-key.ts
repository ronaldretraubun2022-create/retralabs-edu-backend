import { createHmac, randomBytes } from 'node:crypto';
import { env } from '../../config/env.js';
import { LICENSE_KEY_PREFIX } from './constants.js';

const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const groupedBodyPattern = /^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/;

const normalizeBody = (body: string) => body.replace(/-/g, '').toUpperCase();

const checksumFor = (payload: string) => {
  const digest = createHmac('sha256', env.LICENSE_KEY_PEPPER)
    .update(`checksum:${payload}`)
    .digest();
  return alphabet[digest[0] % alphabet.length];
};

const randomCharacters = (length: number) => {
  const bytes = randomBytes(length);
  return Array.from(bytes, (byte) => alphabet[byte % alphabet.length]).join('');
};

const group = (value: string) => value.match(/.{1,4}/g)?.join('-') ?? value;

export const normalizeLicenseKey = (licenseKey: string) =>
  licenseKey.trim().toUpperCase().replace(/\s+/g, '');

export const isValidLicenseKeyFormat = (licenseKey: string) => {
  const normalized = normalizeLicenseKey(licenseKey);
  if (!normalized.startsWith(`${LICENSE_KEY_PREFIX}-`)) return false;
  const body = normalized.slice(LICENSE_KEY_PREFIX.length + 1);
  if (!groupedBodyPattern.test(body)) return false;
  const compact = normalizeBody(body);
  const payload = compact.slice(0, -1);
  return checksumFor(payload) === compact.at(-1);
};

export const generateLicenseKey = () => {
  const payload = randomCharacters(15);
  return `${LICENSE_KEY_PREFIX}-${group(`${payload}${checksumFor(payload)}`)}`;
};

export const hashLicenseKey = (licenseKey: string) =>
  createHmac('sha256', env.LICENSE_KEY_PEPPER)
    .update(`license:${normalizeLicenseKey(licenseKey)}`)
    .digest('hex');

export const hashSensitiveValue = (kind: string, value: string) =>
  createHmac('sha256', env.LICENSE_KEY_PEPPER).update(`${kind}:${value.trim()}`).digest('hex');

export const licenseKeyPrefixFor = (licenseKey: string) => {
  const normalized = normalizeLicenseKey(licenseKey);
  const parts = normalized.split('-');
  return parts.length >= 2 ? `${parts[0]}-${parts[1]}` : normalized.slice(0, 10);
};

export const maskLicenseKey = (licenseKey: string) => {
  const normalized = normalizeLicenseKey(licenseKey);
  const parts = normalized.split('-');
  if (parts.length !== 5) return `${normalized.slice(0, 10)}****`;
  return `${parts[0]}-${parts[1]}-****-****-${parts[4]}`;
};
