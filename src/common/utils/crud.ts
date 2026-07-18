import type { FastifyInstance } from 'fastify';
import type { ZodTypeAny } from 'zod';
import { RecordStatus } from '@prisma/client';
import { prisma } from '../../database/prisma.js';
import { conflict, notFound } from '../errors/app-error.js';
import {
  listQuerySchema,
  nestedIdParamSchema,
  schoolIdParamSchema,
  uuidParamSchema,
} from '../schemas/common.schemas.js';
import { paginated, success } from './response.js';
import {
  getActiveSchoolId,
  requireSchoolPathRole,
  requireSystemRole,
  requireTenantRole,
} from '../../modules/auth/auth.guard.js';
import { tenantReadRoles, tenantWriteRoles } from '../../modules/auth/roles.js';

const parseBody = async <T extends ZodTypeAny>(schema: T, body: unknown) => schema.parse(body);

const orderBy = (sortBy: string, sortOrder: 'asc' | 'desc', allowed: string[]) => ({
  [allowed.includes(sortBy) ? sortBy : 'createdAt']: sortOrder,
});

const searchWhere = (search: string | undefined, fields: string[]) =>
  search && fields.length
    ? {
        OR: fields.map((field) => ({
          [field]: { contains: search, mode: 'insensitive' },
        })),
      }
    : {};

export const ensureSchool = async (schoolId: string, includeDeleted = false) => {
  const school = await prisma.school.findFirst({
    where: { id: schoolId, ...(includeDeleted ? {} : { deletedAt: null }) },
  });
  if (!school) throw notFound('Sekolah tidak ditemukan.');
  return school;
};

export const assertActiveUniqueness = async (
  delegate: 'academicYear' | 'semester',
  schoolId: string,
  excludeId?: string,
) => {
  await (prisma[delegate] as any).updateMany({
    where: { schoolId, ...(excludeId ? { id: { not: excludeId } } : {}) },
    data: { isActive: false },
  });
};

type CrudOptions = {
  plural: string;
  delegate: keyof typeof prisma;
  createSchema: ZodTypeAny;
  updateSchema: ZodTypeAny;
  searchFields: string[];
  sortableFields?: string[];
  beforeCreate?: (schoolId: string, data: any) => Promise<any>;
  beforeUpdate?: (schoolId: string, id: string, data: any) => Promise<any>;
};

export const registerNestedCrud = async (app: FastifyInstance, options: CrudOptions) => {
  const delegate = prisma[options.delegate] as any;
  const sortable = options.sortableFields || ['createdAt', 'updatedAt', 'name', 'code'];
  const readTenant = requireTenantRole(tenantReadRoles);
  const writeTenant = requireTenantRole(tenantWriteRoles);
  const readLegacyTenant = requireSchoolPathRole(tenantReadRoles);
  const writeLegacyTenant = requireSchoolPathRole(tenantWriteRoles);

  app.post(`/schools/:schoolId/${options.plural}`, writeLegacyTenant, async (request, reply) => {
    const { schoolId } = schoolIdParamSchema.parse(request.params);
    await ensureSchool(schoolId);
    const parsed = await parseBody(options.createSchema, request.body);
    const data = options.beforeCreate ? await options.beforeCreate(schoolId, parsed) : parsed;
    const created = await delegate.create({ data: { ...data, schoolId } });
    return reply.status(201).send(success(created));
  });

  app.get(`/schools/:schoolId/${options.plural}`, readLegacyTenant, async (request) => {
    const { schoolId } = schoolIdParamSchema.parse(request.params);
    await ensureSchool(schoolId, true);
    const query = listQuerySchema.parse(request.query);
    const where = {
      schoolId,
      ...(query.includeDeleted ? {} : { deletedAt: null }),
      ...(query.isActive === undefined ? {} : { isActive: query.isActive }),
      ...(query.educationLevel ? { educationLevel: query.educationLevel } : {}),
      ...(query.phase ? { phase: query.phase } : {}),
      ...searchWhere(query.search, options.searchFields),
    };
    const [data, total] = await Promise.all([
      delegate.findMany({
        where,
        skip: (query.page - 1) * query.limit,
        take: query.limit,
        orderBy: orderBy(query.sortBy, query.sortOrder, sortable),
      }),
      delegate.count({ where }),
    ]);
    return paginated(data, query.page, query.limit, total);
  });

  app.get(`/schools/:schoolId/${options.plural}/:id`, readLegacyTenant, async (request) => {
    const { schoolId, id } = nestedIdParamSchema.parse(request.params);
    const item = await delegate.findFirst({ where: { id, schoolId } });
    if (!item) throw notFound('Data tidak ditemukan.');
    return success(item);
  });

  app.patch(`/schools/:schoolId/${options.plural}/:id`, writeLegacyTenant, async (request) => {
    const { schoolId, id } = nestedIdParamSchema.parse(request.params);
    const existing = await delegate.findFirst({ where: { id, schoolId } });
    if (!existing) throw notFound('Data tidak ditemukan.');
    const parsed = await parseBody(options.updateSchema, request.body);
    const data = options.beforeUpdate ? await options.beforeUpdate(schoolId, id, parsed) : parsed;
    const updated = await delegate.update({ where: { id }, data });
    return success(updated);
  });

  app.delete(`/schools/:schoolId/${options.plural}/:id`, writeLegacyTenant, async (request) => {
    const { schoolId, id } = nestedIdParamSchema.parse(request.params);
    const existing = await delegate.findFirst({ where: { id, schoolId } });
    if (!existing) throw notFound('Data tidak ditemukan.');
    const updated = await delegate.update({ where: { id }, data: { deletedAt: new Date() } });
    return success(updated);
  });

  app.patch(
    `/schools/:schoolId/${options.plural}/:id/restore`,
    writeLegacyTenant,
    async (request) => {
      const { schoolId, id } = nestedIdParamSchema.parse(request.params);
      const existing = await delegate.findFirst({ where: { id, schoolId } });
      if (!existing) throw notFound('Data tidak ditemukan.');
      const updated = await delegate.update({ where: { id }, data: { deletedAt: null } });
      return success(updated);
    },
  );

  app.post(`/tenant/${options.plural}`, writeTenant, async (request, reply) => {
    const schoolId = getActiveSchoolId(request);
    await ensureSchool(schoolId);
    const parsed = await parseBody(options.createSchema, request.body);
    const data = options.beforeCreate ? await options.beforeCreate(schoolId, parsed) : parsed;
    const created = await delegate.create({ data: { ...data, schoolId } });
    return reply.status(201).send(success(created));
  });

  app.get(`/tenant/${options.plural}`, readTenant, async (request) => {
    const schoolId = getActiveSchoolId(request);
    await ensureSchool(schoolId, true);
    const query = listQuerySchema.parse(request.query);
    const where = {
      schoolId,
      ...(query.includeDeleted ? {} : { deletedAt: null }),
      ...(query.isActive === undefined ? {} : { isActive: query.isActive }),
      ...(query.educationLevel ? { educationLevel: query.educationLevel } : {}),
      ...(query.phase ? { phase: query.phase } : {}),
      ...searchWhere(query.search, options.searchFields),
    };
    const [data, total] = await Promise.all([
      delegate.findMany({
        where,
        skip: (query.page - 1) * query.limit,
        take: query.limit,
        orderBy: orderBy(query.sortBy, query.sortOrder, sortable),
      }),
      delegate.count({ where }),
    ]);
    return paginated(data, query.page, query.limit, total);
  });

  app.get(`/tenant/${options.plural}/:id`, readTenant, async (request) => {
    const schoolId = getActiveSchoolId(request);
    const { id } = uuidParamSchema.parse(request.params);
    const item = await delegate.findFirst({ where: { id, schoolId } });
    if (!item) throw notFound('Data tidak ditemukan.');
    return success(item);
  });

  app.patch(`/tenant/${options.plural}/:id`, writeTenant, async (request) => {
    const schoolId = getActiveSchoolId(request);
    const { id } = uuidParamSchema.parse(request.params);
    const existing = await delegate.findFirst({ where: { id, schoolId } });
    if (!existing) throw notFound('Data tidak ditemukan.');
    const parsed = await parseBody(options.updateSchema, request.body);
    const data = options.beforeUpdate ? await options.beforeUpdate(schoolId, id, parsed) : parsed;
    const updated = await delegate.update({ where: { id }, data });
    return success(updated);
  });

  app.delete(`/tenant/${options.plural}/:id`, writeTenant, async (request) => {
    const schoolId = getActiveSchoolId(request);
    const { id } = uuidParamSchema.parse(request.params);
    const existing = await delegate.findFirst({ where: { id, schoolId } });
    if (!existing) throw notFound('Data tidak ditemukan.');
    const updated = await delegate.update({ where: { id }, data: { deletedAt: new Date() } });
    return success(updated);
  });

  app.patch(`/tenant/${options.plural}/:id/restore`, writeTenant, async (request) => {
    const schoolId = getActiveSchoolId(request);
    const { id } = uuidParamSchema.parse(request.params);
    const existing = await delegate.findFirst({ where: { id, schoolId } });
    if (!existing) throw notFound('Data tidak ditemukan.');
    const updated = await delegate.update({ where: { id }, data: { deletedAt: null } });
    return success(updated);
  });
};

export const registerSchoolCrud = async (
  app: FastifyInstance,
  createSchema: ZodTypeAny,
  updateSchema: ZodTypeAny,
) => {
  const schoolAdminOnly = requireSystemRole(['SUPER_ADMIN']);

  app.post('/schools', schoolAdminOnly, async (request, reply) => {
    const data = await parseBody(createSchema, request.body);
    const created = await prisma.school.create({ data });
    return reply.status(201).send(success(created));
  });

  app.get('/schools', schoolAdminOnly, async (request) => {
    const query = listQuerySchema.parse(request.query);
    const where = {
      ...(query.includeDeleted ? {} : { deletedAt: null }),
      ...(query.educationLevel ? { educationLevel: query.educationLevel } : {}),
      ...(query.isActive === undefined
        ? {}
        : { status: query.isActive ? RecordStatus.ACTIVE : RecordStatus.INACTIVE }),
      ...searchWhere(query.search, ['code', 'name', 'npsn', 'email']),
    };
    const [data, total] = await Promise.all([
      prisma.school.findMany({
        where,
        skip: (query.page - 1) * query.limit,
        take: query.limit,
        orderBy: orderBy(query.sortBy, query.sortOrder, [
          'createdAt',
          'updatedAt',
          'code',
          'name',
          'educationLevel',
        ]),
      }),
      prisma.school.count({ where }),
    ]);
    return paginated(data, query.page, query.limit, total);
  });

  app.get('/schools/:id', schoolAdminOnly, async (request) => {
    const { id } = uuidParamSchema.parse(request.params);
    const school = await prisma.school.findFirst({ where: { id } });
    if (!school) throw notFound('Sekolah tidak ditemukan.');
    return success(school);
  });

  app.patch('/schools/:id', schoolAdminOnly, async (request) => {
    const { id } = uuidParamSchema.parse(request.params);
    const existing = await prisma.school.findFirst({ where: { id } });
    if (!existing) throw notFound('Sekolah tidak ditemukan.');
    const data = await parseBody(updateSchema, request.body);
    const updated = await prisma.school.update({ where: { id }, data });
    return success(updated);
  });

  app.delete('/schools/:id', schoolAdminOnly, async (request) => {
    const { id } = uuidParamSchema.parse(request.params);
    const existing = await prisma.school.findFirst({ where: { id } });
    if (!existing) throw notFound('Sekolah tidak ditemukan.');
    const updated = await prisma.school.update({ where: { id }, data: { deletedAt: new Date() } });
    return success(updated);
  });

  app.patch('/schools/:id/restore', schoolAdminOnly, async (request) => {
    const { id } = uuidParamSchema.parse(request.params);
    const existing = await prisma.school.findFirst({ where: { id } });
    if (!existing) throw notFound('Sekolah tidak ditemukan.');
    if (existing.npsn) {
      const duplicate = await prisma.school.findFirst({
        where: { npsn: existing.npsn, id: { not: id }, deletedAt: null },
      });
      if (duplicate) throw conflict('NPSN sudah dipakai sekolah aktif lain.');
    }
    const updated = await prisma.school.update({ where: { id }, data: { deletedAt: null } });
    return success(updated);
  });
};
