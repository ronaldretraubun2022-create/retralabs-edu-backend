import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { env } from '../../config/env.js';
import { LICENSE_KEY_PREFIX } from './constants.js';

const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const LICENSE_KEY_VERSION = 'V2';
const PAYLOAD_LENGTH = 16;
const CHECKSUM_LENGTH = 4;

const payloadPattern = /^[A-Z2-9]{16}$/;
const versionedBodyPattern = /^V2(?:-[A-Z2-9]{4}){5}$/;

const normalizeBody = (body: string) =>
  body.replace(/-/g, '').toUpperCase();

export const normalizeLicenseKey = (licenseKey: string) => {
  if (typeof licenseKey !== 'string') return '';
  return licenseKey.trim().replace(/\s+/g, '').toUpperCase();
};

export const calculateLicenseKeyChecksum = (payload: string) => {
  const normalizedPayload = normalizeBody(payload);

  if (
    normalizedPayload.length !== PAYLOAD_LENGTH ||
    !payloadPattern.test(normalizedPayload)
  ) {
    return '';
  }

  const digest = createHmac('sha256', env.LICENSE_KEY_PEPPER)
    .update(
      `checksum:${LICENSE_KEY_PREFIX}:${LICENSE_KEY_VERSION}:${normalizedPayload}`,
    )
    .digest();

  return Array.from(
    digest.subarray(0, CHECKSUM_LENGTH),
    (byte) => alphabet[byte % alphabet.length],
  ).join('');
};

const randomCharacters = (length: number) => {
  const bytes = randomBytes(length);

  return Array.from(
    bytes,
    (byte) => alphabet[byte % alphabet.length],
  ).join('');
};

export const formatLicenseKeyBody = (body: string) => {
  const compact = normalizeBody(body);
  return compact.match(/.{1,4}/g)?.join('-') ?? compact;
};

export const isValidLicenseKeyFormat = (licenseKey: string) => {
  try {
    const normalized = normalizeLicenseKey(licenseKey);
    const requiredPrefix = `${LICENSE_KEY_PREFIX}-${LICENSE_KEY_VERSION}-`;

    if (!normalized.startsWith(requiredPrefix)) return false;

    const body = normalized.slice(LICENSE_KEY_PREFIX.length + 1);

    if (!versionedBodyPattern.test(body)) return false;

    const groups = body.split('-');
    const compact = groups.slice(1).join('');

    if (compact.length !== PAYLOAD_LENGTH + CHECKSUM_LENGTH) {
      return false;
    }

    const payload = compact.slice(0, PAYLOAD_LENGTH);
    const checksum = compact.slice(PAYLOAD_LENGTH);
    const expectedChecksum = calculateLicenseKeyChecksum(payload);

    if (
      checksum.length !== CHECKSUM_LENGTH ||
      expectedChecksum.length !== CHECKSUM_LENGTH
    ) {
      return false;
    }

    return timingSafeEqual(
      Buffer.from(checksum, 'utf8'),
      Buffer.from(expectedChecksum, 'utf8'),
    );
  } catch {
    return false;
  }
};

export const generateLicenseKey = () => {
  const payload = randomCharacters(PAYLOAD_LENGTH);
  const checksum = calculateLicenseKeyChecksum(payload);
  const formattedBody = formatLicenseKeyBody(`${payload}${checksum}`);

  return `${LICENSE_KEY_PREFIX}-${LICENSE_KEY_VERSION}-${formattedBody}`;
};

export const hashLicenseKey = (licenseKey: string) => {
  const normalized = normalizeLicenseKey(licenseKey);

  return createHmac('sha256', env.LICENSE_KEY_PEPPER)
    .update(`license:${normalized}`)
    .digest('hex');
};

export const hashSensitiveValue = (kind: string, value: string) =>
  createHmac('sha256', env.LICENSE_KEY_PEPPER)
    .update(`${kind}:${value.trim()}`)
    .digest('hex');

export const licenseKeyPrefixFor = (licenseKey: string) => {
  const normalized = normalizeLicenseKey(licenseKey);
  const parts = normalized.split('-');

  if (
    parts.length === 7 &&
    parts[0] === LICENSE_KEY_PREFIX &&
    parts[1] === LICENSE_KEY_VERSION
  ) {
    return `${parts[0]}-${parts[2]}`;
  }

  return parts.length >= 2
    ? `${parts[0]}-${parts[1]}`
    : normalized.slice(0, 10);
};

export const maskLicenseKey = (licenseKey: string) => {
  const normalized = normalizeLicenseKey(licenseKey);
  const parts = normalized.split('-');

  if (
    parts.length !== 7 ||
    parts[0] !== LICENSE_KEY_PREFIX ||
    parts[1] !== LICENSE_KEY_VERSION
  ) {
    return `${normalized.slice(0, 10)}****`;
  }

  return `${parts[0]}-${parts[1]}-${parts[2]}-****-****-****-****`;
};
