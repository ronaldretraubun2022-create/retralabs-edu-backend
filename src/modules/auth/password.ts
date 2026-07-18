import * as crypto from 'node:crypto';
import { pbkdf2Sync, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';

type Argon2Sync = (
  algorithm: 'argon2id',
  options: {
    message: string;
    nonce: Buffer;
    memory: number;
    passes: number;
    parallelism: number;
    tagLength: number;
  },
) => Buffer;

const argon2Sync = (crypto as typeof crypto & { argon2Sync: Argon2Sync }).argon2Sync;

const argon2Memory = 65_536;
const argon2Passes = 3;
const argon2Parallelism = 1;
const argon2TagLength = 32;
const pbkdf2Algorithm = 'sha256';

export const hashPassword = (password: string) => {
  const nonce = randomBytes(16);
  const hash = argon2Sync('argon2id', {
    message: password,
    nonce,
    memory: argon2Memory,
    passes: argon2Passes,
    parallelism: argon2Parallelism,
    tagLength: argon2TagLength,
  });
  return [
    'argon2id',
    `m=${argon2Memory}`,
    `t=${argon2Passes}`,
    `p=${argon2Parallelism}`,
    nonce.toString('base64url'),
    hash.toString('base64url'),
  ].join('$');
};

const verifyArgon2id = (password: string, storedHash: string) => {
  const [name, memoryText, passesText, parallelismText, nonceText, hashText] =
    storedHash.split('$');
  if (
    name !== 'argon2id' ||
    !memoryText ||
    !passesText ||
    !parallelismText ||
    !nonceText ||
    !hashText
  ) {
    return false;
  }

  const memory = Number(memoryText.replace('m=', ''));
  const passes = Number(passesText.replace('t=', ''));
  const parallelism = Number(parallelismText.replace('p=', ''));
  if (![memory, passes, parallelism].every((value) => Number.isInteger(value) && value > 0)) {
    return false;
  }

  const expected = Buffer.from(hashText, 'base64url');
  const actual = argon2Sync('argon2id', {
    message: password,
    nonce: Buffer.from(nonceText, 'base64url'),
    memory,
    passes,
    parallelism,
    tagLength: expected.length,
  });
  return expected.length === actual.length && timingSafeEqual(expected, actual);
};

const verifyLegacyPbkdf2 = (password: string, storedHash: string) => {
  const [name, iterationText, salt, hash] = storedHash.split('$');
  if (name !== `pbkdf2_${pbkdf2Algorithm}` || !iterationText || !salt || !hash) return false;

  const iterations = Number(iterationText);
  if (!Number.isInteger(iterations) || iterations <= 0) return false;

  const expected = Buffer.from(hash, 'base64url');
  const actual = pbkdf2Sync(password, salt, iterations, expected.length, pbkdf2Algorithm);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
};

export const verifyPassword = (password: string, storedHash: string) => {
  if (storedHash.startsWith('argon2id$')) return verifyArgon2id(password, storedHash);
  return verifyLegacyPbkdf2(password, storedHash);
};

export const passwordNeedsRehash = (storedHash: string) => !storedHash.startsWith('argon2id$');

export const createPlainToken = () => randomUUID() + randomBytes(32).toString('base64url');
