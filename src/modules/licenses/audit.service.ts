import type { FastifyRequest } from 'fastify';
import { prisma } from '../../database/prisma.js';
import type { PrismaDelegate } from './license.repository.js';
import { hashSensitiveValue } from './license-key.js';

const sensitiveKeyPattern =
  /licenseKey|deviceId|token|secret|authorization|cookie|credential|hash|password/i;

const sanitize = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(sanitize);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .filter(([key]) => !sensitiveKeyPattern.test(key))
        .map(([key, nested]) => [key, sanitize(nested)]),
    );
  }
  return value;
};

export const requestIpHash = (request: FastifyRequest) =>
  request.ip ? hashSensitiveValue('ip', request.ip) : null;

export const userAgentSummary = (request: FastifyRequest) =>
  request.headers['user-agent']?.toString().slice(0, 255) ?? null;

export const createLicenseAuditLog = (
  input: {
    licenseId?: string | null;
    activationId?: string | null;
    action: string;
    result: string;
    actorType: 'admin' | 'client' | 'system';
    actorId?: string | null;
    request?: FastifyRequest | null;
    details?: Record<string, unknown>;
  },
  delegate: PrismaDelegate = prisma,
) =>
  delegate.licenseAuditLog.create({
    data: {
      licenseId: input.licenseId ?? null,
      activationId: input.activationId ?? null,
      action: input.action,
      result: input.result,
      actorType: input.actorType,
      actorId: input.actorId ?? null,
      requestId: input.request?.id ?? null,
      ipAddressHash: input.request ? requestIpHash(input.request) : null,
      details: sanitize(input.details ?? {}) as any,
    },
  } as any);
