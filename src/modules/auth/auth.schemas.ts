import { z } from 'zod';

export const schoolRoleSchema = z.enum([
  'OWNER',
  'SCHOOL_ADMIN',
  'PRINCIPAL',
  'TEACHER',
  'OPERATOR',
  'SUPERVISOR',
  'GUEST',
]);

export const loginSchema = z.object({
  email: z
    .string()
    .trim()
    .email()
    .transform((value) => value.toLowerCase()),
  password: z.string().min(8).max(128),
  activeSchoolId: z.string().uuid().optional(),
});

export const refreshSchema = z.object({
  refreshToken: z.string().min(20).optional(),
  activeSchoolId: z.string().uuid().optional(),
});

export const logoutSchema = z.object({
  refreshToken: z.string().min(20).optional(),
});

export const sessionIdParamSchema = z.object({
  id: z.string().uuid(),
});

export const switchSchoolSchema = z.object({
  schoolId: z.string().uuid(),
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(8).max(128),
  newPassword: z.string().min(12).max(128),
});

export const requestPasswordResetSchema = z.object({
  email: z
    .string()
    .trim()
    .email()
    .transform((value) => value.toLowerCase()),
});

export const confirmPasswordResetSchema = z.object({
  token: z.string().min(20),
  newPassword: z.string().min(12).max(128),
});

export const createTenantMemberSchema = z.object({
  email: z
    .string()
    .trim()
    .email()
    .transform((value) => value.toLowerCase()),
  password: z.string().min(12).max(128),
  displayName: z.string().trim().min(2).max(180),
  role: schoolRoleSchema,
});

export const updateTenantMemberSchema = z.object({
  displayName: z.string().trim().min(2).max(180).optional(),
  role: schoolRoleSchema.optional(),
  status: z.enum(['ACTIVE', 'INACTIVE']).optional(),
});

export const createUserSchema = z.object({
  email: z
    .string()
    .trim()
    .email()
    .transform((value) => value.toLowerCase()),
  password: z.string().min(12).max(128),
  displayName: z.string().trim().min(2).max(180),
  role: schoolRoleSchema,
});

export const updateUserSchema = z.object({
  email: z
    .string()
    .trim()
    .email()
    .transform((value) => value.toLowerCase())
    .optional(),
  password: z.string().min(12).max(128).optional(),
  displayName: z.string().trim().min(2).max(180).optional(),
  status: z.enum(['ACTIVE', 'DISABLED']).optional(),
  role: schoolRoleSchema.optional(),
});

export const createSchoolMembershipSchema = z.object({
  userId: z.string().uuid(),
  role: schoolRoleSchema,
});

export const updateSchoolMembershipSchema = z.object({
  role: schoolRoleSchema.optional(),
  status: z.enum(['ACTIVE', 'INACTIVE']).optional(),
});

export const membershipIdParamSchema = z.object({
  id: z.string().uuid(),
});
