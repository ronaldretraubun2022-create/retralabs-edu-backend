import type { FastifyReply, FastifyRequest } from 'fastify';
import type { SchoolRole, SystemRole } from '@prisma/client';
import { RecordStatus, UserStatus } from '@prisma/client';
import { AppError, forbidden, unauthorized } from '../../common/errors/app-error.js';
import { prisma } from '../../database/prisma.js';
import { verifyAccessToken } from './tokens.js';

export type AuthContext = {
  userId: string;
  email: string;
  systemRole: SystemRole;
  activeSchoolId: string | null;
  schoolRole: SchoolRole | null;
  passwordChangedAt: Date | null;
};

declare module 'fastify' {
  interface FastifyRequest {
    auth?: AuthContext;
  }
}

const bearerToken = (request: FastifyRequest) => {
  const header = request.headers.authorization;
  if (!header?.startsWith('Bearer ')) throw unauthorized();
  return header.slice('Bearer '.length).trim();
};

export const authenticate = async (request: FastifyRequest, _reply: FastifyReply) => {
  const payload = verifyAccessToken(bearerToken(request));
  const user = await prisma.user.findFirst({
    where: { id: payload.sub, status: UserStatus.ACTIVE, deletedAt: null },
  });
  if (!user) throw unauthorized('User tidak aktif atau tidak ditemukan.');
  const passwordVersion = user.passwordChangedAt?.getTime() ?? null;
  if (payload.passwordVersion !== passwordVersion) {
    throw unauthorized('Token sudah tidak berlaku.');
  }

  let schoolRole: SchoolRole | null = null;
  if (payload.activeSchoolId) {
    const membership = await prisma.schoolMembership.findFirst({
      where: {
        userId: user.id,
        schoolId: payload.activeSchoolId,
        status: RecordStatus.ACTIVE,
        deletedAt: null,
        school: { deletedAt: null },
      },
    });
    if (!membership && user.systemRole !== 'SUPER_ADMIN') {
      const inactiveMembership = await prisma.schoolMembership.findFirst({
        where: {
          userId: user.id,
          schoolId: payload.activeSchoolId,
          school: { deletedAt: null },
        },
      });
      if (inactiveMembership) {
        throw new AppError('MEMBERSHIP_INACTIVE', 'Membership sekolah aktif tidak aktif.', 403);
      }
      throw new AppError('TENANT_ACCESS_DENIED', 'User tidak memiliki akses ke sekolah aktif.', 403);
    }
    schoolRole = membership?.role ?? payload.schoolRole;
  }

  request.auth = {
    userId: user.id,
    email: user.email,
    systemRole: user.systemRole,
    activeSchoolId: payload.activeSchoolId,
    schoolRole,
    passwordChangedAt: user.passwordChangedAt,
  };
};

export const requireAuth = { preHandler: authenticate };

export const requireSystemRole = (roles: SystemRole[]) => ({
  preHandler: async (request: FastifyRequest, reply: FastifyReply) => {
    await authenticate(request, reply);
    if (!request.auth || !roles.includes(request.auth.systemRole)) throw forbidden();
  },
});

export const requireTenantRole = (roles: SchoolRole[]) => ({
  preHandler: async (request: FastifyRequest, reply: FastifyReply) => {
    await authenticate(request, reply);
    if (!request.auth?.activeSchoolId)
      throw new AppError('ACTIVE_SCHOOL_REQUIRED', 'Sekolah aktif wajib dipilih.', 403);
    if (request.auth.systemRole === 'SUPER_ADMIN') return;
    if (!request.auth.schoolRole || !roles.includes(request.auth.schoolRole)) throw forbidden();
  },
});

export const requireSchoolPathRole = (roles: SchoolRole[]) => ({
  preHandler: async (request: FastifyRequest, reply: FastifyReply) => {
    await authenticate(request, reply);
    if (request.auth?.systemRole === 'SUPER_ADMIN') return;

    const params = request.params as { schoolId?: string };
    if (!params.schoolId || request.auth?.activeSchoolId !== params.schoolId) {
      throw new AppError('TENANT_ACCESS_DENIED', 'Path sekolah tidak sesuai dengan sekolah aktif.', 403);
    }
    if (!request.auth.schoolRole || !roles.includes(request.auth.schoolRole)) throw forbidden();
  },
});

export const getActiveSchoolId = (request: FastifyRequest) => {
  if (!request.auth?.activeSchoolId)
    throw new AppError('ACTIVE_SCHOOL_REQUIRED', 'Sekolah aktif wajib dipilih.', 403);
  return request.auth.activeSchoolId;
};
