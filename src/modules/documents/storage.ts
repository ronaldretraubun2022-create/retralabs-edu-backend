import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { AppError } from '../../common/errors/app-error.js';
import { env } from '../../config/env.js';

const maxBytes = () => env.FILE_MAX_SIZE_MB * 1024 * 1024;

const basePath = () => path.resolve(process.cwd(), env.FILE_STORAGE_PATH);

const decodePathCandidate = (value: string) => {
  let decoded = value;
  for (let index = 0; index < 3; index += 1) {
    try {
      const next = decodeURIComponent(decoded);
      if (next === decoded) break;
      decoded = next;
    } catch {
      break;
    }
  }
  return decoded;
};

const hasUnsafePathSegment = (value: string, allowForwardSlash = false) => {
  const decoded = decodePathCandidate(value);
  if (decoded.includes('\0') || decoded.includes('\\') || path.isAbsolute(decoded)) return true;
  if (!allowForwardSlash && decoded.includes('/')) return true;
  const segments = decoded.split('/');
  return segments.some((segment) => segment === '..' || segment === '');
};

const assertSafeOriginalName = (originalName: string) => {
  if (hasUnsafePathSegment(originalName) || path.basename(originalName) !== originalName) {
    throw new AppError('FILE_STORAGE_ERROR', 'Nama file tidak aman.', 400);
  }
};

const resolveStorageKey = (storageKey: string) => {
  if (hasUnsafePathSegment(storageKey, true)) {
    throw new AppError('FILE_STORAGE_ERROR', 'Storage key tidak aman.', 400);
  }
  const normalized = decodePathCandidate(storageKey).replaceAll('/', path.sep);
  const target = path.resolve(basePath(), normalized);
  const root = basePath();
  if (target !== root && !target.startsWith(`${root}${path.sep}`)) {
    throw new AppError('FILE_STORAGE_ERROR', 'Storage key tidak aman.', 400);
  }
  return target;
};

export const sanitizeDownloadFileName = (fileName: string) =>
  path
    .basename(fileName)
    .replace(/[\r\n"]/g, '')
    .replace(/[^\w .()-]/g, '_')
    .slice(0, 180) || 'download';

const extensionMime: Record<string, string[]> = {
  '.pdf': ['application/pdf'],
  '.jpg': ['image/jpeg'],
  '.jpeg': ['image/jpeg'],
  '.png': ['image/png'],
  '.docx': ['application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
  '.doc': ['application/msword'],
  '.json': ['application/json'],
};

const detectMimeFromSignature = (content: Buffer) => {
  if (content.subarray(0, 5).toString('ascii') === '%PDF-') return 'application/pdf';
  if (content[0] === 0xff && content[1] === 0xd8 && content[2] === 0xff) return 'image/jpeg';
  if (
    content[0] === 0x89 &&
    content.subarray(1, 4).toString('ascii') === 'PNG' &&
    content[4] === 0x0d &&
    content[5] === 0x0a &&
    content[6] === 0x1a &&
    content[7] === 0x0a
  ) {
    return 'image/png';
  }
  if (
    content[0] === 0x50 &&
    content[1] === 0x4b &&
    content[2] === 0x03 &&
    content[3] === 0x04 &&
    content.includes(Buffer.from('[Content_Types].xml')) &&
    content.includes(Buffer.from('word/document.xml'))
  ) {
    return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  }
  return null;
};

const validateFileType = (originalName: string, mimeType: string, content: Buffer) => {
  const extension = path.extname(originalName).toLowerCase();
  const allowedForExtension = extensionMime[extension];
  if (!allowedForExtension?.includes(mimeType)) {
    throw new AppError('FILE_TYPE_NOT_ALLOWED', 'Extension file tidak sesuai MIME type.', 415);
  }
  const detected = detectMimeFromSignature(content);
  if (
    ['application/pdf', 'image/jpeg', 'image/png', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'].includes(
      mimeType,
    ) &&
    detected !== mimeType
  ) {
    throw new AppError('FILE_TYPE_NOT_ALLOWED', 'Signature file tidak sesuai MIME type.', 415);
  }
  if (mimeType === 'application/json') {
    try {
      JSON.parse(content.toString('utf8'));
    } catch {
      throw new AppError('FILE_TYPE_NOT_ALLOWED', 'File JSON tidak valid.', 415);
    }
  }
};

const quarantineStorageKey = (storageKey: string) => {
  const digest = createHash('sha256').update(storageKey).digest('hex');
  return ['.trash', digest, path.posix.basename(storageKey)].join('/');
};

export const saveLocalFile = async (input: {
  schoolId: string;
  documentId: string;
  originalName: string;
  mimeType: string;
  content: Buffer;
  allowedMimeTypes?: string[];
}) => {
  if (env.FILE_STORAGE_PROVIDER !== 'local') {
    throw new AppError('FILE_STORAGE_ERROR', 'Storage provider tidak didukung.', 500);
  }
  assertSafeOriginalName(input.originalName);
  const allowedMimeTypes = input.allowedMimeTypes ?? env.FILE_ALLOWED_MIME_TYPES;
  if (!allowedMimeTypes.includes(input.mimeType)) {
    throw new AppError('FILE_TYPE_NOT_ALLOWED', 'MIME type file tidak diizinkan.', 415);
  }
  if (input.content.byteLength > maxBytes()) {
    throw new AppError('FILE_TOO_LARGE', 'Ukuran file melebihi batas.', 413);
  }
  validateFileType(input.originalName, input.mimeType, input.content);

  const extension = path.extname(input.originalName).toLowerCase().replace(/[^\w.]/g, '');
  const storedName = `${randomUUID()}${extension}`;
  const storageKey = ['schools', input.schoolId, 'documents', input.documentId, storedName].join(
    '/',
  );
  const checksum = createHash('sha256').update(input.content).digest('hex');
  const target = resolveStorageKey(storageKey);
  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(target, input.content, { flag: 'wx' });
  return {
    storedName,
    storageKey,
    storageProvider: 'LOCAL' as const,
    sizeBytes: input.content.byteLength,
    checksum,
  };
};

export const readLocalFile = async (storageKey: string, expectedChecksum?: string | null) => {
  try {
    const content = await readFile(resolveStorageKey(storageKey));
    if (expectedChecksum) {
      const checksum = createHash('sha256').update(content).digest('hex');
      if (checksum !== expectedChecksum) {
        throw new AppError('FILE_STORAGE_ERROR', 'Checksum file tidak sesuai.', 500);
      }
    }
    return content;
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError('FILE_NOT_FOUND', 'File tidak ditemukan.', 404);
  }
};

export const quarantineLocalFile = async (storageKey: string) => {
  const source = resolveStorageKey(storageKey);
  const trash = resolveStorageKey(quarantineStorageKey(storageKey));
  try {
    await mkdir(path.dirname(trash), { recursive: true });
    await rename(source, trash);
  } catch {
    throw new AppError('FILE_STORAGE_ERROR', 'File gagal dipindahkan ke quarantine.', 500);
  }
};

export const restoreQuarantinedLocalFile = async (storageKey: string) => {
  const target = resolveStorageKey(storageKey);
  const trash = resolveStorageKey(quarantineStorageKey(storageKey));
  try {
    await mkdir(path.dirname(target), { recursive: true });
    await rename(trash, target);
  } catch {
    throw new AppError('FILE_NOT_FOUND', 'File quarantine tidak ditemukan.', 404);
  }
};

export const purgeLocalFile = async (storageKey: string) => {
  try {
    await rm(resolveStorageKey(storageKey), { force: true });
  } catch {
    throw new AppError('FILE_STORAGE_ERROR', 'File gagal dihapus dari storage.', 500);
  }
};
