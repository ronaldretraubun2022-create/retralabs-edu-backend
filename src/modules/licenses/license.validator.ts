import { ACTIVE_LICENSE_STATUSES } from './constants.js';
import { licenseExpired, licenseInvalid, licenseRevoked, licenseSuspended } from './errors.js';

export const effectiveLicenseStatus = (license: any, now = new Date()) => {
  if (license.status === 'revoked') return 'revoked';
  if (license.status === 'suspended') return 'suspended';
  if (license.status === 'invalid') return 'invalid';
  if (license.expiresAt && new Date(license.expiresAt) <= now) return 'expired';
  return license.status;
};

export const assertLicenseUsable = (license: any, now = new Date()) => {
  const status = effectiveLicenseStatus(license, now);
  if (status === 'expired') throw licenseExpired();
  if (status === 'suspended') throw licenseSuspended();
  if (status === 'revoked') throw licenseRevoked();
  if (!ACTIVE_LICENSE_STATUSES.includes(status as any)) throw licenseInvalid();
  return status;
};

export const licenseRestrictions = (license: any) => ({
  activationLimit: license.activationLimit,
  activeDeviceCount: license.activeDeviceCount,
  maximumUsers: license.maximumUsers,
  offlineGraceDays: license.offlineGraceDays,
});
