import { Prisma } from '@prisma/client';
import { prisma } from '../../database/prisma.js';

export type PrismaDelegate = typeof prisma;

export const licenseRepository = {
  transaction<T>(callback: (tx: PrismaDelegate) => Promise<T>) {
    return prisma.$transaction(callback as any, {
      isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
    }) as Promise<T>;
  },

  findByKeyHash(licenseKeyHash: string, delegate: PrismaDelegate = prisma) {
    return delegate.license.findFirst({ where: { licenseKeyHash } } as any);
  },

  findById(id: string, delegate: PrismaDelegate = prisma) {
    return delegate.license.findFirst({ where: { id } } as any);
  },

  findActivation(licenseId: string, deviceIdHash: string, delegate: PrismaDelegate = prisma) {
    return delegate.licenseActivation.findFirst({
      where: { licenseId, deviceIdHash },
    } as any);
  },

  findActivationById(id: string, delegate: PrismaDelegate = prisma) {
    return delegate.licenseActivation.findFirst({ where: { id } } as any);
  },

  countActiveActivations(licenseId: string, delegate: PrismaDelegate = prisma) {
    return delegate.licenseActivation.count({
      where: { licenseId, status: 'active' },
    } as any);
  },
};
