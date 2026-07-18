import type { SchoolRole } from '@prisma/client';

export const tenantReadRoles: SchoolRole[] = [
  'OWNER',
  'SCHOOL_ADMIN',
  'PRINCIPAL',
  'TEACHER',
  'OPERATOR',
  'SUPERVISOR',
];

export const tenantWriteRoles: SchoolRole[] = ['OWNER', 'SCHOOL_ADMIN', 'OPERATOR'];

export const membershipReadRoles: SchoolRole[] = ['OWNER', 'SCHOOL_ADMIN', 'PRINCIPAL'];

export const membershipWriteRoles: SchoolRole[] = ['OWNER', 'SCHOOL_ADMIN'];

export const userWriteRoles: SchoolRole[] = ['OWNER', 'SCHOOL_ADMIN'];

export const assignableRolesByActor: Record<SchoolRole, SchoolRole[]> = {
  OWNER: ['SCHOOL_ADMIN', 'PRINCIPAL', 'TEACHER', 'OPERATOR', 'SUPERVISOR', 'GUEST'],
  SCHOOL_ADMIN: ['PRINCIPAL', 'TEACHER', 'OPERATOR', 'SUPERVISOR', 'GUEST'],
  PRINCIPAL: [],
  TEACHER: [],
  OPERATOR: [],
  SUPERVISOR: [],
  GUEST: [],
};

export const allSchoolRoles: SchoolRole[] = [
  'OWNER',
  'SCHOOL_ADMIN',
  'PRINCIPAL',
  'TEACHER',
  'OPERATOR',
  'SUPERVISOR',
  'GUEST',
];

export const permissionCodes = [
  'documents.read',
  'documents.create',
  'documents.update',
  'documents.delete',
  'documents.review',
  'documents.approve',
  'documents.archive',
  'documents.version.read',
  'documents.version.restore',
  'documents.comment.create',
  'documents.comment.resolve',
  'attachments.read',
  'attachments.upload',
  'attachments.delete',
  'exports.create',
  'exports.read',
  'exports.delete',
  'audit.read',
  'ai.use',
  'ai.jobs.read',
  'ai.jobs.manage',
  'ai.prompts.read',
  'ai.prompts.manage',
  'subscription.read',
  'subscription.manage',
  'payments.read',
  'usage.read',
  'usage.adjust',
  'notifications.read',
  'plans.manage',
] as const;

export type PermissionCode = (typeof permissionCodes)[number];

export const canAssignSchoolRole = (
  actorSystemRole: string,
  actorSchoolRole: SchoolRole | null,
  targetRole: SchoolRole,
) => {
  if (actorSystemRole === 'SUPER_ADMIN') return true;
  if (!actorSchoolRole) return false;
  return assignableRolesByActor[actorSchoolRole].includes(targetRole);
};
