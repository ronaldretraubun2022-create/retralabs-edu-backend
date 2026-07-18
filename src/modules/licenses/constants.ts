export const LICENSE_KEY_PREFIX = 'RLEDU';

export const LICENSE_STATUSES = [
  'pending',
  'trial',
  'active',
  'expired',
  'suspended',
  'revoked',
  'invalid',
] as const;

export const LICENSE_ACTIVATION_STATUSES = ['active', 'deactivated', 'blocked'] as const;

export const LICENSE_AUDIT_ACTIONS = [
  'LICENSE_CREATED',
  'LICENSE_ACTIVATED',
  'LICENSE_VALIDATED',
  'LICENSE_REFRESHED',
  'LICENSE_UPDATED',
  'LICENSE_DEACTIVATED',
  'LICENSE_EXPIRED',
  'LICENSE_SUSPENDED',
  'LICENSE_REVOKED',
  'ACTIVATION_REJECTED',
] as const;

export const LICENSE_ERROR_CODES = {
  invalid: 'LICENSE_INVALID',
  expired: 'LICENSE_EXPIRED',
  suspended: 'LICENSE_SUSPENDED',
  revoked: 'LICENSE_REVOKED',
  activationLimitReached: 'LICENSE_ACTIVATION_LIMIT_REACHED',
  deviceMismatch: 'LICENSE_DEVICE_MISMATCH',
  tokenInvalid: 'LICENSE_TOKEN_INVALID',
  tokenExpired: 'LICENSE_TOKEN_EXPIRED',
  refreshRequired: 'LICENSE_REFRESH_REQUIRED',
  activationNotFound: 'LICENSE_ACTIVATION_NOT_FOUND',
  alreadyDeactivated: 'LICENSE_ALREADY_DEACTIVATED',
  rateLimited: 'LICENSE_RATE_LIMITED',
} as const;

export const ACTIVE_LICENSE_STATUSES = ['pending', 'trial', 'active'] as const;

export const ACTIVE_ACTIVATION_STATUS = 'active';
