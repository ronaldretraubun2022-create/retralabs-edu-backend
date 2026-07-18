import { Prisma, RecordStatus } from '@prisma/client';
import type { FastifyInstance } from 'fastify';
import { conflict, forbidden, notFound } from '../../common/errors/app-error.js';
import {
  listQuerySchema,
  nestedIdParamSchema,
  schoolIdParamSchema,
} from '../../common/schemas/common.schemas.js';
import { paginated, success } from '../../common/utils/response.js';
import { prisma } from '../../database/prisma.js';
import { requireSchoolPathRole } from '../auth/auth.guard.js';
import {
  createSchoolMembershipSchema,
  updateSchoolMembershipSchema,
} from '../auth/auth.schemas.js';
import {
  canAssignSchoolRole,
  membershipReadRoles,
  membershipWriteRoles,
} from '../auth/roles.js';
import { assertMaxUsers } from '../billing/feature-gate.js';

const userSelect = {
  id: true,
  email: true,
  displayName: true,
  status: true,
  systemRole: true,
  deletedAt: true,
} as const;

const membershipInclude = { user: { select: userSelect } };

export const membershipRoutes = async (app: FastifyInstance) => {
  app.post(
    '/schools/:schoolId/memberships',
    requireSchoolPathRole(membershipWriteRoles),
    async (request, reply) => {
      const { schoolId } = schoolIdParamSchema.parse(request.params);
      const body = createSchoolMembershipSchema.parse(request.body);
      if (!canAssignSchoolRole(request.auth!.systemRole, request.auth!.schoolRole, body.role)) {
        throw forbidden('Role tidak boleh diberikan oleh user saat ini.');
      }

      const user = await prisma.user.findFirst({
        where: { id: body.userId, deletedAt: null },
      });
      if (!user) throw notFound('User tidak ditemukan.');

      const existing = await prisma.schoolMembership.findFirst({
        where: { userId: body.userId, schoolId },
      });
      if (existing?.deletedAt) {
        await assertMaxUsers(schoolId);
        const restored = await prisma.schoolMembership.update({
          where: { id: existing.id },
          data: { role: body.role, status: RecordStatus.ACTIVE, deletedAt: null },
          include: membershipInclude,
        });
        return reply.status(201).send(success(restored));
      }
      if (existing) throw conflict('User sudah memiliki membership di sekolah ini.');

      await assertMaxUsers(schoolId);
      const created = await prisma.schoolMembership.create({
        data: { userId: body.userId, schoolId, role: body.role },
        include: membershipInclude,
      });
      return reply.status(201).send(success(created));
    },
  );

  app.get(
    '/schools/:schoolId/memberships',
    requireSchoolPathRole(membershipReadRoles),
    async (request) => {
      const { schoolId } = schoolIdParamSchema.parse(request.params);
      const query = listQuerySchema.parse(request.query);
      const where: Prisma.SchoolMembershipWhereInput = {
        schoolId,
        ...(query.includeDeleted ? {} : { deletedAt: null }),
        ...(query.isActive === undefined
          ? {}
          : { status: query.isActive ? RecordStatus.ACTIVE : RecordStatus.INACTIVE }),
        ...(query.search
          ? {
              user: {
                OR: [
                  { email: { contains: query.search, mode: Prisma.QueryMode.insensitive } },
                  { displayName: { contains: query.search, mode: Prisma.QueryMode.insensitive } },
                ],
              },
            }
          : {}),
      };
      const [data, total] = await Promise.all([
        prisma.schoolMembership.findMany({
          where,
          include: membershipInclude,
          skip: (query.page - 1) * query.limit,
          take: query.limit,
          orderBy: { createdAt: query.sortOrder },
        }),
        prisma.schoolMembership.count({ where }),
      ]);
      return paginated(data, query.page, query.limit, total);
    },
  );

  app.patch(
    '/schools/:schoolId/memberships/:id',
    requireSchoolPathRole(membershipWriteRoles),
    async (request) => {
      const { schoolId, id } = nestedIdParamSchema.parse(request.params);
      const body = updateSchoolMembershipSchema.parse(request.body);
      if (body.role && !canAssignSchoolRole(request.auth!.systemRole, request.auth!.schoolRole, body.role)) {
        throw forbidden('Role tidak boleh diberikan oleh user saat ini.');
      }

      const membership = await prisma.schoolMembership.findFirst({
        where: { id, schoolId, deletedAt: null },
      });
      if (!membership) throw notFound('Membership tidak ditemukan.');
      if (body.status === RecordStatus.ACTIVE && membership.status !== RecordStatus.ACTIVE) {
        await assertMaxUsers(schoolId);
      }

      const updated = await prisma.schoolMembership.update({
        where: { id },
        data: {
          ...(body.role ? { role: body.role } : {}),
          ...(body.status ? { status: body.status } : {}),
        },
        include: membershipInclude,
      });
      return success(updated);
    },
  );

  app.delete(
    '/schools/:schoolId/memberships/:id',
    requireSchoolPathRole(membershipWriteRoles),
    async (request) => {
      const { schoolId, id } = nestedIdParamSchema.parse(request.params);
      const membership = await prisma.schoolMembership.findFirst({
        where: { id, schoolId, deletedAt: null },
      });
      if (!membership) throw notFound('Membership tidak ditemukan.');

      const updated = await prisma.schoolMembership.update({
        where: { id },
        data: { status: RecordStatus.INACTIVE, deletedAt: new Date() },
        include: membershipInclude,
      });
      return success(updated);
    },
  );
};
