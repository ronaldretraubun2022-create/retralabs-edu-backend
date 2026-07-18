import { z } from 'zod';
import { listQuerySchema } from '../../common/schemas/common.schemas.js';
import { LICENSE_ACTIVATION_STATUSES, LICENSE_STATUSES } from './constants.js';

const licenseKeySchema = z.string().trim().min(1).max(64);
const deviceIdSchema = z.string().trim().min(8).max(512);
const appVersionSchema = z.string().trim().min(1).max(64).optional();
const platformSchema = z.string().trim().min(1).max(64).optional();

export const schoolProfileSchema = z
  .object({
    schoolId: z.string().uuid().optional(),
    schoolName: z.string().trim().min(1).max(255).optional(),
    ownerName: z.string().trim().min(1).max(255).optional(),
  })
  .passthrough()
  .optional();

export const activateLicenseSchema = z.object({
  licenseKey: licenseKeySchema,
  deviceId: deviceIdSchema,
  deviceName: z.string().trim().max(255).optional(),
  appVersion: appVersionSchema,
  platform: platformSchema,
  schoolProfile: schoolProfileSchema,
});

export const validateLicenseSchema = z
  .object({
    licenseKey: licenseKeySchema.optional(),
    signedLicenseToken: z.string().trim().min(16).max(4096).optional(),
    deviceId: deviceIdSchema,
    appVersion: appVersionSchema,
  })
  .refine((body) => body.licenseKey || body.signedLicenseToken, {
    message: 'licenseKey atau signedLicenseToken wajib diisi.',
    path: ['licenseKey'],
  });

export const refreshLicenseSchema = z.object({
  signedLicenseToken: z.string().trim().min(16).max(4096),
  deviceId: deviceIdSchema,
  appVersion: appVersionSchema,
});

export const deactivateLicenseSchema = z.object({
  signedLicenseToken: z.string().trim().min(16).max(4096),
  deviceId: deviceIdSchema,
});

export const createAdminLicenseSchema = z.object({
  packageName: z.string().trim().min(1).max(128),
  schoolId: z.string().uuid().optional(),
  schoolName: z.string().trim().min(1).max(255),
  ownerName: z.string().trim().min(1).max(255),
  status: z.enum(LICENSE_STATUSES).default('pending'),
  activationLimit: z.coerce.number().int().positive().optional(),
  maximumUsers: z.coerce.number().int().positive().optional(),
  expiresAt: z.coerce.date().optional(),
  offlineGraceDays: z.coerce.number().int().nonnegative().optional(),
  metadata: z.record(z.unknown()).default({}),
});

export const updateAdminLicenseSchema = createAdminLicenseSchema
  .partial()
  .omit({ metadata: true })
  .extend({
    status: z.enum(LICENSE_STATUSES).optional(),
    metadata: z.record(z.unknown()).optional(),
  });

export const adminLicenseQuerySchema = listQuerySchema.extend({
  status: z.enum(LICENSE_STATUSES).optional(),
  packageName: z.string().trim().optional(),
  schoolId: z.string().uuid().optional(),
  expiresBefore: z.coerce.date().optional(),
  expiresAfter: z.coerce.date().optional(),
});

export const licenseActivationQuerySchema = listQuerySchema.extend({
  status: z.enum(LICENSE_ACTIVATION_STATUSES).optional(),
});

export const licenseAuditQuerySchema = listQuerySchema.extend({
  action: z.string().trim().optional(),
});

export const adminLicenseActionSchema = z.object({
  reason: z.string().trim().max(500).optional(),
});
