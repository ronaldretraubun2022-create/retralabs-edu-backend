export class AppError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly statusCode = 400,
    public readonly details: unknown = {},
  ) {
    super(message);
  }
}

export const notFound = (message = 'Data tidak ditemukan.') =>
  new AppError('RESOURCE_NOT_FOUND', message, 404);

export const conflict = (message = 'Data sudah digunakan.', details: unknown = {}) =>
  new AppError('DUPLICATE_RESOURCE', message, 409, details);

export const validationError = (message = 'Data tidak valid.', details: unknown = {}) =>
  new AppError('VALIDATION_ERROR', message, 400, details);

export const unauthorized = (message = 'Autentikasi diperlukan.') =>
  new AppError('AUTHENTICATION_REQUIRED', message, 401);

export const forbidden = (message = 'Akses ditolak.') =>
  new AppError('PERMISSION_DENIED', message, 403);
