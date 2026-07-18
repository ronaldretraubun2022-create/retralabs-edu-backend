import type { NotificationType, PrismaClient } from '@prisma/client';
import { prisma } from '../../database/prisma.js';

type Delegate = PrismaClient | typeof prisma;

export const createInternalNotification = (
  data: {
    schoolId: string;
    recipientUserId?: string | null;
    type: NotificationType;
    title: string;
    body: string;
    actionUrl?: string | null;
    metadata?: Record<string, unknown>;
  },
  delegate: Delegate = prisma,
) =>
  delegate.internalNotification.create({
    data: {
      schoolId: data.schoolId,
      recipientUserId: data.recipientUserId ?? null,
      type: data.type,
      title: data.title,
      body: data.body,
      actionUrl: data.actionUrl ?? null,
      metadata: (data.metadata ?? {}) as any,
    },
  });
