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

const tenantReadPermissions: PermissionCode[] = [
  'documents.read',
  'documents.version.read',
  'attachments.read',
  'exports.read',
  'ai.jobs.read',
  'ai.prompts.read',
  'subscription.read',
  'payments.read',
  'usage.read',
  'notifications.read',
];

const documentWritePermissions: PermissionCode[] = [
  'documents.create',
  'documents.update',
  'documents.delete',
  'documents.version.restore',
  'documents.comment.create',
  'attachments.upload',
  'exports.create',
  'exports.delete',
  'ai.use',
];

export const permissionsForRole = (
  systemRole: string,
  schoolRole: SchoolRole | null,
): PermissionCode[] => {
  if (systemRole === 'SUPER_ADMIN') return [...permissionCodes];
  if (!schoolRole || schoolRole === 'GUEST') return [];

  const permissions = new Set<PermissionCode>(tenantReadPermissions);
  if (['OWNER', 'SCHOOL_ADMIN', 'TEACHER', 'OPERATOR'].includes(schoolRole)) {
    documentWritePermissions.forEach((permission) => permissions.add(permission));
  }
  if (['OWNER', 'SCHOOL_ADMIN', 'PRINCIPAL', 'SUPERVISOR'].includes(schoolRole)) {
    permissions.add('documents.review');
    permissions.add('documents.comment.resolve');
    permissions.add('audit.read');
  }
  if (['OWNER', 'SCHOOL_ADMIN', 'PRINCIPAL'].includes(schoolRole)) {
    permissions.add('documents.approve');
    permissions.add('documents.archive');
  }
  if (['OWNER', 'SCHOOL_ADMIN'].includes(schoolRole)) {
    [
      'ai.jobs.manage',
      'ai.prompts.manage',
      'subscription.manage',
      'usage.adjust',
      'attachments.delete',
    ].forEach((permission) => permissions.add(permission as PermissionCode));
  }
  return [...permissions];
};

export const canAssignSchoolRole = (
  actorSystemRole: string,
  actorSchoolRole: SchoolRole | null,
  targetRole: SchoolRole,
) => {
  if (actorSystemRole === 'SUPER_ADMIN') return true;
  if (!actorSchoolRole) return false;
  return assignableRolesByActor[actorSchoolRole].includes(targetRole);
};
