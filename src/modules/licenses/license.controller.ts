import type { FastifyReply, FastifyRequest } from 'fastify';
import { AppError } from '../../common/errors/app-error.js';
import { success } from '../../common/utils/response.js';
import { uuidParamSchema } from '../../common/schemas/common.schemas.js';
import { getActiveSchoolId } from '../auth/auth.guard.js';
import { createLicenseAuditLog } from './audit.service.js';
import {
  activateLicenseSchema,
  adminLicenseActionSchema,
  adminLicenseQuerySchema,
  createAdminLicenseSchema,
  deactivateLicenseSchema,
  licenseActivationQuerySchema,
  licenseAuditQuerySchema,
  refreshLicenseSchema,
  updateAdminLicenseSchema,
  validateLicenseSchema,
} from './schemas.js';
import {
  activateLicense,
  createAdminLicense,
  deactivateLicense,
  getCurrentLicense,
  getLicenseStatus,
  getLicenseStatusForSchool,
  listAdminActivations,
  listAdminAuditLogs,
  listAdminLicenses,
  refreshLicense,
  setAdminLicenseStatus,
  updateAdminLicense,
  validateLicense,
  getAdminLicense,
  getCurrentLicenseForSchool,
} from './license.service.js';

export const publicLicenseController = {
  async activate(request: FastifyRequest, reply: FastifyReply) {
    try {
      const data = await activateLicense(activateLicenseSchema.parse(request.body), request);
      return reply.status(200).send(success(data));
    } catch (error) {
      try {
        await createLicenseAuditLog({
          action: 'ACTIVATION_REJECTED',
          result: error instanceof AppError ? error.code : 'error',
          actorType: 'client',
          request,
          details: { errorCode: error instanceof AppError ? error.code : 'UNKNOWN' },
        });
      } catch {
        request.log.warn('Gagal menulis audit ACTIVATION_REJECTED.');
      }
      throw error;
    }
  },

  async validate(request: FastifyRequest) {
    return success(await validateLicense(validateLicenseSchema.parse(request.body), request));
  },

  async refresh(request: FastifyRequest) {
    return success(await refreshLicense(refreshLicenseSchema.parse(request.body), request));
  },

  async deactivate(request: FastifyRequest) {
    return success(await deactivateLicense(deactivateLicenseSchema.parse(request.body), request));
  },

  async current(request: FastifyRequest) {
    if (request.license) return success(await getCurrentLicense(request.license));
    return success(await getCurrentLicenseForSchool(getActiveSchoolId(request)));
  },

  async status(request: FastifyRequest) {
    if (request.license) return success(await getLicenseStatus(request.license));
    return success(await getLicenseStatusForSchool(getActiveSchoolId(request)));
  },
};

export const adminLicenseController = {
  async create(request: FastifyRequest, reply: FastifyReply) {
    const data = await createAdminLicense(createAdminLicenseSchema.parse(request.body), request);
    return reply.status(201).send(success(data));
  },

  async list(request: FastifyRequest) {
    return listAdminLicenses(adminLicenseQuerySchema.parse(request.query));
  },

  async get(request: FastifyRequest) {
    const { id } = uuidParamSchema.parse(request.params);
    return success(await getAdminLicense(id));
  },

  async update(request: FastifyRequest) {
    const { id } = uuidParamSchema.parse(request.params);
    return success(
      await updateAdminLicense(id, updateAdminLicenseSchema.parse(request.body), request),
    );
  },

  async suspend(request: FastifyRequest) {
    const { id } = uuidParamSchema.parse(request.params);
    const body = adminLicenseActionSchema.parse(request.body ?? {});
    return success(await setAdminLicenseStatus(id, 'suspended', request, body.reason));
  },

  async reactivate(request: FastifyRequest) {
    const { id } = uuidParamSchema.parse(request.params);
    const body = adminLicenseActionSchema.parse(request.body ?? {});
    return success(await setAdminLicenseStatus(id, 'active', request, body.reason));
  },

  async revoke(request: FastifyRequest) {
    const { id } = uuidParamSchema.parse(request.params);
    const body = adminLicenseActionSchema.parse(request.body ?? {});
    return success(await setAdminLicenseStatus(id, 'revoked', request, body.reason));
  },

  async activations(request: FastifyRequest) {
    const { id } = uuidParamSchema.parse(request.params);
    return listAdminActivations(id, licenseActivationQuerySchema.parse(request.query));
  },

  async auditLogs(request: FastifyRequest) {
    const { id } = uuidParamSchema.parse(request.params);
    return listAdminAuditLogs(id, licenseAuditQuerySchema.parse(request.query));
  },
};
