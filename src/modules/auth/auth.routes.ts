import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { RecordStatus, UserStatus } from '@prisma/client';
import { env } from '../../config/env.js';
import { AppError, conflict, forbidden, unauthorized } from '../../common/errors/app-error.js';
import { success } from '../../common/utils/response.js';
import { prisma } from '../../database/prisma.js';
import {
  changePasswordSchema,
  confirmPasswordResetSchema,
  createTenantMemberSchema,
  loginSchema,
  logoutSchema,
  membershipIdParamSchema,
  refreshSchema,
  requestPasswordResetSchema,
  sessionIdParamSchema,
  switchSchoolSchema,
  updateTenantMemberSchema,
} from './auth.schemas.js';
import { getActiveSchoolId, requireAuth, requireTenantRole } from './auth.guard.js';
import { canAssignSchoolRole, membershipReadRoles, membershipWriteRoles } from './roles.js';
import { createPlainToken, hashPassword, passwordNeedsRehash, verifyPassword } from './password.js';
import {
  createAccessToken,
  createRefreshToken,
  createSessionId,
  hashToken,
  refreshExpiresAt,
  verifyRefreshToken,
} from './tokens.js';

const genericLoginError = 'Email atau password salah.';
const refreshCookieSecure = () => env.NODE_ENV === 'production' || env.REFRESH_TOKEN_COOKIE_SECURE;
const refreshCookieOptions = () =>
  ({
    httpOnly: true,
    path: env.REFRESH_TOKEN_COOKIE_PATH,
    sameSite: env.REFRESH_TOKEN_COOKIE_SAME_SITE,
    secure: refreshCookieSecure(),
  }) as const;

const setRefreshCookie = (reply: FastifyReply, refreshToken: string) => {
  if (!env.REFRESH_TOKEN_COOKIE_ENABLED) return;
  reply.setCookie(env.REFRESH_TOKEN_COOKIE_NAME, refreshToken, {
    ...refreshCookieOptions(),
    maxAge: env.REFRESH_TOKEN_TTL_SECONDS,
  });
};

const clearRefreshCookie = (reply: FastifyReply) => {
  if (!env.REFRESH_TOKEN_COOKIE_ENABLED) return;
  reply.clearCookie(env.REFRESH_TOKEN_COOKIE_NAME, refreshCookieOptions());
};

const cookieRefreshToken = (request: FastifyRequest) => {
  const refreshToken = request.cookies?.[env.REFRESH_TOKEN_COOKIE_NAME];
  return typeof refreshToken === 'string' && refreshToken.length > 0 ? refreshToken : undefined;
};

const safeUserSelect = {
  id: true,
  email: true,
  displayName: true,
  status: true,
  systemRole: true,
  lastLoginAt: true,
  createdAt: true,
  updatedAt: true,
} as const;

const publicUser = (user: any) => ({
  id: user.id,
  email: user.email,
  displayName: user.displayName,
  systemRole: user.systemRole,
  status: user.status,
  lastLoginAt: user.lastLoginAt,
  createdAt: user.createdAt,
  updatedAt: user.updatedAt,
});

const publicSession = (session: any) => ({
  id: session.id,
  activeSchoolId: session.activeSchoolId,
  expiresAt: session.expiresAt,
  revokedAt: session.revokedAt,
  reuseDetectedAt: session.reuseDetectedAt,
  userAgent: session.userAgent,
  ipAddress: session.ipAddress,
  createdAt: session.createdAt,
  updatedAt: session.updatedAt,
});

const getClientIp = (request: FastifyRequest) =>
  request.headers['x-forwarded-for']?.toString().split(',')[0]?.trim() || request.ip;

const membershipInclude = {
  school: {
    select: {
      id: true,
      code: true,
      name: true,
      educationLevel: true,
      status: true,
    },
  },
};

const publicMembership = (membership: any) => ({
  id: membership.id,
  role: membership.role,
  status: membership.status,
  school: membership.school,
});

const passwordResetExpiresAt = () => new Date(Date.now() + env.PASSWORD_RESET_TTL_SECONDS * 1000);

const buildAccessToken = (user: any, membership: any | null, activeSchoolId: string | null) =>
  createAccessToken({
    sub: user.id,
    email: user.email,
    systemRole: user.systemRole,
    activeSchoolId,
    schoolRole: membership?.role ?? null,
    passwordVersion: user.passwordChangedAt?.getTime() ?? null,
  });

const createRefreshSession = async (
  request: FastifyRequest,
  userId: string,
  activeSchoolId: string | null,
) => {
  const sessionId = createSessionId();
  const refreshToken = createRefreshToken({ sub: userId, sid: sessionId, activeSchoolId });
  await prisma.refreshSession.create({
    data: {
      id: sessionId,
      userId,
      activeSchoolId,
      tokenHash: hashToken(refreshToken),
      expiresAt: refreshExpiresAt(),
      userAgent: request.headers['user-agent']?.slice(0, 255),
      ipAddress: getClientIp(request)?.slice(0, 64),
    },
  });
  return refreshToken;
};

const findActiveMembership = async (user: any, activeSchoolId?: string | null) => {
  if (activeSchoolId) {
    const membership = await prisma.schoolMembership.findFirst({
      where: {
        userId: user.id,
        schoolId: activeSchoolId,
        status: RecordStatus.ACTIVE,
        deletedAt: null,
        school: { deletedAt: null },
      },
      include: membershipInclude,
    });
    if (!membership && user.systemRole !== 'SUPER_ADMIN') {
      const inactiveMembership = await prisma.schoolMembership.findFirst({
        where: { userId: user.id, schoolId: activeSchoolId, school: { deletedAt: null } },
      });
      if (inactiveMembership) {
        throw new AppError('MEMBERSHIP_INACTIVE', 'Membership sekolah tersebut tidak aktif.', 403);
      }
      throw new AppError(
        'TENANT_ACCESS_DENIED',
        'User tidak memiliki akses ke sekolah tersebut.',
        403,
      );
    }
    if (!membership && user.systemRole === 'SUPER_ADMIN') {
      const school = await prisma.school.findFirst({
        where: { id: activeSchoolId, deletedAt: null },
      });
      if (!school) throw new AppError('TENANT_ACCESS_DENIED', 'Sekolah aktif tidak valid.', 403);
    }
    return membership;
  }

  return prisma.schoolMembership.findFirst({
    where: {
      userId: user.id,
      status: RecordStatus.ACTIVE,
      deletedAt: null,
      school: { deletedAt: null },
    },
    include: membershipInclude,
    orderBy: { createdAt: 'asc' },
  });
};

const buildAuthResponse = async (
  request: FastifyRequest,
  user: any,
  activeSchoolId?: string | null,
) => {
  const membership = await findActiveMembership(user, activeSchoolId);
  const selectedSchoolId = activeSchoolId ?? membership?.schoolId ?? null;
  const refreshToken = await createRefreshSession(request, user.id, selectedSchoolId);

  const memberships = await prisma.schoolMembership.findMany({
    where: {
      userId: user.id,
      status: RecordStatus.ACTIVE,
      deletedAt: null,
      school: { deletedAt: null },
    },
    include: membershipInclude,
    orderBy: { createdAt: 'asc' },
  });

  return {
    user: publicUser(user),
    activeSchool: membership?.school ?? null,
    memberships: memberships.map(publicMembership),
    tokens: {
      tokenType: 'Bearer',
      accessToken: buildAccessToken(user, membership, selectedSchoolId),
      refreshToken,
    },
  };
};

const publicAuthResponse = (data: Awaited<ReturnType<typeof buildAuthResponse>>) => {
  if (!env.REFRESH_TOKEN_COOKIE_ENABLED) return data;
  return {
    ...data,
    tokens: {
      tokenType: data.tokens.tokenType,
      accessToken: data.tokens.accessToken,
    },
  };
};

const registerFailedLogin = async (user: any) => {
  const failedLoginAttempts = (user.failedLoginAttempts || 0) + 1;
  const lockedUntil =
    failedLoginAttempts >= env.LOGIN_MAX_ATTEMPTS
      ? new Date(Date.now() + env.LOGIN_LOCKOUT_SECONDS * 1000)
      : user.lockedUntil;

  await prisma.user.update({
    where: { id: user.id },
    data: { failedLoginAttempts, lockedUntil },
  });
};

const revokeAllUserSessions = async (userId: string) => {
  await prisma.refreshSession.updateMany({
    where: { userId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
};

export const authRoutes = async (app: FastifyInstance) => {
  app.post(
    '/auth/login',
    { config: { rateLimit: { max: 5, timeWindow: '1 minute' } } },
    async (request, reply) => {
      const body = loginSchema.parse(request.body);
      const user = await prisma.user.findFirst({
        where: { email: body.email, deletedAt: null },
      });

      if (!user || user.status !== UserStatus.ACTIVE)
        throw new AppError('INVALID_CREDENTIALS', genericLoginError, 401);
      if (user.lockedUntil && user.lockedUntil > new Date())
        throw new AppError('ACCOUNT_LOCKED', 'Akun terkunci sementara.', 401);

      if (!verifyPassword(body.password, user.passwordHash)) {
        await registerFailedLogin(user);
        throw new AppError('INVALID_CREDENTIALS', genericLoginError, 401);
      }

      const passwordHash = passwordNeedsRehash(user.passwordHash)
        ? hashPassword(body.password)
        : user.passwordHash;
      const updatedUser = await prisma.user.update({
        where: { id: user.id },
        data: {
          passwordHash,
          failedLoginAttempts: 0,
          lockedUntil: null,
          lastLoginAt: new Date(),
        },
      });

      const data = await buildAuthResponse(request, updatedUser, body.activeSchoolId);
      setRefreshCookie(reply, data.tokens.refreshToken);
      return reply.status(200).send(success(publicAuthResponse(data)));
    },
  );

  app.post('/auth/refresh', async (request, reply) => {
    const body = refreshSchema.parse(request.body ?? {});
    const refreshToken = body.refreshToken ?? cookieRefreshToken(request);
    if (!refreshToken)
      throw new AppError('REFRESH_TOKEN_INVALID', 'Refresh token tidak valid.', 401);
    const payload = verifyRefreshToken(refreshToken);
    const session = await prisma.refreshSession.findFirst({
      where: {
        id: payload.sid,
        userId: payload.sub,
        tokenHash: hashToken(refreshToken),
      },
      include: { user: true },
    });

    if (!session) throw new AppError('REFRESH_TOKEN_INVALID', 'Refresh token tidak valid.', 401);
    if (session.revokedAt) {
      await prisma.refreshSession.update({
        where: { id: session.id },
        data: { reuseDetectedAt: new Date() },
      });
      await revokeAllUserSessions(session.userId);
      throw new AppError('SESSION_REVOKED', 'Sesi refresh sudah dicabut.', 401);
    }
    if (session.expiresAt <= new Date())
      throw new AppError('REFRESH_TOKEN_INVALID', 'Refresh token tidak valid.', 401);
    if (session.user.status !== UserStatus.ACTIVE || session.user.deletedAt) {
      throw new AppError('REFRESH_TOKEN_INVALID', 'Refresh token tidak valid.', 401);
    }

    await prisma.refreshSession.update({
      where: { id: session.id },
      data: { revokedAt: new Date() },
    });

    const response = await buildAuthResponse(
      request,
      session.user,
      body.activeSchoolId ?? session.activeSchoolId,
    );
    setRefreshCookie(reply, response.tokens.refreshToken);
    return success(publicAuthResponse(response));
  });

  app.post('/auth/logout', async (request, reply) => {
    const body = logoutSchema.parse(request.body ?? {});
    const refreshToken = body.refreshToken ?? cookieRefreshToken(request);
    if (refreshToken) {
      await prisma.refreshSession.updateMany({
        where: { tokenHash: hashToken(refreshToken), revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }
    clearRefreshCookie(reply);
    return success({ loggedOut: true });
  });

  app.post('/auth/logout-all', requireAuth, async (request, reply) => {
    await revokeAllUserSessions(request.auth!.userId);
    clearRefreshCookie(reply);
    return success({ loggedOut: true });
  });

  app.get('/auth/sessions', requireAuth, async (request) => {
    const sessions = await prisma.refreshSession.findMany({
      where: { userId: request.auth!.userId },
      orderBy: { createdAt: 'desc' },
    });
    return success(sessions.map(publicSession));
  });

  app.delete('/auth/sessions/:id', requireAuth, async (request) => {
    const { id } = sessionIdParamSchema.parse(request.params);
    const session = await prisma.refreshSession.findFirst({
      where: { id, userId: request.auth!.userId },
    });
    if (!session) throw new AppError('RESOURCE_NOT_FOUND', 'Sesi tidak ditemukan.', 404);
    const updated = await prisma.refreshSession.update({
      where: { id },
      data: { revokedAt: new Date() },
    });
    return success(publicSession(updated));
  });

  app.post('/auth/change-password', requireAuth, async (request) => {
    const body = changePasswordSchema.parse(request.body);
    const user = await prisma.user.findFirst({
      where: { id: request.auth!.userId, status: UserStatus.ACTIVE, deletedAt: null },
    });
    if (!user || !verifyPassword(body.currentPassword, user.passwordHash)) {
      throw unauthorized('Password saat ini salah.');
    }

    await prisma.user.update({
      where: { id: user.id },
      data: {
        passwordHash: hashPassword(body.newPassword),
        passwordChangedAt: new Date(),
        failedLoginAttempts: 0,
        lockedUntil: null,
      },
    });
    await revokeAllUserSessions(user.id);
    return success({ changed: true });
  });

  app.post('/auth/password-reset/request', async (request) => {
    const body = requestPasswordResetSchema.parse(request.body);
    const user = await prisma.user.findFirst({
      where: { email: body.email, status: UserStatus.ACTIVE, deletedAt: null },
    });
    const response: { requested: true; resetToken?: string } = { requested: true };

    if (user) {
      const resetToken = createPlainToken();
      await prisma.passwordResetToken.create({
        data: {
          userId: user.id,
          tokenHash: hashToken(resetToken),
          expiresAt: passwordResetExpiresAt(),
        },
      });
      if (env.NODE_ENV !== 'production') response.resetToken = resetToken;
    }

    return success(response);
  });

  app.post('/auth/password-reset/confirm', async (request) => {
    const body = confirmPasswordResetSchema.parse(request.body);
    const reset = await prisma.passwordResetToken.findFirst({
      where: {
        tokenHash: hashToken(body.token),
        usedAt: null,
        expiresAt: { gt: new Date() },
      },
      include: { user: true },
    });
    if (!reset || reset.user.status !== UserStatus.ACTIVE || reset.user.deletedAt) {
      throw unauthorized('Token reset password tidak valid.');
    }

    await prisma.$transaction(async (tx) => {
      await tx.passwordResetToken.update({
        where: { id: reset.id },
        data: { usedAt: new Date() },
      });
      await tx.user.update({
        where: { id: reset.userId },
        data: {
          passwordHash: hashPassword(body.newPassword),
          passwordChangedAt: new Date(),
          failedLoginAttempts: 0,
          lockedUntil: null,
        },
      });
      await tx.refreshSession.updateMany({
        where: { userId: reset.userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    });

    return success({ reset: true });
  });

  app.get('/auth/me', requireAuth, async (request) => {
    const auth = request.auth;
    if (!auth) throw unauthorized();

    const user = await prisma.user.findFirst({
      where: { id: auth.userId, status: UserStatus.ACTIVE, deletedAt: null },
      select: safeUserSelect,
    });
    if (!user) throw unauthorized();

    const memberships = await prisma.schoolMembership.findMany({
      where: {
        userId: auth.userId,
        status: RecordStatus.ACTIVE,
        deletedAt: null,
        school: { deletedAt: null },
      },
      include: membershipInclude,
      orderBy: { createdAt: 'asc' },
    });

    return success({
      user: publicUser(user),
      activeSchoolId: auth.activeSchoolId,
      schoolRole: auth.schoolRole,
      memberships: memberships.map(publicMembership),
    });
  });

  app.get('/auth/schools', requireAuth, async (request) => {
    const memberships = await prisma.schoolMembership.findMany({
      where: {
        userId: request.auth!.userId,
        status: RecordStatus.ACTIVE,
        deletedAt: null,
        school: { deletedAt: null },
      },
      include: membershipInclude,
      orderBy: { createdAt: 'asc' },
    });
    return success(memberships.map(publicMembership));
  });

  app.patch('/auth/active-school', requireAuth, async (request) => {
    const auth = request.auth;
    if (!auth) throw unauthorized();
    const body = switchSchoolSchema.parse(request.body);
    const user = await prisma.user.findFirst({ where: { id: auth.userId, deletedAt: null } });
    if (!user) throw unauthorized();
    const membership = await findActiveMembership(user, body.schoolId);
    return success({
      activeSchool: membership?.school ?? null,
      tokens: {
        tokenType: 'Bearer',
        accessToken: buildAccessToken(user, membership, body.schoolId),
      },
    });
  });

  app.get('/tenant/school', requireAuth, async (request) => {
    const schoolId = getActiveSchoolId(request);
    const school = await prisma.school.findFirst({ where: { id: schoolId, deletedAt: null } });
    if (!school) throw forbidden('Sekolah aktif tidak valid.');
    return success(school);
  });

  app.get('/tenant/memberships', requireTenantRole(membershipReadRoles), async (request) => {
    const schoolId = getActiveSchoolId(request);
    const memberships = await prisma.schoolMembership.findMany({
      where: { schoolId, deletedAt: null },
      include: { user: { select: safeUserSelect } },
      orderBy: { createdAt: 'asc' },
    });
    return success(memberships);
  });

  app.post(
    '/tenant/memberships',
    requireTenantRole(membershipWriteRoles),
    async (request, reply) => {
      const schoolId = getActiveSchoolId(request);
      const body = createTenantMemberSchema.parse(request.body);
      if (!canAssignSchoolRole(request.auth!.systemRole, request.auth!.schoolRole, body.role)) {
        throw forbidden('Role tidak boleh diberikan oleh user saat ini.');
      }
      const existingUser = await prisma.user.findFirst({
        where: { email: body.email, deletedAt: null },
      });

      const result = await prisma.$transaction(async (tx) => {
        const user =
          existingUser ??
          (await tx.user.create({
            data: {
              email: body.email,
              displayName: body.displayName,
              passwordHash: hashPassword(body.password),
            },
            select: safeUserSelect,
          }));

        if (existingUser) {
          await tx.user.update({
            where: { id: existingUser.id },
            data: { displayName: body.displayName },
          });
        }

        const duplicate = await tx.schoolMembership.findFirst({
          where: { userId: user.id, schoolId },
        });
        if (duplicate?.deletedAt) {
          return tx.schoolMembership.update({
            where: { id: duplicate.id },
            data: { role: body.role, status: RecordStatus.ACTIVE, deletedAt: null },
            include: { user: { select: safeUserSelect } },
          });
        }
        if (duplicate) throw conflict('User sudah terdaftar di sekolah aktif.');

        return tx.schoolMembership.create({
          data: { userId: user.id, schoolId, role: body.role },
          include: { user: { select: safeUserSelect } },
        });
      });

      return reply.status(201).send(success(result));
    },
  );

  app.patch('/tenant/memberships/:id', requireTenantRole(membershipWriteRoles), async (request) => {
    const schoolId = getActiveSchoolId(request);
    const { id } = membershipIdParamSchema.parse(request.params);
    const body = updateTenantMemberSchema.parse(request.body);
    if (
      body.role &&
      !canAssignSchoolRole(request.auth!.systemRole, request.auth!.schoolRole, body.role)
    ) {
      throw forbidden('Role tidak boleh diberikan oleh user saat ini.');
    }
    const membership = await prisma.schoolMembership.findFirst({
      where: { id, schoolId, deletedAt: null },
    });
    if (!membership) throw forbidden('Membership tidak ditemukan pada sekolah aktif.');

    const updated = await prisma.$transaction(async (tx) => {
      if (body.displayName) {
        await tx.user.update({
          where: { id: membership.userId },
          data: { displayName: body.displayName },
        });
      }
      return tx.schoolMembership.update({
        where: { id },
        data: {
          ...(body.role ? { role: body.role } : {}),
          ...(body.status ? { status: body.status } : {}),
        },
        include: { user: { select: safeUserSelect } },
      });
    });

    return success(updated);
  });

  app.delete(
    '/tenant/memberships/:id',
    requireTenantRole(membershipWriteRoles),
    async (request) => {
      const schoolId = getActiveSchoolId(request);
      const { id } = membershipIdParamSchema.parse(request.params);
      const membership = await prisma.schoolMembership.findFirst({
        where: { id, schoolId, deletedAt: null },
      });
      if (!membership) throw forbidden('Membership tidak ditemukan pada sekolah aktif.');
      const updated = await prisma.schoolMembership.update({
        where: { id },
        data: { deletedAt: new Date(), status: RecordStatus.INACTIVE },
      });
      return success(updated);
    },
  );
};
