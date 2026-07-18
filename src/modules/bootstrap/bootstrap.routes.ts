import type { FastifyInstance } from 'fastify';
import { RecordStatus, UserStatus } from '@prisma/client';
import { AppError } from '../../common/errors/app-error.js';
import { success } from '../../common/utils/response.js';
import { backendVersion } from '../../common/version.js';
import { prisma } from '../../database/prisma.js';
import { requireAuth } from '../auth/auth.guard.js';
import { permissionsForRole } from '../auth/roles.js';
import { allFeatureCodes, getEffectiveSubscription } from '../billing/feature-gate.js';
import { getUsageUsed } from '../billing/usage.js';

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

const membershipInclude = {
  school: {
    select: {
      id: true,
      code: true,
      name: true,
      educationLevel: true,
      status: true,
      createdAt: true,
      updatedAt: true,
    },
  },
};

const publicMembership = (membership: any) => ({
  id: membership.id,
  role: membership.role,
  status: membership.status,
  school: membership.school,
});

const flagsFromPlan = (features: Record<string, unknown>) =>
  Object.fromEntries(allFeatureCodes.map((feature) => [feature, Boolean(features[feature])]));

export const bootstrapRoutes = async (app: FastifyInstance) => {
  app.get('/bootstrap', requireAuth, async (request) => {
    const auth = request.auth!;
    const user = await prisma.user.findFirst({
      where: { id: auth.userId, status: UserStatus.ACTIVE, deletedAt: null },
      select: safeUserSelect,
    });
    if (!user) throw new AppError('AUTHENTICATION_REQUIRED', 'Autentikasi diperlukan.', 401);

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

    if (!auth.activeSchoolId) {
      return success({
        user,
        activeSchool: null,
        schools: memberships.map(publicMembership),
        role: null,
        permissions: permissionsForRole(auth.systemRole, null),
        subscription: null,
        featureFlags: {},
        quota: null,
        unreadNotificationCount: 0,
        backendVersion,
        activeSchoolRequired: true,
      });
    }

    const activeMembership =
      auth.systemRole === 'SUPER_ADMIN'
        ? null
        : memberships.find((membership) => membership.school.id === auth.activeSchoolId);
    if (auth.systemRole !== 'SUPER_ADMIN' && !activeMembership) {
      throw new AppError('MEMBERSHIP_INACTIVE', 'Membership sekolah aktif tidak aktif.', 403);
    }

    const activeSchool =
      activeMembership?.school ??
      (await prisma.school.findFirst({
        where: { id: auth.activeSchoolId, deletedAt: null },
        select: {
          id: true,
          code: true,
          name: true,
          educationLevel: true,
          status: true,
          createdAt: true,
          updatedAt: true,
        },
      }));
    if (!activeSchool) throw new AppError('TENANT_ACCESS_DENIED', 'Sekolah aktif tidak valid.', 403);

    const [effective, aiUsed, storageUsed, unreadNotificationCount] = await Promise.all([
      getEffectiveSubscription(auth.activeSchoolId),
      getUsageUsed(auth.activeSchoolId, 'AI', undefined),
      getUsageUsed(auth.activeSchoolId, 'STORAGE', undefined),
      prisma.internalNotification.count({
        where: {
          schoolId: auth.activeSchoolId,
          recipientUserId: auth.userId,
          status: 'UNREAD',
          deletedAt: null,
        },
      }),
    ]);

    const planFeatures = effective.plan.features as Record<string, unknown>;
    const aiLimit = Number(effective.plan.aiUnits ?? 0);
    const storageLimit = Number(effective.plan.storageBytes ?? 0);

    return success({
      user,
      activeSchool,
      schools: memberships.map(publicMembership),
      role: auth.schoolRole,
      permissions: permissionsForRole(auth.systemRole, auth.schoolRole),
      subscription: {
        source: effective.source,
        current: effective.subscription,
        plan: effective.plan,
      },
      featureFlags: flagsFromPlan(planFeatures),
      quota: {
        AI: { limit: aiLimit, used: aiUsed, remaining: Math.max(aiLimit - aiUsed, 0) },
        STORAGE: {
          limit: storageLimit,
          used: storageUsed,
          remaining: storageLimit ? Math.max(storageLimit - storageUsed, 0) : null,
        },
      },
      unreadNotificationCount,
      backendVersion,
      activeSchoolRequired: false,
    });
  });
};
