import type { FastifyRequest } from 'fastify';
import { env } from '../../config/env.js';
import { AppError, notFound } from '../../common/errors/app-error.js';
import { paginated } from '../../common/utils/response.js';
import { prisma } from '../../database/prisma.js';
import {
  createOrReactivateActivation,
  isSerializationConflict,
  nextValidationAt,
  offlineGraceUntil,
  refreshActivationCount,
} from './activation.service.js';
import { createLicenseAuditLog, requestIpHash, userAgentSummary } from './audit.service.js';
import { activationNotFound, alreadyDeactivated, licenseInvalid } from './errors.js';
import {
  generateLicenseKey,
  hashLicenseKey,
  hashSensitiveValue,
  isValidLicenseKeyFormat,
  licenseKeyPrefixFor,
  maskLicenseKey,
} from './license-key.js';
import { licenseRepository } from './license.repository.js';
import {
  assertTokenDevice,
  createLicenseToken,
  type LicenseTokenPayload,
  verifyLicenseToken,
} from './license-token.service.js';
import {
  assertLicenseUsable,
  effectiveLicenseStatus,
  licenseRestrictions,
} from './license.validator.js';

const publicLicense = (license: any) => ({
  id: license.id,
  licenseKeyPrefix: license.licenseKeyPrefix,
  packageName: license.packageName,
  schoolId: license.schoolId,
  schoolName: license.schoolName,
  ownerName: license.ownerName,
  status: effectiveLicenseStatus(license),
  activationLimit: license.activationLimit,
  activeDeviceCount: license.activeDeviceCount,
  maximumUsers: license.maximumUsers,
  issuedAt: license.issuedAt,
  activatedAt: license.activatedAt,
  expiresAt: license.expiresAt,
  suspendedAt: license.suspendedAt,
  revokedAt: license.revokedAt,
  lastValidatedAt: license.lastValidatedAt,
  offlineGraceDays: license.offlineGraceDays,
  metadata: license.metadata,
  createdAt: license.createdAt,
  updatedAt: license.updatedAt,
});

const publicActivation = (activation: any) => ({
  id: activation.id,
  licenseId: activation.licenseId,
  deviceName: activation.deviceName,
  appVersion: activation.appVersion,
  platform: activation.platform,
  activatedAt: activation.activatedAt,
  lastSeenAt: activation.lastSeenAt,
  deactivatedAt: activation.deactivatedAt,
  status: activation.status,
  createdAt: activation.createdAt,
  updatedAt: activation.updatedAt,
});

const tokenPayload = (
  license: any,
  activation: any,
  deviceIdHash: string,
  validationDueAt: Date,
  graceUntil: Date,
) => ({
  licenseId: license.id,
  activationId: activation.id,
  deviceIdHash,
  packageName: license.packageName,
  schoolId: license.schoolId,
  status: effectiveLicenseStatus(license),
  issuedAt: new Date().toISOString(),
  expiresAt: license.expiresAt ? new Date(license.expiresAt).toISOString() : null,
  validationDueAt: validationDueAt.toISOString(),
  offlineGraceUntil: graceUntil.toISOString(),
  tokenVersion: 1,
});

const licenseTokenResponse = (license: any, activation: any, deviceIdHash: string) => {
  const serverTime = new Date();
  const validationDueAt = nextValidationAt(serverTime);
  const graceUntil = offlineGraceUntil(serverTime, license.offlineGraceDays);
  const signedLicenseToken = createLicenseToken(
    tokenPayload(license, activation, deviceIdHash, validationDueAt, graceUntil),
  );
  return {
    signedLicenseToken,
    serverTime: serverTime.toISOString(),
    nextValidationAt: validationDueAt.toISOString(),
    offlineGraceUntil: graceUntil.toISOString(),
  };
};

const findLicenseByKey = async (licenseKey: string) => {
  if (!isValidLicenseKeyFormat(licenseKey)) throw licenseInvalid();
  const license = await licenseRepository.findByKeyHash(hashLicenseKey(licenseKey));
  if (!license) throw licenseInvalid();
  return license;
};

const syncExpiredStatus = async (
  license: any,
  request: FastifyRequest | null,
  delegate = prisma,
) => {
  if (effectiveLicenseStatus(license) !== 'expired' || license.status === 'expired') return license;
  const updated = await delegate.license.update({
    where: { id: license.id },
    data: { status: 'expired' },
  } as any);
  await createLicenseAuditLog(
    {
      licenseId: license.id,
      action: 'LICENSE_EXPIRED',
      result: 'success',
      actorType: 'system',
      request,
      details: { packageName: license.packageName },
    },
    delegate as any,
  );
  return updated;
};

const withSerializableRetry = async <T>(callback: () => Promise<T>) => {
  let lastError: unknown;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      return await callback();
    } catch (error) {
      lastError = error;
      if (!isSerializationConflict(error)) break;
    }
  }
  throw lastError;
};

export const createAdminLicense = async (body: any, request: FastifyRequest) => {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const licenseKey = generateLicenseKey();
    try {
      const license = await prisma.license.create({
        data: {
          licenseKeyHash: hashLicenseKey(licenseKey),
          licenseKeyPrefix: licenseKeyPrefixFor(licenseKey),
          packageName: body.packageName,
          schoolId: body.schoolId ?? null,
          schoolName: body.schoolName,
          ownerName: body.ownerName,
          status: body.status,
          activationLimit: body.activationLimit ?? env.LICENSE_DEFAULT_ACTIVATION_LIMIT,
          maximumUsers: body.maximumUsers ?? null,
          expiresAt: body.expiresAt ?? null,
          offlineGraceDays: body.offlineGraceDays ?? env.LICENSE_OFFLINE_GRACE_DAYS,
          metadata: body.metadata ?? {},
        },
      } as any);
      await createLicenseAuditLog({
        licenseId: license.id,
        action: 'LICENSE_CREATED',
        result: 'success',
        actorType: 'admin',
        actorId: request.auth?.userId ?? null,
        request,
        details: { packageName: license.packageName, licenseKeyMasked: maskLicenseKey(licenseKey) },
      });
      return {
        license: publicLicense(license),
        licenseKey,
        licenseKeyMasked: maskLicenseKey(licenseKey),
      };
    } catch (error: any) {
      if (error?.code !== 'P2002') throw error;
    }
  }
  throw new AppError('LICENSE_KEY_GENERATION_FAILED', 'Gagal membuat license key unik.', 500);
};

export const activateLicense = async (body: any, request: FastifyRequest) => {
  const deviceIdHash = hashSensitiveValue('device', body.deviceId);
  const license = await findLicenseByKey(body.licenseKey);

  const result = await withSerializableRetry(() =>
    licenseRepository.transaction(async (tx) => {
      if (typeof (tx as any).$queryRaw === 'function') {
        await (tx as any)
          .$queryRaw`SELECT "id" FROM "licenses" WHERE "id" = ${license.id}::uuid FOR UPDATE`;
      }
      const freshLicense = await tx.license.findFirst({ where: { id: license.id } } as any);
      if (!freshLicense) throw licenseInvalid();
      const syncedLicense = await syncExpiredStatus(freshLicense, request, tx as any);
      const status = assertLicenseUsable(syncedLicense);
      const activation = await createOrReactivateActivation(
        {
          license: syncedLicense,
          deviceIdHash,
          deviceName: body.deviceName,
          appVersion: body.appVersion,
          platform: body.platform,
          ipAddressHash: requestIpHash(request),
          userAgentSummary: userAgentSummary(request),
        },
        tx as any,
      );
      const now = new Date();
      const updatedLicense = await tx.license.update({
        where: { id: syncedLicense.id },
        data: {
          status: status === 'pending' ? 'active' : status,
          activatedAt: syncedLicense.activatedAt ?? now,
          lastValidatedAt: now,
          ...(body.schoolProfile?.schoolId && !syncedLicense.schoolId
            ? { schoolId: body.schoolProfile.schoolId }
            : {}),
          ...(body.schoolProfile?.schoolName ? { schoolName: body.schoolProfile.schoolName } : {}),
          ...(body.schoolProfile?.ownerName ? { ownerName: body.schoolProfile.ownerName } : {}),
        },
      } as any);
      const countedLicense = await refreshActivationCount(updatedLicense.id, tx as any);
      await createLicenseAuditLog(
        {
          licenseId: countedLicense.id,
          activationId: activation.id,
          action: 'LICENSE_ACTIVATED',
          result: 'success',
          actorType: 'client',
          request,
          details: { packageName: countedLicense.packageName, status: countedLicense.status },
        },
        tx as any,
      );
      return { license: countedLicense, activation };
    }),
  );

  return {
    license: publicLicense(result.license),
    activation: publicActivation(result.activation),
    ...licenseTokenResponse(result.license, result.activation, deviceIdHash),
  };
};

const validateByTokenPayload = async (
  payload: LicenseTokenPayload,
  deviceIdHash: string,
  appVersion: string | undefined,
  request: FastifyRequest,
  action: 'LICENSE_VALIDATED' | 'LICENSE_REFRESHED',
) => {
  assertTokenDevice(payload, deviceIdHash);
  const license = await licenseRepository.findById(payload.licenseId);
  if (!license) throw licenseInvalid();
  const activation = await licenseRepository.findActivationById(payload.activationId);
  if (!activation || activation.licenseId !== license.id) throw activationNotFound();
  if (activation.deviceIdHash !== deviceIdHash) throw licenseInvalid();
  if (activation.status !== 'active') throw activationNotFound();
  const syncedLicense = await syncExpiredStatus(license, request);
  const status = assertLicenseUsable(syncedLicense);
  const now = new Date();
  const [updatedLicense, updatedActivation] = await prisma.$transaction(async (tx) => {
    const savedLicense = await tx.license.update({
      where: { id: syncedLicense.id },
      data: { lastValidatedAt: now },
    } as any);
    const savedActivation = await tx.licenseActivation.update({
      where: { id: activation.id },
      data: {
        lastSeenAt: now,
        appVersion: appVersion ?? activation.appVersion,
        ipAddressHash: requestIpHash(request),
        userAgentSummary: userAgentSummary(request),
      },
    } as any);
    await createLicenseAuditLog(
      {
        licenseId: savedLicense.id,
        activationId: savedActivation.id,
        action,
        result: 'success',
        actorType: 'client',
        request,
        details: { packageName: savedLicense.packageName, status },
      },
      tx as any,
    );
    return [savedLicense, savedActivation];
  });
  return { license: updatedLicense, activation: updatedActivation };
};

export const validateLicense = async (body: any, request: FastifyRequest) => {
  const deviceIdHash = hashSensitiveValue('device', body.deviceId);
  let license: any;
  let activation: any;

  if (body.signedLicenseToken) {
    ({ license, activation } = await validateByTokenPayload(
      verifyLicenseToken(body.signedLicenseToken),
      deviceIdHash,
      body.appVersion,
      request,
      'LICENSE_VALIDATED',
    ));
  } else {
    license = await findLicenseByKey(body.licenseKey);
    const syncedLicense = await syncExpiredStatus(license, request);
    assertLicenseUsable(syncedLicense);
    activation = await licenseRepository.findActivation(syncedLicense.id, deviceIdHash);
    if (!activation || activation.status !== 'active') throw activationNotFound();
    ({ license, activation } = await validateByTokenPayload(
      tokenPayload(
        syncedLicense,
        activation,
        deviceIdHash,
        nextValidationAt(),
        offlineGraceUntil(new Date(), syncedLicense.offlineGraceDays),
      ) as LicenseTokenPayload,
      deviceIdHash,
      body.appVersion,
      request,
      'LICENSE_VALIDATED',
    ));
  }

  const tokenData = licenseTokenResponse(license, activation, deviceIdHash);
  return {
    valid: true,
    status: effectiveLicenseStatus(license),
    packageName: license.packageName,
    school: { id: license.schoolId, name: license.schoolName, ownerName: license.ownerName },
    expiresAt: license.expiresAt,
    nextValidationAt: tokenData.nextValidationAt,
    offlineGraceUntil: tokenData.offlineGraceUntil,
    restrictions: licenseRestrictions(license),
    serverTime: tokenData.serverTime,
  };
};

export const refreshLicense = async (body: any, request: FastifyRequest) => {
  const deviceIdHash = hashSensitiveValue('device', body.deviceId);
  const { license, activation } = await validateByTokenPayload(
    verifyLicenseToken(body.signedLicenseToken),
    deviceIdHash,
    body.appVersion,
    request,
    'LICENSE_REFRESHED',
  );
  const tokenData = licenseTokenResponse(license, activation, deviceIdHash);
  return {
    signedLicenseToken: tokenData.signedLicenseToken,
    status: effectiveLicenseStatus(license),
    nextValidationAt: tokenData.nextValidationAt,
    offlineGraceUntil: tokenData.offlineGraceUntil,
    serverTime: tokenData.serverTime,
  };
};

export const deactivateLicense = async (body: any, request: FastifyRequest) => {
  const deviceIdHash = hashSensitiveValue('device', body.deviceId);
  const payload = verifyLicenseToken(body.signedLicenseToken);
  assertTokenDevice(payload, deviceIdHash);
  const activation = await licenseRepository.findActivationById(payload.activationId);
  if (!activation || activation.deviceIdHash !== deviceIdHash) throw activationNotFound();
  if (activation.status === 'deactivated') throw alreadyDeactivated();

  const result = await prisma.$transaction(async (tx) => {
    const updatedActivation = await tx.licenseActivation.update({
      where: { id: activation.id },
      data: { status: 'deactivated', deactivatedAt: new Date() },
    } as any);
    const license = await refreshActivationCount(activation.licenseId, tx as any);
    await createLicenseAuditLog(
      {
        licenseId: license.id,
        activationId: activation.id,
        action: 'LICENSE_DEACTIVATED',
        result: 'success',
        actorType: 'client',
        request,
        details: { packageName: license.packageName },
      },
      tx as any,
    );
    return { license, activation: updatedActivation };
  });
  return {
    license: publicLicense(result.license),
    activation: publicActivation(result.activation),
  };
};

export const getCurrentLicense = async (payload: LicenseTokenPayload, deviceId?: string) => {
  if (deviceId) assertTokenDevice(payload, hashSensitiveValue('device', deviceId));
  const license = await licenseRepository.findById(payload.licenseId);
  if (!license) throw licenseInvalid();
  const activation = await licenseRepository.findActivationById(payload.activationId);
  if (!activation) throw activationNotFound();
  return { license: publicLicense(license), activation: publicActivation(activation) };
};

export const getLicenseStatus = async (payload: LicenseTokenPayload) => {
  const license = await licenseRepository.findById(payload.licenseId);
  if (!license) throw licenseInvalid();
  return {
    valid: ['pending', 'trial', 'active'].includes(effectiveLicenseStatus(license)),
    status: effectiveLicenseStatus(license),
    packageName: license.packageName,
    expiresAt: license.expiresAt,
    serverTime: new Date().toISOString(),
  };
};

export const listAdminLicenses = async (query: any) => {
  const where = {
    ...(query.status ? { status: query.status } : {}),
    ...(query.packageName ? { packageName: query.packageName } : {}),
    ...(query.schoolId ? { schoolId: query.schoolId } : {}),
    ...(query.search
      ? {
          OR: [
            { licenseKeyPrefix: { contains: query.search, mode: 'insensitive' as const } },
            { schoolName: { contains: query.search, mode: 'insensitive' as const } },
            { ownerName: { contains: query.search, mode: 'insensitive' as const } },
            { packageName: { contains: query.search, mode: 'insensitive' as const } },
          ],
        }
      : {}),
    ...(query.expiresBefore || query.expiresAfter
      ? {
          expiresAt: {
            ...(query.expiresBefore ? { lte: query.expiresBefore } : {}),
            ...(query.expiresAfter ? { gte: query.expiresAfter } : {}),
          },
        }
      : {}),
  };
  const [data, total] = await Promise.all([
    prisma.license.findMany({
      where,
      skip: (query.page - 1) * query.limit,
      take: query.limit,
      orderBy: { createdAt: 'desc' },
    } as any),
    prisma.license.count({ where } as any),
  ]);
  return paginated(data.map(publicLicense), query.page, query.limit, total);
};

export const getAdminLicense = async (id: string) => {
  const license = await prisma.license.findFirst({ where: { id } } as any);
  if (!license) throw notFound('Lisensi tidak ditemukan.');
  return publicLicense(license);
};

export const updateAdminLicense = async (id: string, body: any, request: FastifyRequest) => {
  const existing = await prisma.license.findFirst({ where: { id } } as any);
  if (!existing) throw notFound('Lisensi tidak ditemukan.');
  const updated = await prisma.license.update({
    where: { id },
    data: {
      ...body,
      schoolId: body.schoolId === undefined ? existing.schoolId : body.schoolId,
      maximumUsers: body.maximumUsers === undefined ? existing.maximumUsers : body.maximumUsers,
      expiresAt: body.expiresAt === undefined ? existing.expiresAt : body.expiresAt,
      metadata: body.metadata === undefined ? existing.metadata : body.metadata,
    },
  } as any);
  await createLicenseAuditLog({
    licenseId: id,
    action: 'LICENSE_UPDATED',
    result: 'updated',
    actorType: 'admin',
    actorId: request.auth?.userId ?? null,
    request,
    details: { fields: Object.keys(body) },
  });
  return publicLicense(updated);
};

export const getCurrentLicenseForSchool = async (schoolId: string) => {
  const license = await prisma.license.findFirst({
    where: { schoolId, status: { in: ['pending', 'trial', 'active'] } },
    orderBy: { createdAt: 'desc' },
  } as any);
  if (!license) throw notFound('Lisensi aktif sekolah tidak ditemukan.');
  return { license: publicLicense(license) };
};

export const getLicenseStatusForSchool = async (schoolId: string) => {
  const license = await prisma.license.findFirst({
    where: { schoolId, status: { in: ['pending', 'trial', 'active', 'expired', 'suspended'] } },
    orderBy: { createdAt: 'desc' },
  } as any);
  if (!license) {
    return { valid: false, status: 'missing', serverTime: new Date().toISOString() };
  }
  return {
    valid: ['pending', 'trial', 'active'].includes(effectiveLicenseStatus(license)),
    status: effectiveLicenseStatus(license),
    packageName: license.packageName,
    expiresAt: license.expiresAt,
    serverTime: new Date().toISOString(),
  };
};

export const setAdminLicenseStatus = async (
  id: string,
  status: 'suspended' | 'active' | 'revoked',
  request: FastifyRequest,
  reason?: string,
) => {
  const existing = await prisma.license.findFirst({ where: { id } } as any);
  if (!existing) throw notFound('Lisensi tidak ditemukan.');
  const now = new Date();
  const data =
    status === 'suspended'
      ? { status, suspendedAt: now }
      : status === 'revoked'
        ? { status, revokedAt: now }
        : { status, suspendedAt: null, revokedAt: null };
  const updated = await prisma.license.update({ where: { id }, data } as any);
  const action =
    status === 'suspended'
      ? 'LICENSE_SUSPENDED'
      : status === 'revoked'
        ? 'LICENSE_REVOKED'
        : 'LICENSE_ACTIVATED';
  await createLicenseAuditLog({
    licenseId: id,
    action,
    result: 'success',
    actorType: 'admin',
    actorId: request.auth?.userId ?? null,
    request,
    details: { reason },
  });
  return publicLicense(updated);
};

export const listAdminActivations = async (id: string, query: any) => {
  await getAdminLicense(id);
  const where = { licenseId: id, ...(query.status ? { status: query.status } : {}) };
  const [data, total] = await Promise.all([
    prisma.licenseActivation.findMany({
      where,
      skip: (query.page - 1) * query.limit,
      take: query.limit,
      orderBy: { lastSeenAt: 'desc' },
    } as any),
    prisma.licenseActivation.count({ where } as any),
  ]);
  return paginated(data.map(publicActivation), query.page, query.limit, total);
};

export const listAdminAuditLogs = async (id: string, query: any) => {
  await getAdminLicense(id);
  const where = { licenseId: id, ...(query.action ? { action: query.action } : {}) };
  const [data, total] = await Promise.all([
    prisma.licenseAuditLog.findMany({
      where,
      skip: (query.page - 1) * query.limit,
      take: query.limit,
      orderBy: { createdAt: 'desc' },
    } as any),
    prisma.licenseAuditLog.count({ where } as any),
  ]);
  return paginated(data, query.page, query.limit, total);
};
