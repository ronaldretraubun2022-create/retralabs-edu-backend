import type { FastifyRequest } from 'fastify';
import { authenticate } from '../auth/auth.guard.js';
import { verifyLicenseToken } from './license-token.service.js';

export const licenseTokenFromRequest = (request: FastifyRequest) => {
  const explicit = request.headers['x-license-token'];
  if (Array.isArray(explicit)) return explicit[0];
  if (explicit) return explicit.toString();
  const authorization = request.headers.authorization;
  if (!authorization?.startsWith('Bearer ')) return null;
  return authorization.slice('Bearer '.length).trim();
};

export const requireLicenseTokenOrAuth = async (request: FastifyRequest, reply: any) => {
  const explicit = request.headers['x-license-token'];
  const explicitToken = Array.isArray(explicit) ? explicit[0] : explicit?.toString();
  if (explicitToken) {
    request.license = verifyLicenseToken(explicitToken);
    return;
  }
  const token = licenseTokenFromRequest(request);
  if (token) {
    try {
      request.license = verifyLicenseToken(token);
      return;
    } catch {
      await authenticate(request, reply);
      return;
    }
  }
  await authenticate(request, reply);
};

declare module 'fastify' {
  interface FastifyRequest {
    license?: ReturnType<typeof verifyLicenseToken>;
  }
}
