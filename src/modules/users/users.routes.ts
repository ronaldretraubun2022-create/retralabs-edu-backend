import { Prisma, RecordStatus, UserStatus } from '@prisma/client';
import type { FastifyInstance } from 'fastify';
import { conflict, forbidden, notFound } from '../../common/errors/app-error.js';
import { listQuerySchema, uuidParamSchema } from '../../common/schemas/common.schemas.js';
import { paginated, success } from '../../common/utils/response.js';
import { prisma } from '../../database/prisma.js';
import { getActiveSchoolId, requireTenantRole } from '../auth/auth.guard.js';
import { createUserSchema, updateUserSchema } from '../auth/auth.schemas.js';
import { hashPassword } from '../auth/password.js';
import { canAssignSchoolRole, tenantReadRoles, userWriteRoles } from '../auth/roles.js';

const userSelect = {
  id: true,
  email: true,
  displayName: true,
  status: true,
  systemRole: true,
  lastLoginAt: true,
  createdAt: true,
  updatedAt: true,
  deletedAt: true,
} as const;

const orderBy = (sortBy: string, sortOrder: 'asc' | 'desc') => ({
  [['createdAt', 'updatedAt', 'email', 'displayName'].includes(sortBy) ? sortBy : 'createdAt']:
    sortOrder,
});

const userSearchWhere = (search?: string): Prisma.UserWhereInput =>
  search
    ? {
        OR: [
          { email: { contains: search, mode: Prisma.QueryMode.insensitive } },
          { displayName: { contains: search, mode: Prisma.QueryMode.insensitive } },
        ],
      }
    : {};

const ensureTenantUser = async (schoolId: string, userId: string) => {
  const membership = await prisma.schoolMembership.findFirst({
    where: { schoolId, userId, deletedAt: null },
  });
  if (!membership) throw notFound('User tidak ditemukan pada sekolah aktif.');
  return membership;
};

export const userRoutes = async (app: FastifyInstance) => {
  app.post('/users', requireTenantRole(userWriteRoles), async (request, reply) => {
    const schoolId = getActiveSchoolId(request);
    const body = createUserSchema.parse(request.body);
    if (!canAssignSchoolRole(request.auth!.systemRole, request.auth!.schoolRole, body.role)) {
      throw forbidden('Role tidak boleh diberikan oleh user saat ini.');
    }

    const result = await prisma.$transaction(async (tx) => {
      const existing = await tx.user.findFirst({ where: { email: body.email } });
      const user =
        existing ??
        (await tx.user.create({
          data: {
            email: body.email,
            passwordHash: hashPassword(body.password),
            displayName: body.displayName,
          },
          select: userSelect,
        }));

      if (existing) {
        await tx.user.update({
          where: { id: existing.id },
          data: {
            passwordHash: hashPassword(body.password),
            displayName: body.displayName,
            status: 'ACTIVE',
            deletedAt: null,
          },
        });
      }

      const duplicate = await tx.schoolMembership.findFirst({
        where: { userId: user.id, schoolId },
      });
      if (duplicate?.deletedAt) {
        await tx.schoolMembership.update({
          where: { id: duplicate.id },
          data: { role: body.role, status: RecordStatus.ACTIVE, deletedAt: null },
        });
      } else if (duplicate) {
        throw conflict('User sudah terdaftar di sekolah aktif.');
      } else {
        await tx.schoolMembership.create({
          data: { userId: user.id, schoolId, role: body.role },
        });
      }

      const savedUser = await tx.user.findFirst({ where: { id: user.id }, select: userSelect });
      return savedUser;
    });

    return reply.status(201).send(success(result));
  });

  app.get('/users', requireTenantRole(tenantReadRoles), async (request) => {
    const schoolId = getActiveSchoolId(request);
    const query = listQuerySchema.parse(request.query);
    const memberships = await prisma.schoolMembership.findMany({
      where: {
        schoolId,
        status: RecordStatus.ACTIVE,
        deletedAt: null,
      },
    });
    const userIds = memberships.map((membership) => membership.userId);
    if (userIds.length === 0) return paginated([], query.page, query.limit, 0);

    const where: Prisma.UserWhereInput = {
      id: { in: userIds },
      ...(query.includeDeleted ? {} : { deletedAt: null }),
      ...(query.isActive === undefined
        ? {}
        : { status: query.isActive ? UserStatus.ACTIVE : UserStatus.DISABLED }),
      ...userSearchWhere(query.search),
    };

    const [data, total] = await Promise.all([
      prisma.user.findMany({
        where,
        select: userSelect,
        skip: (query.page - 1) * query.limit,
        take: query.limit,
        orderBy: orderBy(query.sortBy, query.sortOrder),
      }),
      prisma.user.count({ where }),
    ]);
    return paginated(data, query.page, query.limit, total);
  });

  app.get('/users/:id', requireTenantRole(tenantReadRoles), async (request) => {
    const schoolId = getActiveSchoolId(request);
    const { id } = uuidParamSchema.parse(request.params);
    await ensureTenantUser(schoolId, id);
    const user = await prisma.user.findFirst({ where: { id }, select: userSelect });
    if (!user) throw notFound('User tidak ditemukan.');
    return success(user);
  });

  app.patch('/users/:id', requireTenantRole(userWriteRoles), async (request) => {
    const schoolId = getActiveSchoolId(request);
    const { id } = uuidParamSchema.parse(request.params);
    const body = updateUserSchema.parse(request.body);
    const membership = await ensureTenantUser(schoolId, id);
    if (
      body.role &&
      !canAssignSchoolRole(request.auth!.systemRole, request.auth!.schoolRole, body.role)
    ) {
      throw forbidden('Role tidak boleh diberikan oleh user saat ini.');
    }

    const updated = await prisma.$transaction(async (tx) => {
      if (body.email) {
        const duplicate = await tx.user.findFirst({
          where: { email: body.email, id: { not: id } },
        });
        if (duplicate) throw conflict('Email sudah digunakan.');
      }
      const user = await tx.user.update({
        where: { id },
        data: {
          ...(body.email ? { email: body.email } : {}),
          ...(body.password ? { passwordHash: hashPassword(body.password) } : {}),
          ...(body.displayName ? { displayName: body.displayName } : {}),
          ...(body.status ? { status: body.status } : {}),
        },
        select: userSelect,
      });
      if (body.role) {
        await tx.schoolMembership.update({
          where: { id: membership.id },
          data: { role: body.role },
        });
      }
      return user;
    });

    return success(updated);
  });

  app.delete('/users/:id', requireTenantRole(userWriteRoles), async (request) => {
    const schoolId = getActiveSchoolId(request);
    const { id } = uuidParamSchema.parse(request.params);
    await ensureTenantUser(schoolId, id);
    const otherActiveMembership = await prisma.schoolMembership.findFirst({
      where: {
        userId: id,
        schoolId: { not: schoolId },
        status: RecordStatus.ACTIVE,
        deletedAt: null,
      },
    });
    if (otherActiveMembership) {
      throw conflict(
        'User masih memiliki membership aktif di sekolah lain. Nonaktifkan membership tenant ini melalui endpoint membership.',
      );
    }
    const updated = await prisma.user.update({
      where: { id },
      data: { deletedAt: new Date(), status: 'DISABLED' },
      select: userSelect,
    });
    return success(updated);
  });

  app.patch('/users/:id/restore', requireTenantRole(userWriteRoles), async (request) => {
    const schoolId = getActiveSchoolId(request);
    const { id } = uuidParamSchema.parse(request.params);
    await ensureTenantUser(schoolId, id);
    const updated = await prisma.user.update({
      where: { id },
      data: { deletedAt: null, status: 'ACTIVE' },
      select: userSelect,
    });
    return success(updated);
  });
};
