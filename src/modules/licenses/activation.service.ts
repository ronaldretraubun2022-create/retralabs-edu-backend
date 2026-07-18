import { Prisma } from '@prisma/client';
import { env } from '../../config/env.js';
import { activationLimitReached } from './errors.js';
import type { PrismaDelegate } from './license.repository.js';

export const nextValidationAt = (from = new Date()) =>
  new Date(from.getTime() + env.LICENSE_VALIDATION_INTERVAL_HOURS * 60 * 60 * 1000);

export const offlineGraceUntil = (from = new Date(), days = env.LICENSE_OFFLINE_GRACE_DAYS) =>
  new Date(from.getTime() + days * 24 * 60 * 60 * 1000);

export const refreshActivationCount = async (licenseId: string, delegate: PrismaDelegate) => {
  const activeDeviceCount = await delegate.licenseActivation.count({
    where: { licenseId, status: 'active' },
  } as any);
  return delegate.license.update({
    where: { id: licenseId },
    data: { activeDeviceCount },
  } as any);
};

export const createOrReactivateActivation = async (
  input: {
    license: any;
    deviceIdHash: string;
    deviceName?: string;
    appVersion?: string;
    platform?: string;
    ipAddressHash?: string | null;
    userAgentSummary?: string | null;
  },
  delegate: PrismaDelegate,
) => {
  const now = new Date();
  const existing = await delegate.licenseActivation.findFirst({
    where: { licenseId: input.license.id, deviceIdHash: input.deviceIdHash },
  } as any);

  if (existing?.status === 'active') {
    return delegate.licenseActivation.update({
      where: { id: existing.id },
      data: {
        lastSeenAt: now,
        deviceName: input.deviceName ?? existing.deviceName,
        appVersion: input.appVersion ?? existing.appVersion,
        platform: input.platform ?? existing.platform,
        ipAddressHash: input.ipAddressHash,
        userAgentSummary: input.userAgentSummary,
      },
    } as any);
  }

  const activeCount = await delegate.licenseActivation.count({
    where: { licenseId: input.license.id, status: 'active' },
  } as any);
  if (activeCount >= input.license.activationLimit) throw activationLimitReached();

  if (existing) {
    return delegate.licenseActivation.update({
      where: { id: existing.id },
      data: {
        status: 'active',
        deactivatedAt: null,
        activatedAt: now,
        lastSeenAt: now,
        deviceName: input.deviceName ?? existing.deviceName,
        appVersion: input.appVersion ?? existing.appVersion,
        platform: input.platform ?? existing.platform,
        ipAddressHash: input.ipAddressHash,
        userAgentSummary: input.userAgentSummary,
      },
    } as any);
  }

  return delegate.licenseActivation.create({
    data: {
      licenseId: input.license.id,
      deviceIdHash: input.deviceIdHash,
      deviceName: input.deviceName,
      appVersion: input.appVersion,
      platform: input.platform,
      ipAddressHash: input.ipAddressHash,
      userAgentSummary: input.userAgentSummary,
    },
  } as any);
};

export const isSerializationConflict = (error: unknown) =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2034';
