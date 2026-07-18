import { createHmac, timingSafeEqual } from 'node:crypto';
import { AppError } from '../../common/errors/app-error.js';
import { env } from '../../config/env.js';
import { deviceMismatch, licenseTokenExpired, licenseTokenInvalid } from './errors.js';

export type LicenseTokenPayload = {
  licenseId: string;
  activationId: string;
  deviceIdHash: string;
  packageName: string;
  schoolId: string | null;
  status: string;
  issuedAt: string;
  expiresAt: string | null;
  validationDueAt: string;
  offlineGraceUntil: string;
  tokenVersion: number;
  typ: 'license';
  iss: string;
  aud: string;
  iat: number;
  exp: number;
};

const base64UrlJson = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');

const sign = (value: string) =>
  createHmac('sha256', env.LICENSE_TOKEN_SECRET).update(value).digest('base64url');

export const createLicenseToken = (
  payload: Omit<LicenseTokenPayload, 'typ' | 'iss' | 'aud' | 'iat' | 'exp'>,
) => {
  const now = Math.floor(Date.now() / 1000);
  const header = base64UrlJson({ alg: 'HS256', typ: 'JWT', kid: 'primary' });
  const body = base64UrlJson({
    ...payload,
    typ: 'license',
    iss: env.LICENSE_TOKEN_ISSUER,
    aud: env.LICENSE_TOKEN_AUDIENCE,
    iat: now,
    exp: now + env.LICENSE_TOKEN_TTL_SECONDS,
  });
  const signed = `${header}.${body}`;
  return `${signed}.${sign(signed)}`;
};

export const verifyLicenseToken = (token: string) => {
  const [header, body, signature] = token.split('.');
  if (!header || !body || !signature) throw licenseTokenInvalid();

  const signed = `${header}.${body}`;
  const expected = sign(signed);
  const expectedBuffer = Buffer.from(expected);
  const signatureBuffer = Buffer.from(signature);
  if (
    expectedBuffer.length !== signatureBuffer.length ||
    !timingSafeEqual(expectedBuffer, signatureBuffer)
  ) {
    throw licenseTokenInvalid();
  }

  try {
    const decodedHeader = JSON.parse(Buffer.from(header, 'base64url').toString('utf8')) as any;
    if (decodedHeader.alg !== 'HS256' || decodedHeader.typ !== 'JWT') throw licenseTokenInvalid();
    const payload = JSON.parse(
      Buffer.from(body, 'base64url').toString('utf8'),
    ) as LicenseTokenPayload;
    if (
      payload.typ !== 'license' ||
      payload.iss !== env.LICENSE_TOKEN_ISSUER ||
      payload.aud !== env.LICENSE_TOKEN_AUDIENCE ||
      payload.tokenVersion !== 1
    ) {
      throw licenseTokenInvalid();
    }
    if (payload.exp <= Math.floor(Date.now() / 1000)) throw licenseTokenExpired();
    return payload;
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw licenseTokenInvalid();
  }
};

export const assertTokenDevice = (payload: LicenseTokenPayload, deviceIdHash: string) => {
  if (payload.deviceIdHash !== deviceIdHash) throw deviceMismatch();
};
