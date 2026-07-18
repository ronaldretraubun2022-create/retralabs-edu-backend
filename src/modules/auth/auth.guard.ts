import type { FastifyReply, FastifyRequest } from 'fastify';
import type { SchoolRole, SystemRole } from '@prisma/client';
import { RecordStatus, UserStatus } from '@prisma/client';
import { forbidden, unauthorized } from '../../common/errors/app-error.js';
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
      throw forbidden('User tidak memiliki akses ke sekolah aktif.');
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
    if (!request.auth?.activeSchoolId) throw forbidden('Sekolah aktif wajib dipilih.');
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
      throw forbidden('Path sekolah tidak sesuai dengan sekolah aktif.');
    }
    if (!request.auth.schoolRole || !roles.includes(request.auth.schoolRole)) throw forbidden();
  },
});

export const getActiveSchoolId = (request: FastifyRequest) => {
  if (!request.auth?.activeSchoolId) throw forbidden('Sekolah aktif wajib dipilih.');
  return request.auth.activeSchoolId;
};
