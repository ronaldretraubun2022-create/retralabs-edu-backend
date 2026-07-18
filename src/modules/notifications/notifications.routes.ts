import type { FastifyInstance } from 'fastify';
import { notFound } from '../../common/errors/app-error.js';
import { notificationQuerySchema } from '../../common/schemas/phase5.schemas.js';
import { uuidParamSchema } from '../../common/schemas/common.schemas.js';
import { paginated, success } from '../../common/utils/response.js';
import { prisma } from '../../database/prisma.js';
import { getActiveSchoolId, requireTenantRole } from '../auth/auth.guard.js';
import { tenantReadRoles } from '../auth/roles.js';

const notificationGuard = requireTenantRole(tenantReadRoles);

const recipientWhere = (userId: string | undefined) => ({ recipientUserId: userId ?? '__none__' });

export const notificationRoutes = async (app: FastifyInstance) => {
  app.get('/notifications', notificationGuard, async (request) => {
    const schoolId = getActiveSchoolId(request);
    const query = notificationQuerySchema.parse(request.query);
    const where = {
      schoolId,
      ...recipientWhere(request.auth?.userId),
      deletedAt: null,
      ...(query.status ? { status: query.status } : {}),
      ...(query.type ? { type: query.type } : {}),
    };
    const [data, total] = await Promise.all([
      prisma.internalNotification.findMany({
        where,
        skip: (query.page - 1) * query.limit,
        take: query.limit,
        orderBy: { createdAt: 'desc' },
      }),
      prisma.internalNotification.count({ where }),
    ]);
    return paginated(data, query.page, query.limit, total);
  });

  app.get('/notifications/unread-count', notificationGuard, async (request) => {
    const schoolId = getActiveSchoolId(request);
    return success({
      count: await prisma.internalNotification.count({
        where: {
          schoolId,
          ...recipientWhere(request.auth?.userId),
          status: 'UNREAD',
          deletedAt: null,
        },
      }),
    });
  });

  app.get('/notifications/:id', notificationGuard, async (request) => {
    const schoolId = getActiveSchoolId(request);
    const { id } = uuidParamSchema.parse(request.params);
    const notification = await prisma.internalNotification.findFirst({
      where: { id, schoolId, ...recipientWhere(request.auth?.userId), deletedAt: null },
    });
    if (!notification) throw notFound('Notifikasi tidak ditemukan.');
    return success(notification);
  });

  app.patch('/notifications/:id/read', notificationGuard, async (request) => {
    const schoolId = getActiveSchoolId(request);
    const { id } = uuidParamSchema.parse(request.params);
    const notification = await prisma.internalNotification.findFirst({
      where: { id, schoolId, ...recipientWhere(request.auth?.userId), deletedAt: null },
    });
    if (!notification) throw notFound('Notifikasi tidak ditemukan.');
    if (notification.status === 'ARCHIVED') return success(notification);
    const updated = await prisma.internalNotification.update({
      where: { id },
      data: { status: 'READ', readAt: notification.readAt ?? new Date() },
    });
    return success(updated);
  });

  app.post('/notifications/read-all', notificationGuard, async (request) => {
    const schoolId = getActiveSchoolId(request);
    const result = await prisma.internalNotification.updateMany({
      where: {
        schoolId,
        ...recipientWhere(request.auth?.userId),
        status: 'UNREAD',
        deletedAt: null,
      },
      data: { status: 'READ', readAt: new Date() },
    });
    return success(result);
  });

  app.patch('/notifications/:id/archive', notificationGuard, async (request) => {
    const schoolId = getActiveSchoolId(request);
    const { id } = uuidParamSchema.parse(request.params);
    const notification = await prisma.internalNotification.findFirst({
      where: { id, schoolId, ...recipientWhere(request.auth?.userId), deletedAt: null },
    });
    if (!notification) throw notFound('Notifikasi tidak ditemukan.');
    const updated = await prisma.internalNotification.update({
      where: { id },
      data: { status: 'ARCHIVED', archivedAt: notification.archivedAt ?? new Date() },
    });
    return success(updated);
  });

  app.delete('/notifications/:id', notificationGuard, async (request) => {
    const schoolId = getActiveSchoolId(request);
    const { id } = uuidParamSchema.parse(request.params);
    const notification = await prisma.internalNotification.findFirst({
      where: { id, schoolId, ...recipientWhere(request.auth?.userId), deletedAt: null },
    });
    if (!notification) throw notFound('Notifikasi tidak ditemukan.');
    const updated = await prisma.internalNotification.update({
      where: { id },
      data: { deletedAt: new Date(), status: 'ARCHIVED', archivedAt: new Date() },
    });
    return success(updated);
  });
};
