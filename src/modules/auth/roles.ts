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

export const canAssignSchoolRole = (
  actorSystemRole: string,
  actorSchoolRole: SchoolRole | null,
  targetRole: SchoolRole,
) => {
  if (actorSystemRole === 'SUPER_ADMIN') return true;
  if (!actorSchoolRole) return false;
  return assignableRolesByActor[actorSchoolRole].includes(targetRole);
};
