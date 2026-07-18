import { AppError } from '../../common/errors/app-error.js';
import { LICENSE_ERROR_CODES } from './constants.js';

export const licenseInvalid = () =>
  new AppError(LICENSE_ERROR_CODES.invalid, 'Lisensi tidak valid.', 401);

export const licenseExpired = () =>
  new AppError(LICENSE_ERROR_CODES.expired, 'Lisensi sudah kedaluwarsa.', 403);

export const licenseSuspended = () =>
  new AppError(LICENSE_ERROR_CODES.suspended, 'Lisensi sedang ditangguhkan.', 403);

export const licenseRevoked = () =>
  new AppError(LICENSE_ERROR_CODES.revoked, 'Lisensi sudah dicabut.', 403);

export const activationLimitReached = () =>
  new AppError(
    LICENSE_ERROR_CODES.activationLimitReached,
    'Batas aktivasi perangkat lisensi sudah tercapai.',
    409,
  );

export const deviceMismatch = () =>
  new AppError(
    LICENSE_ERROR_CODES.deviceMismatch,
    'Token lisensi tidak berlaku untuk perangkat ini.',
    401,
  );

export const licenseTokenInvalid = () =>
  new AppError(LICENSE_ERROR_CODES.tokenInvalid, 'Token lisensi tidak valid.', 401);

export const licenseTokenExpired = () =>
  new AppError(LICENSE_ERROR_CODES.tokenExpired, 'Token lisensi sudah kedaluwarsa.', 401);

export const refreshRequired = () =>
  new AppError(LICENSE_ERROR_CODES.refreshRequired, 'Validasi lisensi perlu diperbarui.', 403);

export const activationNotFound = () =>
  new AppError(LICENSE_ERROR_CODES.activationNotFound, 'Aktivasi lisensi tidak ditemukan.', 404);

export const alreadyDeactivated = () =>
  new AppError(
    LICENSE_ERROR_CODES.alreadyDeactivated,
    'Aktivasi perangkat sudah dinonaktifkan.',
    409,
  );
