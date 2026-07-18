import { createHmac, createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import type { SchoolRole, SystemRole } from '@prisma/client';
import { env } from '../../config/env.js';
import { AppError } from '../../common/errors/app-error.js';

type TokenKind = 'access' | 'refresh';

export type AccessTokenPayload = {
  sub: string;
  email: string;
  systemRole: SystemRole;
  activeSchoolId: string | null;
  schoolRole: SchoolRole | null;
  passwordVersion: number | null;
  typ: 'access';
  iat: number;
  exp: number;
};

export type RefreshTokenPayload = {
  sub: string;
  sid: string;
  activeSchoolId: string | null;
  typ: 'refresh';
  iat: number;
  exp: number;
};

const base64UrlJson = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');

const sign = (value: string, secret: string) =>
  createHmac('sha256', secret).update(value).digest('base64url');

const secretFor = (kind: TokenKind) =>
  kind === 'access' ? env.ACCESS_TOKEN_SECRET : env.REFRESH_TOKEN_SECRET;

const createToken = (payload: Record<string, unknown>, kind: TokenKind) => {
  const header = base64UrlJson({ alg: 'HS256', typ: 'JWT' });
  const body = base64UrlJson(payload);
  const signed = `${header}.${body}`;
  return `${signed}.${sign(signed, secretFor(kind))}`;
};

const verifyToken = <T extends { typ: TokenKind; exp: number }>(token: string, kind: TokenKind) => {
  const [header, body, signature] = token.split('.');
  const invalidCode = kind === 'access' ? 'AUTHENTICATION_REQUIRED' : 'REFRESH_TOKEN_INVALID';
  if (!header || !body || !signature)
    throw new AppError(invalidCode, 'Token tidak valid.', 401);

  const signed = `${header}.${body}`;
  const expected = sign(signed, secretFor(kind));
  const expectedBuffer = Buffer.from(expected);
  const signatureBuffer = Buffer.from(signature);

  if (
    expectedBuffer.length !== signatureBuffer.length ||
    !timingSafeEqual(expectedBuffer, signatureBuffer)
  ) {
    throw new AppError(invalidCode, 'Token tidak valid.', 401);
  }

  try {
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as T;
    if (payload.typ !== kind) throw new AppError(invalidCode, 'Tipe token tidak valid.', 401);
    if (payload.exp <= Math.floor(Date.now() / 1000)) {
      throw new AppError(
        kind === 'access' ? 'ACCESS_TOKEN_EXPIRED' : 'REFRESH_TOKEN_INVALID',
        'Token sudah kedaluwarsa.',
        401,
      );
    }
    return payload;
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError(invalidCode, 'Token tidak valid.', 401);
  }
};

export const createAccessToken = (payload: Omit<AccessTokenPayload, 'typ' | 'iat' | 'exp'>) => {
  const now = Math.floor(Date.now() / 1000);
  return createToken(
    {
      ...payload,
      typ: 'access',
      iat: now,
      exp: now + env.ACCESS_TOKEN_TTL_SECONDS,
    },
    'access',
  );
};

export const createRefreshToken = (payload: Omit<RefreshTokenPayload, 'typ' | 'iat' | 'exp'>) => {
  const now = Math.floor(Date.now() / 1000);
  return createToken(
    {
      ...payload,
      typ: 'refresh',
      iat: now,
      exp: now + env.REFRESH_TOKEN_TTL_SECONDS,
    },
    'refresh',
  );
};

export const verifyAccessToken = (token: string) =>
  verifyToken<AccessTokenPayload>(token, 'access');

export const verifyRefreshToken = (token: string) =>
  verifyToken<RefreshTokenPayload>(token, 'refresh');

export const createSessionId = () => randomUUID();

export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

export const refreshExpiresAt = () => new Date(Date.now() + env.REFRESH_TOKEN_TTL_SECONDS * 1000);
