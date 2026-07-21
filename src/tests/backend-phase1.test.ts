import { createHash, createHmac, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { assertValidGradePhase, getPhaseForGrade } from '../common/constants/education.js';
import { approvalDecisionSchema } from '../common/schemas/document.schemas.js';
import { env } from '../config/env.js';
import { hashPassword } from '../modules/auth/password.js';
import { createAccessToken } from '../modules/auth/tokens.js';
import {
  generateLicenseKey,
  hashLicenseKey,
  hashSensitiveValue,
  isValidLicenseKeyFormat,
  maskLicenseKey,
} from '../modules/licenses/license-key.js';
import {
  assertTokenDevice,
  createLicenseToken,
  verifyLicenseToken,
} from '../modules/licenses/license-token.service.js';

process.env.DATABASE_URL = 'postgresql://postgres:postgres@localhost:5432/retralabs_test';
process.env.PORT = '3000';
process.env.NODE_ENV = 'test';
process.env.API_PREFIX = '/api/v1';
process.env.LOG_LEVEL = 'silent';
process.env.CORS_ORIGINS = 'http://localhost:5173';
process.env.LOGIN_MAX_ATTEMPTS = '3';
process.env.FILE_STORAGE_PATH = join(tmpdir(), 'retralabs-edu-test-storage');

type Row = Record<string, any>;

const db: Record<string, Row[]> = {
  school: [],
  teacher: [],
  subject: [],
  classroom: [],
  academicYear: [],
  semester: [],
  curriculumDocument: [],
  documentRelation: [],
  documentStatusHistory: [],
  documentVersion: [],
  documentFile: [],
  fileAttachment: [],
  documentExport: [],
  exportJob: [],
  documentComment: [],
  documentApprovalRequest: [],
  documentApprovalDecisionRecord: [],
  auditLog: [],
  subscriptionPlan: [],
  schoolSubscription: [],
  paymentTransaction: [],
  paymentWebhookEvent: [],
  quotaLedger: [],
  usageLedger: [],
  aiGenerationJob: [],
  aiPromptTemplate: [],
  internalNotification: [],
  user: [],
  schoolMembership: [],
  refreshSession: [],
  passwordResetToken: [],
};

const matches = (row: Row, where: Row = {}): boolean =>
  Object.entries(where).every(([key, value]) => {
    if (key === 'OR') {
      return (value as Row[]).some((condition) => matches(row, condition));
    }
    if (value && typeof value === 'object' && 'not' in value) return row[key] !== value.not;
    if (value && typeof value === 'object' && 'in' in value) return value.in.includes(row[key]);
    if (value && typeof value === 'object' && 'gt' in value) return row[key] > value.gt;
    if (value && typeof value === 'object' && 'gte' in value) return row[key] >= value.gte;
    if (value && typeof value === 'object' && 'lte' in value) return row[key] <= value.lte;
    if (value && typeof value === 'object' && 'lt' in value) return row[key] < value.lt;
    if (value && typeof value === 'object' && 'contains' in value) {
      return String(row[key] || '')
        .toLowerCase()
        .includes(String(value.contains).toLowerCase());
    }
    if (key === 'school' && value && typeof value === 'object') {
      const school = db.school.find((item) => item.id === row.schoolId);
      return !!school && matches(school, value);
    }
    if (key === 'user' && value && typeof value === 'object') {
      const user = db.user.find((item) => item.id === row.userId);
      return !!user && matches(user, value);
    }
    if (key === 'document' && value && typeof value === 'object') {
      const document = db.curriculumDocument.find((item) => item.id === row.documentId);
      return !!document && matches(document, value);
    }
    if (value && typeof value === 'object' && !Array.isArray(value) && !(value instanceof Date)) {
      return matches(row[key] || {}, value);
    }
    return row[key] === value;
  });

const applySelect = (row: Row, select?: Row) => {
  if (!select) return row;
  return Object.fromEntries(
    Object.keys(select)
      .filter((key) => select[key])
      .map((key) => [key, row[key]]),
  );
};

const applyInclude = (name: keyof typeof db, row: Row, include?: Row) => {
  if (!include) return row;
  if (name === 'schoolMembership') {
    return {
      ...row,
      ...(include.school
        ? {
            school: applySelect(
              db.school.find((item) => item.id === row.schoolId) || {},
              include.school.select,
            ),
          }
        : {}),
      ...(include.user
        ? {
            user: applySelect(
              db.user.find((item) => item.id === row.userId) || {},
              include.user.select,
            ),
          }
        : {}),
    };
  }
  if (name === 'refreshSession' && include.user) {
    return { ...row, user: db.user.find((item) => item.id === row.userId) };
  }
  if (name === 'passwordResetToken' && include.user) {
    return { ...row, user: db.user.find((item) => item.id === row.userId) };
  }
  if (name === 'curriculumDocument') {
    return {
      ...row,
      ...(include.school ? { school: db.school.find((item) => item.id === row.schoolId) } : {}),
      ...(include.academicYear
        ? { academicYear: db.academicYear.find((item) => item.id === row.academicYearId) }
        : {}),
      ...(include.semester
        ? { semester: db.semester.find((item) => item.id === row.semesterId) }
        : {}),
      ...(include.teacher ? { teacher: db.teacher.find((item) => item.id === row.teacherId) } : {}),
      ...(include.subject ? { subject: db.subject.find((item) => item.id === row.subjectId) } : {}),
      ...(include.classroom
        ? { classroom: db.classroom.find((item) => item.id === row.classroomId) }
        : {}),
    };
  }
  if (name === 'exportJob' && include.fileAttachment) {
    return {
      ...row,
      fileAttachment: db.fileAttachment.find((item) => item.id === row.fileAttachmentId) ?? null,
    };
  }
  return row;
};

const nullableDefaults = (name: keyof typeof db) => {
  if (name === 'refreshSession') return { revokedAt: null, reuseDetectedAt: null };
  if (name === 'passwordResetToken') return { usedAt: null };
  if (name === 'schoolMembership') return { status: 'ACTIVE' };
  if (name === 'curriculumDocument') return { revision: 1 };
  if (name === 'documentApprovalRequest')
    return { status: 'PENDING', resolvedAt: null, decidedAt: null };
  if (name === 'documentExport') return { status: 'COMPLETED' };
  if (name === 'exportJob') return { status: 'QUEUED' };
  if (name === 'documentComment') return { isResolved: false, resolvedAt: null };
  if (name === 'subscriptionPlan')
    return {
      status: 'ACTIVE',
      currency: 'IDR',
      billingInterval: 'MONTHLY',
      isActive: true,
      features: {},
      price: 0,
      aiUnits: 0,
      storageBytes: 0,
    };
  if (name === 'schoolSubscription')
    return { status: 'TRIAL', cancelAtPeriodEnd: false, provider: 'MOCK', metadata: {} };
  if (name === 'paymentTransaction')
    return { status: 'PENDING', provider: 'MOCK', currency: 'IDR', amount: 0, metadata: {} };
  if (name === 'aiGenerationJob') return { status: 'QUEUED', provider: 'MOCK', usageUnits: 0 };
  if (name === 'aiPromptTemplate') return { isActive: false, outputSchema: {} };
  if (name === 'internalNotification') return { status: 'UNREAD', deletedAt: null };
  if (name === 'paymentWebhookEvent') return { status: 'RECEIVED', metadata: {} };
  return {};
};

const createDelegate = (name: keyof typeof db) => ({
  create: vi.fn(async ({ data, include, select }) => {
    const item = {
      id: randomUUID(),
      createdAt: new Date(),
      updatedAt: new Date(),
      deletedAt: null,
      ...nullableDefaults(name),
      ...data,
    };
    db[name].push(item);
    return applySelect(applyInclude(name, item, include), select);
  }),
  findFirst: vi.fn(async ({ where, include, select }) => {
    const row = db[name].find((item) => matches(item, where));
    return row ? applySelect(applyInclude(name, row, include), select) : null;
  }),
  findMany: vi.fn(async ({ where = {}, skip = 0, take = 20, include, select }) =>
    db[name]
      .filter((row) => matches(row, where))
      .slice(skip, skip + take)
      .map((row) => applySelect(applyInclude(name, row, include), select)),
  ),
  count: vi.fn(async ({ where = {} }) => db[name].filter((row) => matches(row, where)).length),
  update: vi.fn(async ({ where, data, include, select }) => {
    const index = db[name].findIndex((row) => matches(row, where));
    if (index < 0) throw new Error(`${name} not found`);
    db[name][index] = { ...db[name][index], ...data, updatedAt: new Date() };
    return applySelect(applyInclude(name, db[name][index], include), select);
  }),
  updateMany: vi.fn(async ({ where = {}, data }) => {
    let count = 0;
    db[name] = db[name].map((row) => {
      if (!matches(row, where)) return row;
      count += 1;
      return { ...row, ...data, updatedAt: new Date() };
    });
    return { count };
  }),
  delete: vi.fn(async ({ where }) => {
    const index = db[name].findIndex((row) => matches(row, where));
    if (index < 0) throw new Error(`${name} not found`);
    const [deleted] = db[name].splice(index, 1);
    return deleted;
  }),
});

const mockPrisma = {
  school: createDelegate('school'),
  teacher: createDelegate('teacher'),
  subject: createDelegate('subject'),
  classroom: createDelegate('classroom'),
  academicYear: createDelegate('academicYear'),
  semester: createDelegate('semester'),
  curriculumDocument: createDelegate('curriculumDocument'),
  documentRelation: createDelegate('documentRelation'),
  documentStatusHistory: createDelegate('documentStatusHistory'),
  documentVersion: createDelegate('documentVersion'),
  documentFile: createDelegate('documentFile'),
  fileAttachment: createDelegate('fileAttachment'),
  documentExport: createDelegate('documentExport'),
  exportJob: createDelegate('exportJob'),
  documentComment: createDelegate('documentComment'),
  documentApprovalRequest: createDelegate('documentApprovalRequest'),
  documentApprovalDecisionRecord: createDelegate('documentApprovalDecisionRecord'),
  auditLog: createDelegate('auditLog'),
  subscriptionPlan: createDelegate('subscriptionPlan'),
  schoolSubscription: createDelegate('schoolSubscription'),
  paymentTransaction: createDelegate('paymentTransaction'),
  paymentWebhookEvent: createDelegate('paymentWebhookEvent'),
  quotaLedger: createDelegate('quotaLedger'),
  usageLedger: createDelegate('usageLedger'),
  aiGenerationJob: createDelegate('aiGenerationJob'),
  aiPromptTemplate: createDelegate('aiPromptTemplate'),
  internalNotification: createDelegate('internalNotification'),
  user: createDelegate('user'),
  schoolMembership: createDelegate('schoolMembership'),
  refreshSession: createDelegate('refreshSession'),
  passwordResetToken: createDelegate('passwordResetToken'),
  $queryRaw: vi.fn(async () => [{ ok: 1 }]),
  $executeRaw: vi.fn(async () => 1),
  $disconnect: vi.fn(),
  $on: vi.fn(),
  $transaction: vi.fn(async (callback) => callback(mockPrisma)),
};

vi.mock('../database/prisma.js', () => ({ prisma: mockPrisma }));

type TestApp = Awaited<ReturnType<(typeof import('../app.js'))['buildApp']>>;

const createTestUser = (overrides: Row = {}) => {
  const user = {
    id: randomUUID(),
    email: 'super.admin@example.test',
    passwordHash: hashPassword('PasswordAman#2026'),
    displayName: 'Super Admin',
    status: 'ACTIVE',
    systemRole: 'SUPER_ADMIN',
    failedLoginAttempts: 0,
    lockedUntil: null,
    passwordChangedAt: null,
    deletedAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
  db.user.push(user);
  return user;
};

const loginToken = async (app: TestApp, email: string, activeSchoolId?: string) =>
  (
    await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: {
        email,
        password: 'PasswordAman#2026',
        ...(activeSchoolId ? { activeSchoolId } : {}),
      },
    })
  ).json().data.tokens.accessToken;

const authHeader = (token: string) => ({ authorization: `Bearer ${token}` });

const accessTokenFor = (user: Row, schoolId: string, role: string) =>
  createAccessToken({
    sub: user.id,
    email: user.email,
    systemRole: user.systemRole,
    activeSchoolId: schoolId,
    schoolRole: role as any,
    passwordVersion: user.passwordChangedAt?.getTime() ?? null,
  });

const resetRuntimeEnv = () => {
  Object.assign(env, {
    NODE_ENV: 'test',
    LOG_LEVEL: 'silent',
    CORS_ORIGINS: ['http://localhost:5173', 'http://localhost:5174'],
    CORS_CREDENTIALS: true,
    REFRESH_TOKEN_COOKIE_ENABLED: false,
    REFRESH_TOKEN_COOKIE_NAME: 'retralabs_refresh_token',
    REFRESH_TOKEN_COOKIE_SECURE: false,
    REFRESH_TOKEN_COOKIE_SAME_SITE: 'lax',
    REFRESH_TOKEN_COOKIE_PATH: '/api/v1/auth',
    ACCESS_TOKEN_SECRET: 'dev-access-token-secret-change-before-production',
    REFRESH_TOKEN_SECRET: 'dev-refresh-token-secret-change-before-production',
    PAYMENT_WEBHOOK_SECRET: 'dev-payment-webhook-secret-change-before-production',
    LICENSE_KEY_PEPPER: 'dev-license-key-pepper-change-before-production',
    LICENSE_TOKEN_SECRET: 'dev-license-token-secret-change-before-production',
    LICENSE_TOKEN_ISSUER: 'retralabs-edu',
    LICENSE_TOKEN_AUDIENCE: 'retralabs-edu-client',
    LICENSE_TOKEN_TTL_SECONDS: 86400,
    LICENSE_VALIDATION_INTERVAL_HOURS: 24,
    LICENSE_OFFLINE_GRACE_DAYS: 7,
    LICENSE_MAX_ACTIVATION_ATTEMPTS: 5,
    LICENSE_RATE_LIMIT_WINDOW_MS: 900000,
    LICENSE_RATE_LIMIT_MAX: 30,
    LICENSE_DEFAULT_ACTIVATION_LIMIT: 3,
    LOGIN_MAX_ATTEMPTS: 3,
    FILE_STORAGE_PATH: join(tmpdir(), 'retralabs-edu-test-storage'),
  });
};

const setCookie = (response: { headers: Record<string, unknown> }) => {
  const header = response.headers['set-cookie'];
  return Array.isArray(header) ? header[0] : String(header ?? '');
};

const cookieHeader = (response: { headers: Record<string, unknown> }) =>
  setCookie(response).split(';')[0];

const expiredAccessTokenFor = (user: Row, schoolId: string, role: string) => {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(
    JSON.stringify({
      sub: user.id,
      email: user.email,
      systemRole: user.systemRole,
      activeSchoolId: schoolId,
      schoolRole: role,
      passwordVersion: user.passwordChangedAt?.getTime() ?? null,
      typ: 'access',
      iat: 1,
      exp: 2,
    }),
  ).toString('base64url');
  const signed = `${header}.${payload}`;
  const signature = createHmac('sha256', 'dev-access-token-secret-change-before-production')
    .update(signed)
    .digest('base64url');
  return `${signed}.${signature}`;
};

describe('Backend Phase 1', () => {
  beforeEach(() => {
    Object.keys(db).forEach((key) => {
      db[key] = [];
    });
    vi.clearAllMocks();
    resetRuntimeEnv();
  });

  it('menjalankan health endpoint', async () => {
    const { buildApp } = await import('../app.js');
    const app = await buildApp();
    const response = await app.inject({ method: 'GET', url: '/api/v1/health' });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ success: true, data: { status: 'ok' } });
    await app.close();
  });

  it('memvalidasi pemetaan fase jenjang', () => {
    expect(getPhaseForGrade('SD', 'I')).toBe('A');
    expect(getPhaseForGrade('SD', 'IV')).toBe('B');
    expect(getPhaseForGrade('SD', 'VI')).toBe('C');
    expect(getPhaseForGrade('SMP', 'IX')).toBe('D');
    expect(getPhaseForGrade('SMA', 'X')).toBe('E');
    expect(getPhaseForGrade('SMA', 'XII')).toBe('F');
    expect(getPhaseForGrade('SMK', 'XIII')).toBe('F');
    expect(() => assertValidGradePhase('SD', 'VII', 'D')).toThrow();
  });

  it('CRUD school, pagination, search, soft delete, dan restore', async () => {
    const { buildApp } = await import('../app.js');
    const app = await buildApp();
    createTestUser();
    const headers = authHeader(await loginToken(app, 'super.admin@example.test'));
    const created = await app.inject({
      method: 'POST',
      url: '/api/v1/schools',
      headers,
      payload: { code: 'SD-TST', name: 'SD Test', educationLevel: 'SD', email: 'sd@test.local' },
    });
    expect(created.statusCode).toBe(201);
    const id = created.json().data.id;

    const list = await app.inject({
      method: 'GET',
      url: '/api/v1/schools?page=1&limit=10&search=Test',
      headers,
    });
    expect(list.json().meta.total).toBe(1);

    const deleted = await app.inject({ method: 'DELETE', url: `/api/v1/schools/${id}`, headers });
    expect(deleted.json().data.deletedAt).toBeTruthy();

    const hidden = await app.inject({ method: 'GET', url: '/api/v1/schools', headers });
    expect(hidden.json().meta.total).toBe(0);

    const restored = await app.inject({
      method: 'PATCH',
      url: `/api/v1/schools/${id}/restore`,
      headers,
    });
    expect(restored.json().data.deletedAt).toBeNull();
    await app.close();
  });

  it('mengisolasi teacher berdasarkan schoolId', async () => {
    const { buildApp } = await import('../app.js');
    const app = await buildApp();
    createTestUser();
    const headers = authHeader(await loginToken(app, 'super.admin@example.test'));
    const sd = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/schools',
        headers,
        payload: { code: 'SD-ISO', name: 'SD Isolasi', educationLevel: 'SD' },
      })
    ).json().data;
    const smp = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/schools',
        headers,
        payload: { code: 'SMP-ISO', name: 'SMP Isolasi', educationLevel: 'SMP' },
      })
    ).json().data;

    await app.inject({
      method: 'POST',
      url: `/api/v1/schools/${sd.id}/teachers`,
      headers,
      payload: { name: 'Guru SD', teacherType: 'CLASS_TEACHER' },
    });

    const sdTeachers = await app.inject({
      method: 'GET',
      url: `/api/v1/schools/${sd.id}/teachers`,
      headers,
    });
    const smpTeachers = await app.inject({
      method: 'GET',
      url: `/api/v1/schools/${smp.id}/teachers`,
      headers,
    });
    expect(sdTeachers.json().meta.total).toBe(1);
    expect(smpTeachers.json().meta.total).toBe(0);
    await app.close();
  });

  it('menolak relasi wali kelas lintas sekolah dan kombinasi fase salah', async () => {
    const { buildApp } = await import('../app.js');
    const app = await buildApp();
    createTestUser();
    const headers = authHeader(await loginToken(app, 'super.admin@example.test'));
    const sd = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/schools',
        headers,
        payload: { code: 'SD-CLS', name: 'SD Kelas', educationLevel: 'SD' },
      })
    ).json().data;
    const smk = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/schools',
        headers,
        payload: { code: 'SMK-CLS', name: 'SMK Kelas', educationLevel: 'SMK' },
      })
    ).json().data;
    const teacher = (
      await app.inject({
        method: 'POST',
        url: `/api/v1/schools/${smk.id}/teachers`,
        headers,
        payload: { name: 'Guru SMK', teacherType: 'VOCATIONAL_TEACHER' },
      })
    ).json().data;

    const wrongPhase = await app.inject({
      method: 'POST',
      url: `/api/v1/schools/${sd.id}/classrooms`,
      headers,
      payload: { code: 'VII-A', name: 'VII A', grade: 'VII', phase: 'D', educationLevel: 'SD' },
    });
    expect(wrongPhase.statusCode).toBe(400);

    const crossTeacher = await app.inject({
      method: 'POST',
      url: `/api/v1/schools/${sd.id}/classrooms`,
      headers,
      payload: {
        code: 'I-A',
        name: 'I A',
        grade: 'I',
        phase: 'A',
        educationLevel: 'SD',
        homeroomTeacherId: teacher.id,
      },
    });
    expect(crossTeacher.statusCode).toBe(400);
    await app.close();
  });

  it('mendukung subject, academic year, semester, dan active uniqueness', async () => {
    const { buildApp } = await import('../app.js');
    const app = await buildApp();
    createTestUser();
    const headers = authHeader(await loginToken(app, 'super.admin@example.test'));
    const school = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/schools',
        headers,
        payload: { code: 'SMA-AY', name: 'SMA AY', educationLevel: 'SMA' },
      })
    ).json().data;
    const subject = await app.inject({
      method: 'POST',
      url: `/api/v1/schools/${school.id}/subjects`,
      headers,
      payload: {
        code: 'BIO',
        name: 'Biologi',
        educationLevel: 'SMA',
        category: 'ELECTIVE',
        phase: 'F',
        isElective: true,
      },
    });
    expect(subject.statusCode).toBe(201);

    const ayOne = (
      await app.inject({
        method: 'POST',
        url: `/api/v1/schools/${school.id}/academic-years`,
        headers,
        payload: {
          name: '2026/2027',
          startDate: '2026-07-01',
          endDate: '2027-06-30',
          isActive: true,
        },
      })
    ).json().data;
    await app.inject({
      method: 'POST',
      url: `/api/v1/schools/${school.id}/academic-years`,
      headers,
      payload: {
        name: '2027/2028',
        startDate: '2027-07-01',
        endDate: '2028-06-30',
        isActive: true,
      },
    });
    expect(db.academicYear.find((item) => item.id === ayOne.id)?.isActive).toBe(false);

    const semester = await app.inject({
      method: 'POST',
      url: `/api/v1/schools/${school.id}/semesters`,
      headers,
      payload: {
        academicYearId: ayOne.id,
        type: 'ODD',
        startDate: '2026-07-01',
        endDate: '2026-12-20',
        isActive: true,
      },
    });
    expect(semester.statusCode).toBe(201);
    await app.close();
  });
});

describe('Backend Phase 2 Auth, RBAC, dan Tenant Sekolah', () => {
  beforeEach(() => {
    Object.keys(db).forEach((key) => {
      db[key] = [];
    });
    vi.clearAllMocks();
    resetRuntimeEnv();
  });

  const createSchool = async (app: TestApp, code: string, headers: Record<string, string>) =>
    (
      await app.inject({
        method: 'POST',
        url: '/api/v1/schools',
        headers,
        payload: { code, name: `Sekolah ${code}`, educationLevel: 'SD' },
      })
    ).json().data;

  const createUserMembership = (schoolId: string, role = 'SCHOOL_ADMIN') => {
    const user = {
      id: randomUUID(),
      email: `${role.toLowerCase()}@example.test`,
      passwordHash: hashPassword('PasswordAman#2026'),
      displayName: role,
      status: 'ACTIVE',
      systemRole: 'USER',
      failedLoginAttempts: 0,
      lockedUntil: null,
      passwordChangedAt: null,
      deletedAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    db.user.push(user);
    db.schoolMembership.push({
      id: randomUUID(),
      userId: user.id,
      schoolId,
      role,
      status: 'ACTIVE',
      deletedAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    return user;
  };

  it('login menerbitkan token dengan activeSchoolId dari membership', async () => {
    const { buildApp } = await import('../app.js');
    const app = await buildApp();
    createTestUser();
    const superHeaders = authHeader(await loginToken(app, 'super.admin@example.test'));
    const school = await createSchool(app, 'SD-AUTH', superHeaders);
    createUserMembership(school.id);

    const login = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: {
        email: 'school_admin@example.test',
        password: 'PasswordAman#2026',
        activeSchoolId: school.id,
      },
    });

    expect(login.statusCode).toBe(200);
    expect(login.json().data.activeSchool.id).toBe(school.id);
    expect(login.json().data.tokens.accessToken).toBeTruthy();
    expect(login.json().data.tokens.refreshToken).toBeTruthy();
    await app.close();
  });

  it('tenant endpoint memakai activeSchoolId dari token dan mengabaikan schoolId request', async () => {
    const { buildApp } = await import('../app.js');
    const app = await buildApp();
    createTestUser();
    const superHeaders = authHeader(await loginToken(app, 'super.admin@example.test'));
    const activeSchool = await createSchool(app, 'SD-TENANT-A', superHeaders);
    const otherSchool = await createSchool(app, 'SD-TENANT-B', superHeaders);
    createUserMembership(activeSchool.id);

    const token = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        payload: {
          email: 'school_admin@example.test',
          password: 'PasswordAman#2026',
          activeSchoolId: activeSchool.id,
        },
      })
    ).json().data.tokens.accessToken;

    const created = await app.inject({
      method: 'POST',
      url: '/api/v1/tenant/teachers',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        schoolId: otherSchool.id,
        name: 'Guru Tenant',
        teacherType: 'CLASS_TEACHER',
      },
    });

    expect(created.statusCode).toBe(201);
    expect(created.json().data.schoolId).toBe(activeSchool.id);
    expect(created.json().data.schoolId).not.toBe(otherSchool.id);
    await app.close();
  });

  it('menolak switch active school ke sekolah tanpa membership', async () => {
    const { buildApp } = await import('../app.js');
    const app = await buildApp();
    createTestUser();
    const superHeaders = authHeader(await loginToken(app, 'super.admin@example.test'));
    const activeSchool = await createSchool(app, 'SD-ACTIVE-A', superHeaders);
    const otherSchool = await createSchool(app, 'SD-ACTIVE-B', superHeaders);
    createUserMembership(activeSchool.id);

    const token = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        payload: {
          email: 'school_admin@example.test',
          password: 'PasswordAman#2026',
          activeSchoolId: activeSchool.id,
        },
      })
    ).json().data.tokens.accessToken;

    const response = await app.inject({
      method: 'PATCH',
      url: '/api/v1/auth/active-school',
      headers: { authorization: `Bearer ${token}` },
      payload: { schoolId: otherSchool.id },
    });

    expect(response.statusCode).toBe(403);
    await app.close();
  });

  it('RBAC mengizinkan SUPERVISOR membaca tenant tetapi menolak write', async () => {
    const { buildApp } = await import('../app.js');
    const app = await buildApp();
    createTestUser();
    const superHeaders = authHeader(await loginToken(app, 'super.admin@example.test'));
    const school = await createSchool(app, 'SD-RBAC', superHeaders);
    createUserMembership(school.id, 'SUPERVISOR');

    const token = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        payload: {
          email: 'supervisor@example.test',
          password: 'PasswordAman#2026',
          activeSchoolId: school.id,
        },
      })
    ).json().data.tokens.accessToken;

    const list = await app.inject({
      method: 'GET',
      url: '/api/v1/tenant/teachers',
      headers: { authorization: `Bearer ${token}` },
    });
    const create = await app.inject({
      method: 'POST',
      url: '/api/v1/tenant/teachers',
      headers: { authorization: `Bearer ${token}` },
      payload: { name: 'Guru Ditolak', teacherType: 'CLASS_TEACHER' },
    });

    expect(list.statusCode).toBe(200);
    expect(create.statusCode).toBe(403);
    await app.close();
  });

  it('RBAC mengizinkan OPERATOR write tenant', async () => {
    const { buildApp } = await import('../app.js');
    const app = await buildApp();
    createTestUser();
    const superHeaders = authHeader(await loginToken(app, 'super.admin@example.test'));
    const school = await createSchool(app, 'SD-OPERATOR', superHeaders);
    createUserMembership(school.id, 'OPERATOR');

    const token = await loginToken(app, 'operator@example.test', school.id);
    const created = await app.inject({
      method: 'POST',
      url: '/api/v1/tenant/teachers',
      headers: authHeader(token),
      payload: { name: 'Guru Operator', teacherType: 'CLASS_TEACHER' },
    });

    expect(created.statusCode).toBe(201);
    expect(created.json().data.schoolId).toBe(school.id);
    await app.close();
  });

  it('RBAC membatasi GUEST ke auth schools dan tenant school', async () => {
    const { buildApp } = await import('../app.js');
    const app = await buildApp();
    createTestUser();
    const superHeaders = authHeader(await loginToken(app, 'super.admin@example.test'));
    const school = await createSchool(app, 'SD-GUEST', superHeaders);
    createUserMembership(school.id, 'GUEST');

    const token = await loginToken(app, 'guest@example.test', school.id);
    const authSchools = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/schools',
      headers: authHeader(token),
    });
    const tenantSchool = await app.inject({
      method: 'GET',
      url: '/api/v1/tenant/school',
      headers: authHeader(token),
    });
    const tenantTeachers = await app.inject({
      method: 'GET',
      url: '/api/v1/tenant/teachers',
      headers: authHeader(token),
    });

    expect(authSchools.statusCode).toBe(200);
    expect(authSchools.json().data).toHaveLength(1);
    expect(tenantSchool.statusCode).toBe(200);
    expect(tenantTeachers.statusCode).toBe(403);
    await app.close();
  });

  it('OWNER dapat memilih dan mengelola beberapa sekolah miliknya tanpa akses otomatis ke sekolah lain', async () => {
    const { buildApp } = await import('../app.js');
    const app = await buildApp();
    createTestUser();
    const superHeaders = authHeader(await loginToken(app, 'super.admin@example.test'));
    const schoolOne = await createSchool(app, 'SD-OWNER-1', superHeaders);
    const schoolTwo = await createSchool(app, 'SD-OWNER-2', superHeaders);
    const schoolOther = await createSchool(app, 'SD-OWNER-X', superHeaders);
    const owner = createTestUser({
      email: 'owner@example.test',
      displayName: 'Owner',
      systemRole: 'USER',
    });
    db.schoolMembership.push(
      {
        id: randomUUID(),
        userId: owner.id,
        schoolId: schoolOne.id,
        role: 'OWNER',
        status: 'ACTIVE',
        deletedAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      {
        id: randomUUID(),
        userId: owner.id,
        schoolId: schoolTwo.id,
        role: 'OWNER',
        status: 'ACTIVE',
        deletedAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    );

    const tokenOne = await loginToken(app, 'owner@example.test', schoolOne.id);
    const authSchools = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/schools',
      headers: authHeader(tokenOne),
    });
    const createOne = await app.inject({
      method: 'POST',
      url: '/api/v1/tenant/teachers',
      headers: authHeader(tokenOne),
      payload: { name: 'Guru Owner Satu', teacherType: 'CLASS_TEACHER' },
    });
    const switchSchool = await app.inject({
      method: 'PATCH',
      url: '/api/v1/auth/active-school',
      headers: authHeader(tokenOne),
      payload: { schoolId: schoolTwo.id },
    });
    const tokenTwo = switchSchool.json().data.tokens.accessToken;
    const createTwo = await app.inject({
      method: 'POST',
      url: '/api/v1/tenant/teachers',
      headers: authHeader(tokenTwo),
      payload: { name: 'Guru Owner Dua', teacherType: 'CLASS_TEACHER' },
    });
    const forbiddenSwitch = await app.inject({
      method: 'PATCH',
      url: '/api/v1/auth/active-school',
      headers: authHeader(tokenOne),
      payload: { schoolId: schoolOther.id },
    });

    expect(authSchools.statusCode).toBe(200);
    expect(authSchools.json().data).toHaveLength(2);
    expect(createOne.json().data.schoolId).toBe(schoolOne.id);
    expect(createTwo.json().data.schoolId).toBe(schoolTwo.id);
    expect(forbiddenSwitch.statusCode).toBe(403);
    await app.close();
  });

  it('mendukung CRUD /users tenant dengan soft delete dan restore', async () => {
    const { buildApp } = await import('../app.js');
    const app = await buildApp();
    createTestUser();
    const superHeaders = authHeader(await loginToken(app, 'super.admin@example.test'));
    const school = await createSchool(app, 'SD-USERS', superHeaders);
    const otherSchool = await createSchool(app, 'SD-USERS-OTHER', superHeaders);
    createUserMembership(school.id, 'SCHOOL_ADMIN');
    const adminToken = await loginToken(app, 'school_admin@example.test', school.id);
    const headers = authHeader(adminToken);

    const created = await app.inject({
      method: 'POST',
      url: '/api/v1/users',
      headers,
      payload: {
        email: 'tenant.user@example.test',
        password: 'PasswordUser#2026',
        displayName: 'Tenant User',
        role: 'TEACHER',
      },
    });
    const userId = created.json().data.id;
    const list = await app.inject({ method: 'GET', url: '/api/v1/users?search=tenant', headers });
    const get = await app.inject({ method: 'GET', url: `/api/v1/users/${userId}`, headers });
    const patched = await app.inject({
      method: 'PATCH',
      url: `/api/v1/users/${userId}`,
      headers,
      payload: { displayName: 'Tenant User Updated', role: 'OPERATOR' },
    });
    db.schoolMembership.push({
      id: randomUUID(),
      userId,
      schoolId: otherSchool.id,
      role: 'TEACHER',
      status: 'ACTIVE',
      createdAt: new Date(),
      updatedAt: new Date(),
      deletedAt: null,
    });
    const blockedCrossTenantDelete = await app.inject({
      method: 'DELETE',
      url: `/api/v1/users/${userId}`,
      headers,
    });
    db.schoolMembership = db.schoolMembership.filter(
      (membership) => !(membership.userId === userId && membership.schoolId === otherSchool.id),
    );
    const deleted = await app.inject({ method: 'DELETE', url: `/api/v1/users/${userId}`, headers });
    const hidden = await app.inject({ method: 'GET', url: '/api/v1/users?search=tenant', headers });
    const restored = await app.inject({
      method: 'PATCH',
      url: `/api/v1/users/${userId}/restore`,
      headers,
    });

    expect(created.statusCode).toBe(201);
    expect(list.json().meta.total).toBe(1);
    expect(get.statusCode).toBe(200);
    expect(patched.json().data.displayName).toBe('Tenant User Updated');
    expect(blockedCrossTenantDelete.statusCode).toBe(409);
    expect(deleted.json().data.deletedAt).toBeTruthy();
    expect(hidden.json().meta.total).toBe(0);
    expect(restored.json().data.deletedAt).toBeNull();
    await app.close();
  });

  it('mendukung CRUD membership path sekolah dan menolak privilege escalation', async () => {
    const { buildApp } = await import('../app.js');
    const app = await buildApp();
    createTestUser();
    const superHeaders = authHeader(await loginToken(app, 'super.admin@example.test'));
    const school = await createSchool(app, 'SD-MEMBER', superHeaders);
    createUserMembership(school.id, 'OWNER');
    const ownerToken = await loginToken(app, 'owner@example.test', school.id);
    const ownerHeaders = authHeader(ownerToken);
    const target = createTestUser({
      email: 'membership.target@example.test',
      displayName: 'Membership Target',
      systemRole: 'USER',
    });

    const created = await app.inject({
      method: 'POST',
      url: `/api/v1/schools/${school.id}/memberships`,
      headers: ownerHeaders,
      payload: { userId: target.id, role: 'TEACHER' },
    });
    const membershipId = created.json().data.id;
    const list = await app.inject({
      method: 'GET',
      url: `/api/v1/schools/${school.id}/memberships?search=target`,
      headers: ownerHeaders,
    });
    const patched = await app.inject({
      method: 'PATCH',
      url: `/api/v1/schools/${school.id}/memberships/${membershipId}`,
      headers: ownerHeaders,
      payload: { role: 'SUPERVISOR' },
    });
    const deleted = await app.inject({
      method: 'DELETE',
      url: `/api/v1/schools/${school.id}/memberships/${membershipId}`,
      headers: ownerHeaders,
    });

    const schoolAdmin = createUserMembership(school.id, 'SCHOOL_ADMIN');
    const adminToken = await loginToken(app, schoolAdmin.email, school.id);
    const escalation = await app.inject({
      method: 'POST',
      url: `/api/v1/schools/${school.id}/memberships`,
      headers: authHeader(adminToken),
      payload: { userId: target.id, role: 'OWNER' },
    });

    expect(created.statusCode).toBe(201);
    expect(list.json().meta.total).toBe(1);
    expect(patched.json().data.role).toBe('SUPERVISOR');
    expect(deleted.json().data.status).toBe('INACTIVE');
    expect(escalation.statusCode).toBe(403);
    await app.close();
  }, 15000);

  it('menolak membership nonaktif memilih tenant', async () => {
    const { buildApp } = await import('../app.js');
    const app = await buildApp();
    createTestUser();
    const superHeaders = authHeader(await loginToken(app, 'super.admin@example.test'));
    const school = await createSchool(app, 'SD-INACTIVE-MEMBER', superHeaders);
    const user = createUserMembership(school.id, 'OPERATOR');
    db.schoolMembership[0].status = 'INACTIVE';

    const login = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: {
        email: user.email,
        password: 'PasswordAman#2026',
        activeSchoolId: school.id,
      },
    });

    expect(login.statusCode).toBe(403);
    await app.close();
  });

  it('mengisolasi path sekolah untuk semua role non-super-admin', async () => {
    const { buildApp } = await import('../app.js');
    const app = await buildApp();
    createTestUser();
    const superHeaders = authHeader(await loginToken(app, 'super.admin@example.test'));
    const activeSchool = await createSchool(app, 'SD-ROLE-A', superHeaders);
    const otherSchool = await createSchool(app, 'SD-ROLE-B', superHeaders);

    for (const role of [
      'OWNER',
      'SCHOOL_ADMIN',
      'PRINCIPAL',
      'TEACHER',
      'OPERATOR',
      'SUPERVISOR',
    ]) {
      const user = createUserMembership(activeSchool.id, role);
      const token = accessTokenFor(user, activeSchool.id, role);
      const response = await app.inject({
        method: 'GET',
        url: `/api/v1/schools/${otherSchool.id}/teachers`,
        headers: authHeader(token),
      });
      expect(response.statusCode).toBe(403);
      db.user = db.user.filter((item) => item.id !== user.id);
      db.schoolMembership = db.schoolMembership.filter((item) => item.userId !== user.id);
    }

    await app.close();
  });

  it('melindungi endpoint Phase 1 selain health', async () => {
    const { buildApp } = await import('../app.js');
    const app = await buildApp();

    const schools = await app.inject({ method: 'GET', url: '/api/v1/schools' });
    const teachers = await app.inject({
      method: 'GET',
      url: `/api/v1/schools/${randomUUID()}/teachers`,
    });

    expect(schools.statusCode).toBe(401);
    expect(teachers.statusCode).toBe(401);
    await app.close();
  });

  it('mengunci akun setelah gagal login berulang', async () => {
    const { buildApp } = await import('../app.js');
    const app = await buildApp();
    createTestUser({ email: 'lockout@example.test', systemRole: 'USER' });

    for (let index = 0; index < 5; index += 1) {
      const failed = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        payload: { email: 'lockout@example.test', password: 'PasswordSalah#2026' },
      });
      expect(failed.statusCode).toBe(401);
    }

    expect(db.user.find((user) => user.email === 'lockout@example.test')?.lockedUntil).toBeTruthy();
    await app.close();
  });

  it('melakukan refresh rotation dan mendeteksi reuse refresh token', async () => {
    const { buildApp } = await import('../app.js');
    const app = await buildApp();
    createTestUser({ email: 'refresh@example.test' });

    const login = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: 'refresh@example.test', password: 'PasswordAman#2026' },
    });
    const refreshToken = login.json().data.tokens.refreshToken;

    const rotated = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/refresh',
      payload: { refreshToken },
    });
    const reuse = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/refresh',
      payload: { refreshToken },
    });

    expect(rotated.statusCode).toBe(200);
    expect(reuse.statusCode).toBe(401);
    expect(db.refreshSession.some((session) => session.reuseDetectedAt)).toBe(true);
    await app.close();
  });

  it('logout-all merevoke semua refresh session user', async () => {
    const { buildApp } = await import('../app.js');
    const app = await buildApp();
    createTestUser({ email: 'logout-all@example.test' });

    const login = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: 'logout-all@example.test', password: 'PasswordAman#2026' },
    });
    const { accessToken, refreshToken } = login.json().data.tokens;

    const logoutAll = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/logout-all',
      headers: authHeader(accessToken),
    });
    const refresh = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/refresh',
      payload: { refreshToken },
    });

    expect(logoutAll.statusCode).toBe(200);
    expect(refresh.statusCode).toBe(401);
    await app.close();
  });

  it('refresh cookie mode: login, active-school, refresh rotation, logout, dan logout-all aman', async () => {
    Object.assign(env, {
      REFRESH_TOKEN_COOKIE_ENABLED: true,
      REFRESH_TOKEN_COOKIE_SECURE: false,
      REFRESH_TOKEN_COOKIE_SAME_SITE: 'lax',
      REFRESH_TOKEN_COOKIE_PATH: '/api/v1/auth',
      NODE_ENV: 'development',
    });
    const { buildApp } = await import('../app.js');
    const app = await buildApp();
    app.get('/__cookie-runtime-check', async (request, reply) => {
      reply.setCookie('runtime_cookie_probe', 'ok', { httpOnly: true, path: '/' });
      reply.clearCookie('runtime_cookie_clear_probe', { path: '/' });
      return {
        cookies: request.cookies,
        hasSetCookie: typeof reply.setCookie === 'function',
        hasClearCookie: typeof reply.clearCookie === 'function',
      };
    });
    createTestUser();
    const superHeaders = authHeader(await loginToken(app, 'super.admin@example.test'));
    const school = await createSchool(app, 'SD-COOKIE-AUTH', superHeaders);
    const member = createUserMembership(school.id, 'OWNER');

    const cookiePlugin = await app.inject({
      method: 'GET',
      url: '/__cookie-runtime-check',
      headers: { cookie: 'runtime_cookie_probe=ok' },
    });
    const login = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: {
        email: member.email,
        password: 'PasswordAman#2026',
        activeSchoolId: school.id,
      },
    });
    const invalidLogin = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: {
        email: member.email,
        password: 'PasswordSalah#2026',
        activeSchoolId: school.id,
      },
    });
    const loginCookie = setCookie(login);
    const activeSchool = await app.inject({
      method: 'PATCH',
      url: '/api/v1/auth/active-school',
      headers: authHeader(login.json().data.tokens.accessToken),
      payload: { schoolId: school.id },
    });
    const refreshWithoutCookie = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/refresh',
    });
    const refreshed = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/refresh',
      headers: { cookie: cookieHeader(login) },
    });
    const refreshedCookie = setCookie(refreshed);
    const logout = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/logout',
      headers: { cookie: cookieHeader(refreshed) },
    });
    const secondLogin = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: {
        email: member.email,
        password: 'PasswordAman#2026',
        activeSchoolId: school.id,
      },
    });
    const logoutAll = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/logout-all',
      headers: authHeader(secondLogin.json().data.tokens.accessToken),
    });

    expect(cookiePlugin.statusCode).toBe(200);
    expect(cookiePlugin.json()).toMatchObject({
      cookies: { runtime_cookie_probe: 'ok' },
      hasSetCookie: true,
      hasClearCookie: true,
    });
    expect(setCookie(cookiePlugin)).toContain('runtime_cookie_probe=ok');
    expect(login.statusCode).toBe(200);
    expect(loginCookie).toContain('retralabs_refresh_token=');
    expect(loginCookie).toContain('HttpOnly');
    expect(loginCookie).toContain('SameSite=Lax');
    expect(loginCookie).toContain('Path=/api/v1/auth');
    expect(loginCookie).toContain('Max-Age=2592000');
    expect(loginCookie).not.toContain('Secure');
    expect(login.json().data.tokens.accessToken).toBeTruthy();
    expect(login.json().data.tokens.refreshToken).toBeUndefined();
    expect(invalidLogin.statusCode).toBe(401);
    expect(invalidLogin.json().error.code).toBe('INVALID_CREDENTIALS');
    expect(activeSchool.statusCode).toBe(200);
    expect(activeSchool.headers['set-cookie']).toBeUndefined();
    expect(activeSchool.json().data.tokens.accessToken).toBeTruthy();
    expect(refreshWithoutCookie.statusCode).toBe(401);
    expect(refreshed.statusCode).toBe(200);
    expect(refreshed.json().data.tokens.refreshToken).toBeUndefined();
    expect(refreshedCookie).toContain('HttpOnly');
    expect(cookieHeader(refreshed)).not.toBe(cookieHeader(login));
    expect(logout.statusCode).toBe(200);
    expect(setCookie(logout)).toContain('Max-Age=0');
    expect(logoutAll.statusCode).toBe(200);
    expect(setCookie(logoutAll)).toContain('Max-Age=0');
    await app.close();
  });

  it('refresh cookie production memakai Secure', async () => {
    Object.assign(env, {
      REFRESH_TOKEN_COOKIE_ENABLED: true,
      REFRESH_TOKEN_COOKIE_SECURE: false,
      REFRESH_TOKEN_COOKIE_SAME_SITE: 'lax',
      REFRESH_TOKEN_COOKIE_PATH: '/api/v1/auth',
      NODE_ENV: 'production',
    });
    const { buildApp } = await import('../app.js');
    const app = await buildApp();
    createTestUser({ email: 'cookie-production@example.test' });

    const login = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: 'cookie-production@example.test', password: 'PasswordAman#2026' },
    });

    expect(login.statusCode).toBe(200);
    expect(setCookie(login)).toContain('Secure');
    expect(login.json().data.tokens.refreshToken).toBeUndefined();
    await app.close();
  });

  it('change password membatalkan token lama dan password lama', async () => {
    const { buildApp } = await import('../app.js');
    const app = await buildApp();
    createTestUser({ email: 'change-password@example.test' });

    const login = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: 'change-password@example.test', password: 'PasswordAman#2026' },
    });
    const token = login.json().data.tokens.accessToken;

    const changed = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/change-password',
      headers: authHeader(token),
      payload: {
        currentPassword: 'PasswordAman#2026',
        newPassword: 'PasswordBaru#2026',
      },
    });
    const oldTokenMe = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      headers: authHeader(token),
    });
    const oldPassword = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: 'change-password@example.test', password: 'PasswordAman#2026' },
    });
    const newPassword = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: 'change-password@example.test', password: 'PasswordBaru#2026' },
    });

    expect(changed.statusCode).toBe(200);
    expect(oldTokenMe.statusCode).toBe(401);
    expect(oldPassword.statusCode).toBe(401);
    expect(newPassword.statusCode).toBe(200);
    await app.close();
  });

  it('password reset token hash sekali pakai', async () => {
    const { buildApp } = await import('../app.js');
    const app = await buildApp();
    createTestUser({ email: 'reset@example.test' });

    const requestReset = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/password-reset/request',
      payload: { email: 'reset@example.test' },
    });
    const resetToken = requestReset.json().data.resetToken;

    const confirm = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/password-reset/confirm',
      payload: { token: resetToken, newPassword: 'PasswordReset#2026' },
    });
    const reuse = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/password-reset/confirm',
      payload: { token: resetToken, newPassword: 'PasswordLain#2026' },
    });
    const login = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: 'reset@example.test', password: 'PasswordReset#2026' },
    });

    expect(confirm.statusCode).toBe(200);
    expect(reuse.statusCode).toBe(401);
    expect(login.statusCode).toBe(200);
    expect(db.passwordResetToken[0].tokenHash).not.toBe(resetToken);
    await app.close();
  });
});

describe('Backend Phase 3 Kurikulum dan Perangkat Ajar', () => {
  beforeEach(() => {
    Object.keys(db).forEach((key) => {
      db[key] = [];
    });
    vi.clearAllMocks();
    resetRuntimeEnv();
  });

  const createSchool = async (
    app: TestApp,
    code: string,
    headers: Record<string, string>,
    educationLevel = 'SMK',
  ) =>
    (
      await app.inject({
        method: 'POST',
        url: '/api/v1/schools',
        headers,
        payload: { code, name: `Sekolah ${code}`, educationLevel },
      })
    ).json().data;

  const createTenantUser = (schoolId: string, role = 'SCHOOL_ADMIN', email?: string) => {
    const user = {
      id: randomUUID(),
      email: email ?? `${role.toLowerCase()}.phase3@example.test`,
      passwordHash: hashPassword('PasswordAman#2026'),
      displayName: role,
      status: 'ACTIVE',
      systemRole: 'USER',
      failedLoginAttempts: 0,
      lockedUntil: null,
      passwordChangedAt: null,
      deletedAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    db.user.push(user);
    db.schoolMembership.push({
      id: randomUUID(),
      userId: user.id,
      schoolId,
      role,
      status: 'ACTIVE',
      deletedAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    return user;
  };

  const createBaseData = async (app: TestApp, headers: Record<string, string>) => {
    const activeSchool = await createSchool(app, 'SMK-P3-A', headers);
    const otherSchool = await createSchool(app, 'SMK-P3-B', headers);
    const subject = (
      await app.inject({
        method: 'POST',
        url: `/api/v1/schools/${activeSchool.id}/subjects`,
        headers,
        payload: {
          code: 'INF',
          name: 'Informatika',
          educationLevel: 'SMK',
          category: 'REQUIRED',
          phase: 'E',
        },
      })
    ).json().data;
    const otherSubject = (
      await app.inject({
        method: 'POST',
        url: `/api/v1/schools/${otherSchool.id}/subjects`,
        headers,
        payload: {
          code: 'INF',
          name: 'Informatika',
          educationLevel: 'SMK',
          category: 'REQUIRED',
          phase: 'E',
        },
      })
    ).json().data;
    const classroom = (
      await app.inject({
        method: 'POST',
        url: `/api/v1/schools/${activeSchool.id}/classrooms`,
        headers,
        payload: {
          code: 'X-INF-1',
          name: 'X INF 1',
          grade: 'X',
          phase: 'E',
          educationLevel: 'SMK',
        },
      })
    ).json().data;
    const teacher = (
      await app.inject({
        method: 'POST',
        url: `/api/v1/schools/${activeSchool.id}/teachers`,
        headers,
        payload: { name: 'Guru Informatika', teacherType: 'VOCATIONAL_TEACHER' },
      })
    ).json().data;
    const academicYear = (
      await app.inject({
        method: 'POST',
        url: `/api/v1/schools/${activeSchool.id}/academic-years`,
        headers,
        payload: {
          name: '2026/2027',
          startDate: '2026-07-01',
          endDate: '2027-06-30',
          isActive: true,
        },
      })
    ).json().data;
    const semester = (
      await app.inject({
        method: 'POST',
        url: `/api/v1/schools/${activeSchool.id}/semesters`,
        headers,
        payload: {
          academicYearId: academicYear.id,
          type: 'ODD',
          startDate: '2026-07-01',
          endDate: '2026-12-20',
          isActive: true,
        },
      })
    ).json().data;
    return {
      activeSchool,
      otherSchool,
      subject,
      otherSubject,
      classroom,
      teacher,
      academicYear,
      semester,
    };
  };

  const documentPayload = (
    base: Awaited<ReturnType<typeof createBaseData>>,
    overrides: Row = {},
  ) => ({
    subjectId: base.subject.id,
    classroomId: base.classroom.id,
    teacherId: base.teacher.id,
    academicYearId: base.academicYear.id,
    semesterId: base.semester.id,
    phase: 'E',
    title: `${overrides.documentType ?? 'CP'} Informatika`,
    documentType: 'CP',
    content: { body: 'Konten dokumen' },
    completionPercentage: 20,
    ...overrides,
  });

  const createDocument = async (
    app: TestApp,
    headers: Record<string, string>,
    base: Awaited<ReturnType<typeof createBaseData>>,
    overrides: Row = {},
  ) =>
    (
      await app.inject({
        method: 'POST',
        url: '/api/v1/documents',
        headers,
        payload: documentPayload(base, overrides),
      })
    ).json().data;

  const createWorkflow = async (
    app: TestApp,
    headers: Record<string, string>,
    base: Awaited<ReturnType<typeof createBaseData>>,
  ) => {
    const cp = await createDocument(app, headers, base, {
      documentType: 'CP',
      title: 'CP Informatika',
    });
    const acp = await createDocument(app, headers, base, {
      documentType: 'ACP',
      title: 'ACP Informatika',
      sourceDocumentIds: [cp.id],
    });
    const tp = await createDocument(app, headers, base, {
      documentType: 'TP',
      title: 'TP Informatika',
      sourceDocumentIds: [acp.id],
    });
    const atp = await createDocument(app, headers, base, {
      documentType: 'ATP',
      title: 'ATP Informatika',
      sourceDocumentIds: [tp.id],
    });
    const prota = await createDocument(app, headers, base, {
      documentType: 'PROTA',
      title: 'PROTA Informatika',
      sourceDocumentIds: [atp.id],
      content: { unit: 'Unit 1', tp: ['TP 1'], semester: 'ODD', bulan: 'Juli', alokasiJp: 8 },
    });
    const prosem = await createDocument(app, headers, base, {
      documentType: 'PROSEM',
      title: 'PROSEM Informatika',
      sourceDocumentIds: [prota.id],
      content: {
        bulan: 'Juli',
        minggu: 1,
        materi: 'Dasar',
        tp: ['TP 1'],
        alokasiJp: 4,
        asesmen: 'Formatif',
      },
    });
    const kktp = await createDocument(app, headers, base, {
      documentType: 'KKTP',
      title: 'KKTP Informatika',
      sourceDocumentIds: [tp.id],
      content: {
        tp: ['TP 1'],
        indikator: ['I1'],
        kriteria: ['Tuntas'],
        rubrik: ['Baik'],
        interval: '75-100',
      },
    });
    return { cp, acp, tp, atp, prota, prosem, kktp };
  };

  it('generator kode, uniqueness, dan filter tenant aktif bekerja', async () => {
    const { buildApp } = await import('../app.js');
    const app = await buildApp();
    createTestUser();
    const superHeaders = authHeader(await loginToken(app, 'super.admin@example.test'));
    const base = await createBaseData(app, superHeaders);
    createTenantUser(base.activeSchool.id, 'SCHOOL_ADMIN');
    createTenantUser(base.otherSchool.id, 'SCHOOL_ADMIN', 'other.phase3@example.test');
    const headers = authHeader(
      await loginToken(app, 'school_admin.phase3@example.test', base.activeSchool.id),
    );
    const otherHeaders = authHeader(
      await loginToken(app, 'other.phase3@example.test', base.otherSchool.id),
    );

    const first = await createDocument(app, headers, base, { documentType: 'CP' });
    const second = await createDocument(app, headers, base, {
      documentType: 'CP',
      title: 'CP Informatika 2',
    });
    const ignoredRequestedCode = await app.inject({
      method: 'POST',
      url: '/api/v1/documents',
      headers,
      payload: documentPayload(base, {
        documentType: 'CP',
        code: 'MAPEL-INF-E-99',
        title: 'Requested Code Informatika Ignored',
      }),
    });
    const filtered = await app.inject({
      method: 'GET',
      url: `/api/v1/documents?documentType=CP&subjectId=${base.subject.id}&classroomId=${base.classroom.id}&phase=E&academicYearId=${base.academicYear.id}&semesterId=${base.semester.id}&educationLevel=SMK&search=Informatika`,
      headers,
    });
    const otherTenant = await app.inject({
      method: 'GET',
      url: '/api/v1/documents',
      headers: otherHeaders,
    });

    expect(first.code).toBe('CP-INF-E-01');
    expect(second.code).toBe('CP-INF-E-02');
    expect(ignoredRequestedCode.json().data.code).toBe('CP-INF-E-03');
    expect(first.code).not.toContain('MAPEL');
    expect(ignoredRequestedCode.json().data.code).not.toContain('MAPEL');
    expect(filtered.json().meta.total).toBe(3);
    expect(otherTenant.json().meta.total).toBe(0);
    await app.close();
  });

  it('memvalidasi workflow, relasi UUID internal, ATP multi-TP, dan reorder relation', async () => {
    const { buildApp } = await import('../app.js');
    const app = await buildApp();
    createTestUser();
    const superHeaders = authHeader(await loginToken(app, 'super.admin@example.test'));
    const base = await createBaseData(app, superHeaders);
    createTenantUser(base.activeSchool.id, 'OPERATOR', 'operator.phase3@example.test');
    const headers = authHeader(
      await loginToken(app, 'operator.phase3@example.test', base.activeSchool.id),
    );

    const cp = await createDocument(app, headers, base, { documentType: 'CP' });
    const invalidTp = await app.inject({
      method: 'POST',
      url: '/api/v1/documents',
      headers,
      payload: documentPayload(base, {
        documentType: 'TP',
        title: 'TP Invalid',
        sourceDocumentIds: [cp.id],
      }),
    });
    const acp = await createDocument(app, headers, base, {
      documentType: 'ACP',
      sourceDocumentIds: [cp.id],
    });
    const tpOne = await createDocument(app, headers, base, {
      documentType: 'TP',
      title: 'TP 1',
      sourceDocumentIds: [acp.id],
    });
    const tpTwo = await createDocument(app, headers, base, {
      documentType: 'TP',
      title: 'TP 2',
      sourceDocumentIds: [acp.id],
    });
    const atp = await createDocument(app, headers, base, {
      documentType: 'ATP',
      title: 'ATP Multi TP',
      sourceDocumentIds: [tpOne.id, tpTwo.id],
    });
    const sources = await app.inject({
      method: 'GET',
      url: `/api/v1/documents/${atp.id}/sources`,
      headers,
    });
    const relationId = sources.json().data[0].id;
    const reordered = await app.inject({
      method: 'PATCH',
      url: `/api/v1/documents/${atp.id}/relations/reorder`,
      headers,
      payload: { relations: [{ relationId, sequence: 2 }] },
    });
    const kktp = await createDocument(app, headers, base, {
      documentType: 'KKTP',
      title: 'KKTP TP 1',
      sourceDocumentIds: [tpOne.id],
      content: {
        tp: ['TP 1'],
        indikator: ['I1'],
        kriteria: ['Tuntas'],
        rubrik: ['Baik'],
        interval: '75-100',
      },
    });
    const asesmen = await createDocument(app, headers, base, {
      documentType: 'ASESMEN',
      title: 'Asesmen TP 1',
      sourceDocumentIds: [kktp.id, tpOne.id],
      content: { formatif: ['Kuis'], sumatif: ['Tes'], soal: ['Soal'], kunci: ['Kunci'] },
    });
    const asesmenSources = await app.inject({
      method: 'GET',
      url: `/api/v1/documents/${asesmen.id}/sources`,
      headers,
    });
    const deleteRequiredRelation = await app.inject({
      method: 'DELETE',
      url: `/api/v1/documents/${asesmen.id}/relations/${asesmenSources.json().data[0].id}`,
      headers,
    });

    expect(invalidTp.statusCode).toBe(400);
    expect(sources.json().data).toHaveLength(2);
    expect(sources.json().data[0].sourceDocumentId).toBeTruthy();
    expect(sources.json().data[0].sourceDocumentId).not.toBe(tpOne.code);
    expect(reordered.statusCode).toBe(200);
    expect(deleteRequiredRelation.statusCode).toBe(400);
    expect(db.documentRelation.find((item) => item.id === relationId)?.sequence).toBe(2);
    await app.close();
  });

  it('menjalankan submit review, revision, approval permission, approved read-only, delete parent block, dan restore', async () => {
    const { buildApp } = await import('../app.js');
    const app = await buildApp();
    createTestUser();
    const superHeaders = authHeader(await loginToken(app, 'super.admin@example.test'));
    const base = await createBaseData(app, superHeaders);
    createTenantUser(base.activeSchool.id, 'OPERATOR', 'operator.phase3@example.test');
    createTenantUser(base.activeSchool.id, 'PRINCIPAL', 'principal.phase3@example.test');
    const operatorHeaders = authHeader(
      await loginToken(app, 'operator.phase3@example.test', base.activeSchool.id),
    );
    const principalHeaders = authHeader(
      await loginToken(app, 'principal.phase3@example.test', base.activeSchool.id),
    );
    const workflow = await createWorkflow(app, operatorHeaders, base);

    const submit = await app.inject({
      method: 'POST',
      url: `/api/v1/documents/${workflow.tp.id}/submit-review`,
      headers: operatorHeaders,
      payload: { revision: workflow.tp.revision },
    });
    const operatorApprove = await app.inject({
      method: 'POST',
      url: `/api/v1/documents/${workflow.tp.id}/approve`,
      headers: operatorHeaders,
      payload: { revision: workflow.tp.revision + 1 },
    });
    const revision = await app.inject({
      method: 'POST',
      url: `/api/v1/documents/${workflow.tp.id}/request-revision`,
      headers: principalHeaders,
      payload: { reason: 'Perbaiki tujuan.', revision: workflow.tp.revision + 1 },
    });
    await app.inject({
      method: 'POST',
      url: `/api/v1/documents/${workflow.tp.id}/submit-review`,
      headers: operatorHeaders,
      payload: { revision: workflow.tp.revision + 2 },
    });
    const approved = await app.inject({
      method: 'POST',
      url: `/api/v1/documents/${workflow.tp.id}/approve`,
      headers: principalHeaders,
      payload: { revision: workflow.tp.revision + 3 },
    });
    const readOnly = await app.inject({
      method: 'PATCH',
      url: `/api/v1/documents/${workflow.tp.id}`,
      headers: operatorHeaders,
      payload: { title: 'Tidak Bisa Edit' },
    });
    await createDocument(app, operatorHeaders, base, {
      documentType: 'RPP',
      title: 'RPP Turunan PROSEM',
      sourceDocumentIds: [workflow.prosem.id],
    });
    const deleteParent = await app.inject({
      method: 'DELETE',
      url: `/api/v1/documents/${workflow.prosem.id}`,
      headers: operatorHeaders,
    });
    const draft = await createDocument(app, operatorHeaders, base, {
      documentType: 'CP',
      title: 'CP Soft Delete',
    });
    const deleted = await app.inject({
      method: 'DELETE',
      url: `/api/v1/documents/${draft.id}`,
      headers: operatorHeaders,
    });
    const restored = await app.inject({
      method: 'PATCH',
      url: `/api/v1/documents/${draft.id}/restore`,
      headers: operatorHeaders,
      payload: { revision: draft.revision },
    });

    expect(submit.json().data.status).toBe('REVIEW');
    expect(operatorApprove.statusCode).toBe(403);
    expect(revision.json().data.status).toBe('REVISION');
    expect(approved.json().data.status).toBe('APPROVED');
    expect(approved.json().data.approvedById).toBeTruthy();
    expect(readOnly.statusCode).toBe(409);
    expect(deleteParent.statusCode).toBe(409);
    expect(deleted.json().data.deletedAt).toBeTruthy();
    expect(restored.json().data.deletedAt).toBeNull();
    expect(
      db.documentStatusHistory.filter((item) => item.documentId === workflow.tp.id).length,
    ).toBeGreaterThan(2);
    await app.close();
  });

  it('menolak relasi lintas tenant dan jadwal mengajar bentrok', async () => {
    const { buildApp } = await import('../app.js');
    const app = await buildApp();
    createTestUser();
    const superHeaders = authHeader(await loginToken(app, 'super.admin@example.test'));
    const base = await createBaseData(app, superHeaders);
    createTenantUser(base.activeSchool.id, 'SCHOOL_ADMIN');
    const headers = authHeader(
      await loginToken(app, 'school_admin.phase3@example.test', base.activeSchool.id),
    );
    const cp = await createDocument(app, headers, base, { documentType: 'CP' });
    const crossTenant = await app.inject({
      method: 'POST',
      url: '/api/v1/documents',
      headers,
      payload: documentPayload(base, {
        documentType: 'ACP',
        title: 'ACP Lintas Tenant',
        subjectId: base.otherSubject.id,
        sourceDocumentIds: [cp.id],
      }),
    });
    const firstSchedule = await app.inject({
      method: 'POST',
      url: '/api/v1/documents',
      headers,
      payload: documentPayload(base, {
        documentType: 'JADWAL_MENGAJAR',
        title: 'Jadwal Senin',
        content: { day: 'MONDAY', startTime: '08:00', endTime: '09:30', room: 'LAB-1' },
      }),
    });
    const conflictSchedule = await app.inject({
      method: 'POST',
      url: '/api/v1/documents',
      headers,
      payload: documentPayload(base, {
        documentType: 'JADWAL_MENGAJAR',
        title: 'Jadwal Bentrok',
        content: { day: 'MONDAY', startTime: '09:00', endTime: '10:00', room: 'LAB-1' },
      }),
    });

    expect(crossTenant.statusCode).toBe(400);
    expect(firstSchedule.statusCode).toBe(201);
    expect(conflictSchedule.statusCode).toBe(409);
    await app.close();
  });

  it('menjalankan approval request lanjutan, decision, dan audit approval', async () => {
    const { buildApp } = await import('../app.js');
    const app = await buildApp();
    createTestUser();
    const superHeaders = authHeader(await loginToken(app, 'super.admin@example.test'));
    const base = await createBaseData(app, superHeaders);
    createTenantUser(base.activeSchool.id, 'OPERATOR', 'operator.phase4@example.test');
    createTenantUser(base.activeSchool.id, 'SUPERVISOR', 'supervisor.phase4@example.test');
    const principalUser = createTenantUser(
      base.activeSchool.id,
      'PRINCIPAL',
      'principal.phase4@example.test',
    );
    const operatorHeaders = authHeader(
      await loginToken(app, 'operator.phase4@example.test', base.activeSchool.id),
    );
    const supervisorHeaders = authHeader(
      await loginToken(app, 'supervisor.phase4@example.test', base.activeSchool.id),
    );
    const principalHeaders = authHeader(
      await loginToken(app, 'principal.phase4@example.test', base.activeSchool.id),
    );
    const document = await createDocument(app, operatorHeaders, base, {
      documentType: 'CP',
      title: 'CP Approval Phase 4',
    });

    const requested = await app.inject({
      method: 'POST',
      url: `/api/v1/documents/${document.id}/approval-requests`,
      headers: operatorHeaders,
      payload: {
        assignedToId: principalUser.id,
        message: 'Mohon approval.',
        revision: document.revision,
      },
    });
    const approvalId = requested.json().data.id;
    const supervisorApprove = await app.inject({
      method: 'POST',
      url: `/api/v1/approval-requests/${approvalId}/approve`,
      headers: supervisorHeaders,
      payload: { decisionNote: 'Tidak boleh approve.', revision: document.revision + 1 },
    });
    const revision = await app.inject({
      method: 'POST',
      url: `/api/v1/approval-requests/${approvalId}/request-revision`,
      headers: supervisorHeaders,
      payload: { decisionNote: 'Perlu revisi.', revision: document.revision + 1 },
    });
    const secondRequest = await app.inject({
      method: 'POST',
      url: `/api/v1/documents/${document.id}/approval-requests`,
      headers: operatorHeaders,
      payload: {
        assignedToId: principalUser.id,
        message: 'Revisi selesai.',
        revision: document.revision + 2,
      },
    });
    const approved = await app.inject({
      method: 'POST',
      url: `/api/v1/approval-requests/${secondRequest.json().data.id}/approve`,
      headers: principalHeaders,
      payload: { decisionNote: 'Disetujui.', revision: document.revision + 3 },
    });
    const audit = await app.inject({
      method: 'GET',
      url: '/api/v1/audit-logs?action=APPROVE',
      headers: principalHeaders,
    });

    expect(requested.statusCode).toBe(201);
    expect(db.curriculumDocument.find((item) => item.id === document.id)?.status).toBe('APPROVED');
    expect(supervisorApprove.statusCode).toBe(403);
    expect(revision.statusCode).toBe(201);
    expect(revision.json().data.status).toBe('REVISION_REQUESTED');
    expect(approved.statusCode).toBe(201);
    expect(audit.json().meta.total).toBe(1);
    await app.close();
  });

  it('mendukung versioning, file metadata, export, audit log, dan isolasi tenant export', async () => {
    const { buildApp } = await import('../app.js');
    const app = await buildApp();
    createTestUser();
    const superHeaders = authHeader(await loginToken(app, 'super.admin@example.test'));
    const base = await createBaseData(app, superHeaders);
    createTenantUser(base.activeSchool.id, 'SCHOOL_ADMIN', 'admin.phase4@example.test');
    createTenantUser(base.otherSchool.id, 'SCHOOL_ADMIN', 'other.phase4@example.test');
    const headers = authHeader(
      await loginToken(app, 'admin.phase4@example.test', base.activeSchool.id),
    );
    const otherHeaders = authHeader(
      await loginToken(app, 'other.phase4@example.test', base.otherSchool.id),
    );
    const document = await createDocument(app, headers, base, {
      documentType: 'CP',
      title: 'CP Version Phase 4',
      content: { body: 'Versi awal' },
    });

    const version = await app.inject({
      method: 'POST',
      url: `/api/v1/documents/${document.id}/versions`,
      headers,
      payload: { changeSummary: 'Baseline.' },
    });
    await app.inject({
      method: 'PATCH',
      url: `/api/v1/documents/${document.id}`,
      headers,
      payload: {
        revision: document.revision,
        title: 'CP Diubah',
        content: { body: 'Versi berubah' },
      },
    });
    const restored = await app.inject({
      method: 'POST',
      url: `/api/v1/documents/${document.id}/versions/${version.json().data.id}/restore`,
      headers,
      payload: { revision: document.revision + 1 },
    });
    const file = await app.inject({
      method: 'POST',
      url: `/api/v1/documents/${document.id}/attachments`,
      headers,
      payload: {
        originalName: 'cp-version.pdf',
        mimeType: 'application/pdf',
        category: 'SUPPORTING_DOCUMENT',
        contentBase64: Buffer.from('%PDF-1.4 test').toString('base64'),
      },
    });
    const duplicateFile = await app.inject({
      method: 'POST',
      url: `/api/v1/documents/${document.id}/attachments`,
      headers,
      payload: {
        originalName: '../cp-version.pdf',
        mimeType: 'application/pdf',
        category: 'SUPPORTING_DOCUMENT',
        contentBase64: Buffer.from('%PDF-1.4 test').toString('base64'),
      },
    });
    const files = await app.inject({
      method: 'GET',
      url: `/api/v1/documents/${document.id}/attachments`,
      headers,
    });
    const deletedFile = await app.inject({
      method: 'DELETE',
      url: `/api/v1/attachments/${file.json().data.id}`,
      headers,
    });
    const exported = await app.inject({
      method: 'POST',
      url: `/api/v1/documents/${document.id}/exports`,
      headers,
      payload: { format: 'JSON' },
    });
    const exportDetail = await app.inject({
      method: 'GET',
      url: `/api/v1/exports/${exported.json().data.id}`,
      headers,
    });
    const crossTenantExport = await app.inject({
      method: 'GET',
      url: `/api/v1/exports/${exported.json().data.id}`,
      headers: otherHeaders,
    });
    const audit = await app.inject({
      method: 'GET',
      url: '/api/v1/audit-logs?entityType=ExportJob',
      headers,
    });

    expect(version.statusCode).toBe(201);
    expect(version.json().data.versionNumber).toBe(1);
    expect(restored.json().data.title).toBe('CP Version Phase 4');
    expect(file.statusCode).toBe(201);
    expect(duplicateFile.statusCode).toBe(400);
    expect(files.json().data).toHaveLength(1);
    expect(deletedFile.json().data.deletedAt).toBeTruthy();
    expect(exported.statusCode).toBe(201);
    expect(exportDetail.json().data.status).toBe('COMPLETED');
    expect(crossTenantExport.statusCode).toBe(404);
    expect(audit.json().meta.total).toBe(1);
    await app.close();
  });

  it('menguji acceptance Phase 4 untuk locking, comment, attachment, approval, export, dan audit aman', async () => {
    const { buildApp } = await import('../app.js');
    const app = await buildApp();
    createTestUser();
    const superHeaders = authHeader(await loginToken(app, 'super.admin@example.test'));
    const base = await createBaseData(app, superHeaders);
    createTenantUser(base.activeSchool.id, 'SCHOOL_ADMIN', 'admin.phase4.accept@example.test');
    const principalUser = createTenantUser(
      base.activeSchool.id,
      'PRINCIPAL',
      'principal.phase4.accept@example.test',
    );
    const teacherUser = createTenantUser(
      base.activeSchool.id,
      'TEACHER',
      'teacher.phase4.accept@example.test',
    );
    const supervisorUser = createTenantUser(
      base.activeSchool.id,
      'SUPERVISOR',
      'supervisor.phase4.accept@example.test',
    );
    const guestUser = createTenantUser(
      base.activeSchool.id,
      'GUEST',
      'guest.phase4.accept@example.test',
    );
    createTenantUser(base.otherSchool.id, 'SCHOOL_ADMIN', 'other.phase4.accept@example.test');
    const adminHeaders = authHeader(
      await loginToken(app, 'admin.phase4.accept@example.test', base.activeSchool.id),
    );
    const teacherHeaders = authHeader(
      await loginToken(app, teacherUser.email, base.activeSchool.id),
    );
    const supervisorHeaders = authHeader(
      await loginToken(app, supervisorUser.email, base.activeSchool.id),
    );
    const otherHeaders = authHeader(
      await loginToken(app, 'other.phase4.accept@example.test', base.otherSchool.id),
    );
    const document = await createDocument(app, adminHeaders, base, {
      documentType: 'CP',
      title: 'CP Acceptance Phase 4',
      content: { body: 'Awal' },
    });

    const baseline = await app.inject({
      method: 'POST',
      url: `/api/v1/documents/${document.id}/versions`,
      headers: adminHeaders,
      payload: { changeSummary: 'Baseline' },
    });
    const updated = await app.inject({
      method: 'PATCH',
      url: `/api/v1/documents/${document.id}`,
      headers: adminHeaders,
      payload: { revision: document.revision, title: 'CP Acceptance Updated' },
    });
    const stale = await app.inject({
      method: 'PATCH',
      url: `/api/v1/documents/${document.id}`,
      headers: adminHeaders,
      payload: { revision: document.revision, title: 'CP Stale' },
    });
    const versions = await app.inject({
      method: 'GET',
      url: `/api/v1/documents/${document.id}/versions`,
      headers: adminHeaders,
    });
    const compare = await app.inject({
      method: 'GET',
      url: `/api/v1/documents/${document.id}/versions/compare?fromVersionId=${
        baseline.json().data.id
      }&toVersionId=${versions.json().data[0].id}`,
      headers: adminHeaders,
    });
    const restoredVersion = await app.inject({
      method: 'POST',
      url: `/api/v1/documents/${document.id}/versions/${baseline.json().data.id}/restore`,
      headers: adminHeaders,
      payload: { revision: updated.json().data.revision },
    });
    const versionCountAfterRestore = db.documentVersion.filter(
      (item) => item.documentId === document.id,
    ).length;
    const rollbackAuditBeforeStaleRestore = db.auditLog.length;
    const staleRestore = await app.inject({
      method: 'POST',
      url: `/api/v1/documents/${document.id}/versions/${baseline.json().data.id}/restore`,
      headers: adminHeaders,
      payload: { revision: updated.json().data.revision },
    });
    const rollbackAuditAfterStaleRestore = db.auditLog.length;

    const comment = await app.inject({
      method: 'POST',
      url: `/api/v1/documents/${document.id}/comments`,
      headers: teacherHeaders,
      payload: { content: 'Perlu review bagian tujuan.', sectionKey: 'content.body' },
    });
    const reply = await app.inject({
      method: 'POST',
      url: `/api/v1/documents/${document.id}/comments`,
      headers: supervisorHeaders,
      payload: { parentId: comment.json().data.id, content: 'Siap direview.' },
    });
    const unauthorizedEdit = await app.inject({
      method: 'PATCH',
      url: `/api/v1/documents/${document.id}/comments/${comment.json().data.id}`,
      headers: supervisorHeaders,
      payload: { content: 'Edit paksa' },
    });
    const resolved = await app.inject({
      method: 'POST',
      url: `/api/v1/documents/${document.id}/comments/${comment.json().data.id}/resolve`,
      headers: supervisorHeaders,
    });
    const reopened = await app.inject({
      method: 'POST',
      url: `/api/v1/documents/${document.id}/comments/${comment.json().data.id}/reopen`,
      headers: supervisorHeaders,
    });
    const deletedComment = await app.inject({
      method: 'DELETE',
      url: `/api/v1/documents/${document.id}/comments/${reply.json().data.id}`,
      headers: supervisorHeaders,
    });
    const listedComments = await app.inject({
      method: 'GET',
      url: `/api/v1/documents/${document.id}/comments`,
      headers: adminHeaders,
    });
    const crossTenantComments = await app.inject({
      method: 'GET',
      url: `/api/v1/documents/${document.id}/comments`,
      headers: otherHeaders,
    });

    const invalidMime = await app.inject({
      method: 'POST',
      url: `/api/v1/documents/${document.id}/attachments`,
      headers: adminHeaders,
      payload: {
        originalName: 'notes.txt',
        mimeType: 'text/plain',
        contentBase64: Buffer.from('text').toString('base64'),
      },
    });
    const tooLarge = await app.inject({
      method: 'POST',
      url: `/api/v1/documents/${document.id}/attachments`,
      headers: adminHeaders,
      payload: {
        originalName: 'large.pdf',
        mimeType: 'application/pdf',
        contentBase64: Buffer.alloc(11 * 1024 * 1024, 1).toString('base64'),
      },
    });
    const attachment = await app.inject({
      method: 'POST',
      url: `/api/v1/documents/${document.id}/attachments`,
      headers: adminHeaders,
      payload: {
        originalName: 'support.pdf',
        mimeType: 'application/pdf',
        category: 'REFERENCE',
        contentBase64: Buffer.from('%PDF-1.4 attachment').toString('base64'),
      },
    });
    const fakeMime = await app.inject({
      method: 'POST',
      url: `/api/v1/documents/${document.id}/attachments`,
      headers: adminHeaders,
      payload: {
        originalName: 'fake.pdf',
        mimeType: 'application/pdf',
        category: 'REFERENCE',
        contentBase64: Buffer.from('not a pdf').toString('base64'),
      },
    });
    const traversal = await app.inject({
      method: 'POST',
      url: `/api/v1/documents/${document.id}/attachments`,
      headers: adminHeaders,
      payload: {
        originalName: '..%2Fsecret.pdf',
        mimeType: 'application/pdf',
        category: 'REFERENCE',
        contentBase64: Buffer.from('%PDF-1.4 attachment').toString('base64'),
      },
    });
    const download = await app.inject({
      method: 'GET',
      url: `/api/v1/attachments/${attachment.json().data.id}/download`,
      headers: adminHeaders,
    });
    const deletedAttachment = await app.inject({
      method: 'DELETE',
      url: `/api/v1/attachments/${attachment.json().data.id}`,
      headers: adminHeaders,
    });
    const downloadDeleted = await app.inject({
      method: 'GET',
      url: `/api/v1/attachments/${attachment.json().data.id}/download`,
      headers: adminHeaders,
    });
    const restoredAttachment = await app.inject({
      method: 'PATCH',
      url: `/api/v1/attachments/${attachment.json().data.id}/restore`,
      headers: adminHeaders,
    });
    const downloadRestored = await app.inject({
      method: 'GET',
      url: `/api/v1/attachments/${attachment.json().data.id}/download`,
      headers: adminHeaders,
    });
    const crossTenantAttachment = await app.inject({
      method: 'GET',
      url: `/api/v1/attachments/${attachment.json().data.id}`,
      headers: otherHeaders,
    });

    const invalidApprover = await app.inject({
      method: 'POST',
      url: `/api/v1/documents/${document.id}/approval-requests`,
      headers: adminHeaders,
      payload: {
        assignedToId: guestUser.id,
        message: 'Guest tidak boleh approve.',
        revision: restoredVersion.json().data.revision,
      },
    });
    const approval = await app.inject({
      method: 'POST',
      url: `/api/v1/documents/${document.id}/approval-requests`,
      headers: adminHeaders,
      payload: {
        assignedToId: principalUser.id,
        message: 'Mohon approval.',
        revision: restoredVersion.json().data.revision,
      },
    });
    const duplicateApproval = await app.inject({
      method: 'POST',
      url: `/api/v1/documents/${document.id}/approval-requests`,
      headers: adminHeaders,
      payload: {
        assignedToId: principalUser.id,
        message: 'Duplikat.',
        revision: restoredVersion.json().data.revision + 1,
      },
    });
    const concurrentApproval = await Promise.all([
      app.inject({
        method: 'POST',
        url: `/api/v1/documents/${document.id}/approval-requests`,
        headers: adminHeaders,
        payload: {
          assignedToId: principalUser.id,
          message: 'Concurrent A.',
          revision: restoredVersion.json().data.revision + 1,
        },
      }),
      app.inject({
        method: 'POST',
        url: `/api/v1/documents/${document.id}/approval-requests`,
        headers: adminHeaders,
        payload: {
          assignedToId: principalUser.id,
          message: 'Concurrent B.',
          revision: restoredVersion.json().data.revision + 1,
        },
      }),
    ]);
    const approvalList = await app.inject({
      method: 'GET',
      url: '/api/v1/approval-requests?status=PENDING',
      headers: supervisorHeaders,
    });
    const approvalDetail = await app.inject({
      method: 'GET',
      url: `/api/v1/approval-requests/${approval.json().data.id}`,
      headers: supervisorHeaders,
    });
    const cancelled = await app.inject({
      method: 'POST',
      url: `/api/v1/approval-requests/${approval.json().data.id}/cancel`,
      headers: adminHeaders,
      payload: { reason: 'Dibatalkan requester.' },
    });
    const rollbackHistoryBefore = db.documentStatusHistory.length;
    const rollbackAuditBefore = db.auditLog.length;
    const staleStatus = await app.inject({
      method: 'POST',
      url: `/api/v1/documents/${document.id}/approve`,
      headers: adminHeaders,
      payload: { revision: restoredVersion.json().data.revision, reason: 'Stale approval.' },
    });
    const rollbackHistoryAfterStaleStatus = db.documentStatusHistory.length;
    const rollbackAuditAfterStaleStatus = db.auditLog.length;

    const jsonExport = await app.inject({
      method: 'POST',
      url: `/api/v1/documents/${document.id}/exports`,
      headers: adminHeaders,
      payload: { format: 'JSON' },
    });
    const docxExport = await app.inject({
      method: 'POST',
      url: `/api/v1/documents/${document.id}/exports`,
      headers: adminHeaders,
      payload: { format: 'DOCX' },
    });
    const pdfExport = await app.inject({
      method: 'POST',
      url: `/api/v1/documents/${document.id}/exports`,
      headers: adminHeaders,
      payload: { format: 'PDF' },
    });
    const exportDownload = await app.inject({
      method: 'GET',
      url: `/api/v1/exports/${jsonExport.json().data.id}/download`,
      headers: adminHeaders,
    });
    const docxDownload = await app.inject({
      method: 'GET',
      url: `/api/v1/exports/${docxExport.json().data.id}/download`,
      headers: adminHeaders,
    });
    const pdfDownload = await app.inject({
      method: 'GET',
      url: `/api/v1/exports/${pdfExport.json().data.id}/download`,
      headers: adminHeaders,
    });
    const queuedExport = mockPrisma.exportJob.create({
      data: {
        schoolId: base.activeSchool.id,
        documentId: document.id,
        requestedById: teacherUser.id,
        format: 'JSON',
        status: 'QUEUED',
      },
    });
    const notReadyDownload = await app.inject({
      method: 'GET',
      url: `/api/v1/exports/${(await queuedExport).id}/download`,
      headers: adminHeaders,
    });
    const failedExport = await mockPrisma.exportJob.create({
      data: {
        schoolId: base.activeSchool.id,
        documentId: document.id,
        requestedById: teacherUser.id,
        format: 'JSON',
        status: 'FAILED',
        errorMessage: 'Internal renderer stack hidden',
      },
    });
    const failedDownload = await app.inject({
      method: 'GET',
      url: `/api/v1/exports/${failedExport.id}/download`,
      headers: adminHeaders,
    });
    const expiredExport = await mockPrisma.exportJob.create({
      data: {
        schoolId: base.activeSchool.id,
        documentId: document.id,
        requestedById: teacherUser.id,
        format: 'JSON',
        status: 'COMPLETED',
        fileAttachmentId: jsonExport.json().data.fileAttachmentId,
        expiresAt: new Date(Date.now() - 1000),
      },
    });
    const expiredDownload = await app.inject({
      method: 'GET',
      url: `/api/v1/exports/${expiredExport.id}/download`,
      headers: adminHeaders,
    });
    const crossTenantExport = await app.inject({
      method: 'GET',
      url: `/api/v1/exports/${jsonExport.json().data.id}`,
      headers: otherHeaders,
    });
    const audit = await app.inject({
      method: 'GET',
      url: '/api/v1/audit-logs',
      headers: adminHeaders,
    });
    const auditText = JSON.stringify(audit.json().data);

    expect(updated.statusCode).toBe(200);
    expect(updated.json().data.revision).toBe(2);
    expect(stale.statusCode).toBe(409);
    expect(restoredVersion.statusCode).toBe(200);
    expect(versionCountAfterRestore).toBeGreaterThanOrEqual(2);
    expect(staleRestore.statusCode).toBe(409);
    expect(rollbackAuditAfterStaleRestore).toBe(rollbackAuditBeforeStaleRestore);
    expect(compare.statusCode).toBe(200);
    expect(comment.statusCode).toBe(201);
    expect(reply.statusCode).toBe(201);
    expect(unauthorizedEdit.statusCode).toBe(403);
    expect(resolved.json().data.isResolved).toBe(true);
    expect(reopened.json().data.isResolved).toBe(false);
    expect(deletedComment.json().data.deletedAt).toBeTruthy();
    expect(listedComments.json().data.some((item: Row) => item.id === reply.json().data.id)).toBe(
      false,
    );
    expect(crossTenantComments.statusCode).toBe(404);
    expect(invalidMime.statusCode).toBe(415);
    expect(tooLarge.statusCode).toBe(413);
    expect(fakeMime.statusCode).toBe(415);
    expect(traversal.statusCode).toBe(400);
    expect(attachment.json().data.storageKey).not.toContain('support.pdf');
    expect(attachment.json().data.checksum).toMatch(/^[a-f0-9]{64}$/);
    expect(download.statusCode).toBe(200);
    expect(download.headers['content-disposition']).toContain('support.pdf');
    expect(download.headers['content-length']).toBe(String(download.rawPayload.length));
    expect(deletedAttachment.json().data.deletedAt).toBeTruthy();
    expect(downloadDeleted.statusCode).toBe(404);
    expect(restoredAttachment.json().data.deletedAt).toBeNull();
    expect(downloadRestored.statusCode).toBe(200);
    expect(crossTenantAttachment.statusCode).toBe(404);
    expect(invalidApprover.statusCode).toBe(403);
    expect(approval.statusCode).toBe(201);
    expect(duplicateApproval.statusCode).toBe(409);
    expect(concurrentApproval.every((response) => response.statusCode === 409)).toBe(true);
    expect(approvalList.json().meta.total).toBeGreaterThan(0);
    expect(approvalDetail.json().data.id).toBe(approval.json().data.id);
    expect(cancelled.json().data.status).toBe('CANCELLED');
    expect(staleStatus.statusCode).toBe(409);
    expect(rollbackHistoryAfterStaleStatus).toBe(rollbackHistoryBefore);
    expect(rollbackAuditAfterStaleStatus).toBe(rollbackAuditBefore);
    expect(jsonExport.statusCode).toBe(201);
    expect(docxExport.statusCode).toBe(201);
    expect(pdfExport.statusCode).toBe(201);
    expect(exportDownload.statusCode).toBe(200);
    expect(exportDownload.headers['content-disposition']).toContain('.json');
    expect(exportDownload.headers['content-length']).toBe(String(exportDownload.rawPayload.length));
    expect(JSON.parse(exportDownload.body).document.id).toBe(document.id);
    expect(docxDownload.rawPayload.subarray(0, 4).toString('binary')).toBe('PK\u0003\u0004');
    expect(docxDownload.rawPayload.includes(Buffer.from('[Content_Types].xml'))).toBe(true);
    expect(pdfDownload.rawPayload.subarray(0, 5).toString()).toBe('%PDF-');
    expect(notReadyDownload.statusCode).toBe(409);
    expect(failedDownload.statusCode).toBe(500);
    expect(failedDownload.json().error.message).not.toMatch(/stack|renderer/i);
    expect(expiredDownload.statusCode).toBe(409);
    expect(crossTenantExport.statusCode).toBe(404);
    expect(auditText).not.toMatch(/password|token|secret|contentBase64/i);
    await app.close();
  }, 15000);

  const phase5Features = {
    AI_GENERATION: true,
    EXPORT_PDF: true,
    EXPORT_DOCX: true,
    APPROVAL: true,
    AUDIT_LOG: true,
    MULTI_SCHOOL: true,
    ADVANCED_REPORTS: true,
    FILE_UPLOAD: true,
    PRIORITY_SUPPORT: false,
  };

  const webhookSignature = (payload: Row) => {
    const raw = JSON.stringify(payload);
    return createHash('sha256')
      .update(`dev-payment-webhook-secret-change-before-production:${raw}`)
      .digest('hex');
  };

  const createPhase5Plan = async (
    app: TestApp,
    headers: Record<string, string>,
    overrides: Row = {},
  ) =>
    (
      await app.inject({
        method: 'POST',
        url: '/api/v1/subscription-plans',
        headers,
        payload: {
          code: overrides.code ?? `P5_${randomUUID().slice(0, 8).toUpperCase()}`,
          name: overrides.name ?? 'Phase 5 Plan',
          price: overrides.price ?? 100000,
          billingInterval: 'MONTHLY',
          currency: 'IDR',
          maxUsers: overrides.maxUsers ?? 10,
          maxSchools: overrides.maxSchools ?? 1,
          aiUnits: overrides.aiUnits ?? 10,
          storageBytes: overrides.storageBytes ?? 1024 * 1024,
          features: overrides.features ?? phase5Features,
          isActive: true,
        },
      })
    ).json().data;

  const activatePlan = async (
    app: TestApp,
    headers: Record<string, string>,
    planId: string,
    provider = 'MOCK',
  ) => {
    const checkout = await app.inject({
      method: 'POST',
      url: '/api/v1/subscription/checkout',
      headers,
      payload: { planId, provider },
    });
    const confirmed = await app.inject({
      method: 'POST',
      url: `/api/v1/payments/${checkout.json().data.id}/mock-confirm`,
      headers,
    });
    return { checkout, confirmed };
  };

  it('Phase 5 AI Edu: mock sukses, idempotency, tenant isolation, apply, dan approved document aman', async () => {
    const { buildApp } = await import('../app.js');
    const app = await buildApp();
    createTestUser();
    const superHeaders = authHeader(await loginToken(app, 'super.admin@example.test'));
    const base = await createBaseData(app, superHeaders);
    createTenantUser(base.activeSchool.id, 'SCHOOL_ADMIN', 'admin.phase5@example.test');
    createTenantUser(base.otherSchool.id, 'SCHOOL_ADMIN', 'other.phase5@example.test');
    const adminHeaders = authHeader(
      await loginToken(app, 'admin.phase5@example.test', base.activeSchool.id),
    );
    const otherHeaders = authHeader(
      await loginToken(app, 'other.phase5@example.test', base.otherSchool.id),
    );
    const plan = await createPhase5Plan(app, superHeaders, { aiUnits: 20 });
    await activatePlan(app, adminHeaders, plan.id);
    const document = await createDocument(app, adminHeaders, base, {
      documentType: 'CP',
      title: 'CP AI Phase 5',
    });

    const defaultFree = await app.inject({
      method: 'GET',
      url: '/api/v1/subscription',
      headers: adminHeaders,
    });
    const template = await app.inject({
      method: 'POST',
      url: '/api/v1/ai/prompt-templates',
      headers: superHeaders,
      payload: {
        code: 'DEFAULT_GENERATE_CP_TEST',
        name: 'Default CP Test',
        feature: 'GENERATE_CP',
        version: 1,
        systemPrompt: 'Anda adalah AI kurikulum RetraLabs Edu.',
        userPromptTemplate: 'Buat CP untuk input tenant aktif.',
        outputSchema: { type: 'object' },
        isActive: true,
      },
    });
    const generation = await app.inject({
      method: 'POST',
      url: '/api/v1/ai/generations',
      headers: adminHeaders,
      payload: {
        schoolId: base.otherSchool.id,
        feature: 'GENERATE_CP',
        documentId: document.id,
        promptTemplateId: template.json().data.id,
        idempotencyKey: 'idem-generate-cp-001',
        input: { title: 'CP Informatika Fase E' },
      },
    });
    const duplicate = await app.inject({
      method: 'POST',
      url: '/api/v1/ai/generations',
      headers: adminHeaders,
      payload: {
        feature: 'GENERATE_CP',
        documentId: document.id,
        idempotencyKey: 'idem-generate-cp-001',
        input: { title: 'CP Informatika Fase E' },
      },
    });
    const crossTenantJob = await app.inject({
      method: 'GET',
      url: `/api/v1/ai/generations/${generation.json().data.id}`,
      headers: otherHeaders,
    });
    const apply = await app.inject({
      method: 'POST',
      url: `/api/v1/ai/generations/${generation.json().data.id}/apply`,
      headers: adminHeaders,
      payload: { revision: document.revision },
    });
    await mockPrisma.curriculumDocument.update({
      where: { id: document.id },
      data: { status: 'APPROVED' },
    });
    const improveApproved = await app.inject({
      method: 'POST',
      url: '/api/v1/ai/generations',
      headers: adminHeaders,
      payload: {
        feature: 'IMPROVE_DOCUMENT',
        documentId: document.id,
        idempotencyKey: 'idem-improve-approved-001',
        input: { instruction: 'Perbaiki bahasa.' },
      },
    });
    const applyApproved = await app.inject({
      method: 'POST',
      url: `/api/v1/ai/generations/${improveApproved.json().data.id}/apply`,
      headers: adminHeaders,
      payload: { revision: apply.json().data.document.revision },
    });
    const usage = await app.inject({
      method: 'GET',
      url: '/api/v1/usage?category=AI',
      headers: adminHeaders,
    });
    const notifications = await app.inject({
      method: 'GET',
      url: '/api/v1/notifications',
      headers: adminHeaders,
    });

    expect(defaultFree.statusCode).toBe(200);
    expect(template.statusCode).toBe(201);
    expect(generation.statusCode).toBe(201);
    expect(generation.json().data.requestType).toBe('GENERATE_CP');
    expect(generation.json().data.status).toBe('COMPLETED');
    expect(duplicate.json().data.id).toBe(generation.json().data.id);
    expect(crossTenantJob.statusCode).toBe(404);
    expect(apply.statusCode).toBe(200);
    expect(apply.json().data.document.revision).toBe(document.revision + 1);
    expect(improveApproved.statusCode).toBe(201);
    expect(applyApproved.statusCode).toBe(409);
    expect(usage.json().meta.total).toBe(2);
    expect(notifications.json().meta.total).toBeGreaterThan(0);
    await app.close();
  }, 15000);

  it('Phase 5 AI provider failure, timeout, invalid structured response, input besar, quota, dan no debit saat gagal', async () => {
    const { buildApp } = await import('../app.js');
    const app = await buildApp();
    createTestUser();
    const superHeaders = authHeader(await loginToken(app, 'super.admin@example.test'));
    const base = await createBaseData(app, superHeaders);
    createTenantUser(base.activeSchool.id, 'SCHOOL_ADMIN', 'admin.phase5.ai-errors@example.test');
    const adminHeaders = authHeader(
      await loginToken(app, 'admin.phase5.ai-errors@example.test', base.activeSchool.id),
    );
    const plan = await createPhase5Plan(app, superHeaders, { aiUnits: 1 });
    await activatePlan(app, adminHeaders, plan.id);

    const failure = await app.inject({
      method: 'POST',
      url: '/api/v1/ai/generations',
      headers: adminHeaders,
      payload: {
        feature: 'GENERATE_TP',
        idempotencyKey: 'idem-provider-failure',
        input: { mockBehavior: 'failure' },
      },
    });
    const timeout = await app.inject({
      method: 'POST',
      url: '/api/v1/ai/generations',
      headers: adminHeaders,
      payload: {
        feature: 'GENERATE_TP',
        idempotencyKey: 'idem-provider-timeout',
        input: { mockBehavior: 'timeout' },
      },
    });
    const invalid = await app.inject({
      method: 'POST',
      url: '/api/v1/ai/generations',
      headers: adminHeaders,
      payload: {
        feature: 'GENERATE_TP',
        idempotencyKey: 'idem-provider-invalid',
        input: { mockBehavior: 'invalid_structured_response' },
      },
    });
    const tooLarge = await app.inject({
      method: 'POST',
      url: '/api/v1/ai/generations',
      headers: adminHeaders,
      payload: {
        feature: 'GENERATE_TP',
        idempotencyKey: 'idem-large-input',
        input: { text: 'x'.repeat(110_000) },
      },
    });
    const successAi = await app.inject({
      method: 'POST',
      url: '/api/v1/ai/generations',
      headers: adminHeaders,
      payload: {
        feature: 'GENERATE_TP',
        idempotencyKey: 'idem-provider-success',
        input: { title: 'TP 1' },
      },
    });
    const exhausted = await app.inject({
      method: 'POST',
      url: '/api/v1/ai/generations',
      headers: adminHeaders,
      payload: {
        feature: 'GENERATE_TP',
        idempotencyKey: 'idem-provider-exhausted',
        input: { title: 'TP 2' },
      },
    });

    const storedAiText = JSON.stringify(db.aiGenerationJob);
    expect(failure.statusCode).toBe(503);
    expect(timeout.statusCode).toBe(504);
    expect(invalid.statusCode).toBe(502);
    expect(tooLarge.statusCode).toBe(400);
    expect(successAi.statusCode).toBe(201);
    expect(exhausted.statusCode).toBe(429);
    expect(exhausted.json().error.code).toBe('AI_QUOTA_EXCEEDED');
    expect(db.usageLedger.filter((item) => item.category === 'AI')).toHaveLength(1);
    expect(storedAiText).not.toMatch(/contentBase64/);
    await app.close();
  }, 15000);

  it('Phase 5 subscription/payment: Decimal amount, webhook signature, duplicate idempotent, change, cancel, reactivate, history', async () => {
    const { buildApp } = await import('../app.js');
    const app = await buildApp();
    createTestUser();
    const superHeaders = authHeader(await loginToken(app, 'super.admin@example.test'));
    const base = await createBaseData(app, superHeaders);
    createTenantUser(base.activeSchool.id, 'SCHOOL_ADMIN', 'admin.phase5.pay@example.test');
    const adminHeaders = authHeader(
      await loginToken(app, 'admin.phase5.pay@example.test', base.activeSchool.id),
    );
    const plan = await createPhase5Plan(app, superHeaders, {
      code: 'P5_DECIMAL',
      price: 123456.78,
      aiUnits: 20,
    });
    const checkout = await app.inject({
      method: 'POST',
      url: '/api/v1/subscription/checkout',
      headers: adminHeaders,
      payload: { planId: plan.id, provider: 'MOCK' },
    });
    const payment = checkout.json().data;
    const webhookPayload = {
      eventId: 'evt-paid-001',
      type: 'payment.paid',
      invoiceNumber: payment.invoiceNumber,
      amount: 123456.78,
      currency: 'IDR',
      metadata: { credential: 'must-not-store' },
    };
    const invalidWebhook = await app.inject({
      method: 'POST',
      url: '/api/v1/webhooks/payments/mock',
      headers: { 'x-payment-signature': 'bad-signature' },
      payload: webhookPayload,
    });
    const paidWebhook = await app.inject({
      method: 'POST',
      url: '/api/v1/webhooks/payments/mock',
      headers: { 'x-payment-signature': webhookSignature(webhookPayload) },
      payload: webhookPayload,
    });
    const duplicateWebhook = await app.inject({
      method: 'POST',
      url: '/api/v1/webhooks/payments/mock',
      headers: { 'x-payment-signature': webhookSignature(webhookPayload) },
      payload: webhookPayload,
    });
    const secondPlan = await createPhase5Plan(app, superHeaders, {
      code: 'P5_CHANGE',
      price: 200000,
    });
    const changePlan = await app.inject({
      method: 'POST',
      url: '/api/v1/subscription/change-plan',
      headers: adminHeaders,
      payload: { planId: secondPlan.id },
    });
    const cancel = await app.inject({
      method: 'POST',
      url: '/api/v1/subscription/cancel',
      headers: adminHeaders,
      payload: { reason: 'Acceptance test' },
    });
    const reactivate = await app.inject({
      method: 'POST',
      url: '/api/v1/subscription/reactivate',
      headers: adminHeaders,
    });
    const history = await app.inject({
      method: 'GET',
      url: '/api/v1/subscription/history',
      headers: adminHeaders,
    });
    const paymentDetail = await app.inject({
      method: 'GET',
      url: `/api/v1/payments/${payment.id}`,
      headers: adminHeaders,
    });
    const auditText = JSON.stringify(db.auditLog);
    const eventText = JSON.stringify(db.paymentWebhookEvent);

    expect(checkout.statusCode).toBe(201);
    expect(Number(payment.amount)).toBe(123456.78);
    expect(payment.amountCents).toBe(12345678);
    expect(invalidWebhook.statusCode).toBe(401);
    expect(paidWebhook.statusCode).toBe(200);
    expect(duplicateWebhook.json().data.duplicate).toBe(true);
    expect(db.schoolSubscription.filter((item) => item.status === 'ACTIVE')).toHaveLength(1);
    expect(changePlan.statusCode).toBe(200);
    expect(cancel.json().data.status).toBe('CANCELLED');
    expect(reactivate.json().data.status).toBe('ACTIVE');
    expect(history.json().data.length).toBeGreaterThanOrEqual(2);
    expect(paymentDetail.json().data.status).toBe('PAID');
    expect(auditText).not.toMatch(/webhook|secret|credential|checkoutUrl/i);
    expect(eventText).not.toMatch(/must-not-store|raw|secret/i);
    await app.close();
  }, 15000);

  it('Phase 5 usage dan limit: debit, credit, adjustment, duplicate idempotency, maxUsers, storage quota', async () => {
    const { buildApp } = await import('../app.js');
    const app = await buildApp();
    createTestUser();
    const superHeaders = authHeader(await loginToken(app, 'super.admin@example.test'));
    const base = await createBaseData(app, superHeaders);
    createTenantUser(base.activeSchool.id, 'SCHOOL_ADMIN', 'admin.phase5.limit@example.test');
    const extraUser = createTenantUser(
      base.activeSchool.id,
      'TEACHER',
      'teacher.phase5.limit@example.test',
    );
    const blockedUser = createTenantUser(
      base.otherSchool.id,
      'TEACHER',
      'blocked.phase5.limit@example.test',
    );
    const adminHeaders = authHeader(
      await loginToken(app, 'admin.phase5.limit@example.test', base.activeSchool.id),
    );
    const plan = await createPhase5Plan(app, superHeaders, {
      code: 'P5_LIMIT',
      maxUsers: 2,
      aiUnits: 5,
      storageBytes: 8,
    });
    await activatePlan(app, adminHeaders, plan.id);
    const credit = await app.inject({
      method: 'POST',
      url: '/api/v1/usage/adjustments',
      headers: adminHeaders,
      payload: {
        category: 'AI',
        feature: 'GENERATE_CP',
        units: 2,
        direction: 'CREDIT',
        idempotencyKey: 'usage-credit-001',
        metadata: { reason: 'bonus' },
      },
    });
    const duplicateCredit = await app.inject({
      method: 'POST',
      url: '/api/v1/usage/adjustments',
      headers: adminHeaders,
      payload: {
        category: 'AI',
        feature: 'GENERATE_CP',
        units: 2,
        direction: 'CREDIT',
        idempotencyKey: 'usage-credit-001',
        metadata: { reason: 'duplicate' },
      },
    });
    const adjustment = await app.inject({
      method: 'POST',
      url: '/api/v1/usage/adjustments',
      headers: adminHeaders,
      payload: {
        category: 'DOCUMENTS',
        feature: 'MANUAL',
        units: 1,
        direction: 'ADJUSTMENT',
        idempotencyKey: 'usage-adjust-001',
        metadata: {},
      },
    });
    const maxUser = await app.inject({
      method: 'POST',
      url: `/api/v1/schools/${base.activeSchool.id}/memberships`,
      headers: adminHeaders,
      payload: { userId: blockedUser.id, role: 'TEACHER' },
    });
    const storageBlocked = await app.inject({
      method: 'POST',
      url: `/api/v1/documents/${(await createDocument(app, adminHeaders, base)).id}/attachments`,
      headers: adminHeaders,
      payload: {
        originalName: 'large.pdf',
        mimeType: 'application/pdf',
        contentBase64: Buffer.from('%PDF-1.4 too-large').toString('base64'),
      },
    });
    await mockPrisma.usageLedger.create({
      data: {
        schoolId: base.activeSchool.id,
        userId: null,
        subscriptionId: null,
        category: 'AI',
        feature: 'GENERATE_CP',
        units: 4,
        direction: 'DEBIT',
        referenceType: 'TestUsage',
        idempotencyKey: 'usage-summary-ai-active',
        metadata: {},
      },
    });
    await mockPrisma.usageLedger.create({
      data: {
        schoolId: base.activeSchool.id,
        userId: null,
        subscriptionId: null,
        category: 'STORAGE',
        feature: 'ATTACHMENT',
        units: 3,
        direction: 'DEBIT',
        referenceType: 'TestUsage',
        idempotencyKey: 'usage-summary-storage-active',
        metadata: {},
      },
    });
    await mockPrisma.usageLedger.create({
      data: {
        schoolId: base.otherSchool.id,
        userId: null,
        subscriptionId: null,
        category: 'AI',
        feature: 'GENERATE_CP',
        units: 99,
        direction: 'DEBIT',
        referenceType: 'TestUsage',
        idempotencyKey: 'usage-summary-ai-other',
        metadata: {},
      },
    });
    const usage = await app.inject({
      method: 'GET',
      url: `/api/v1/usage?category=AI&schoolId=${base.otherSchool.id}`,
      headers: adminHeaders,
    });
    const summary = await app.inject({
      method: 'GET',
      url: `/api/v1/usage/summary?schoolId=${base.otherSchool.id}`,
      headers: adminHeaders,
    });
    const aiUsedFromLedger = usage
      .json()
      .data.reduce(
        (total: number, item: Row) => total + item.units * (item.direction === 'CREDIT' ? -1 : 1),
        0,
      );

    expect(extraUser.id).toBeTruthy();
    expect(credit.statusCode).toBe(201);
    expect(duplicateCredit.json().data.id).toBe(credit.json().data.id);
    expect(adjustment.statusCode).toBe(201);
    expect(maxUser.statusCode).toBe(409);
    expect(maxUser.json().error.code).toBe('PLAN_LIMIT_EXCEEDED');
    expect(storageBlocked.statusCode).toBe(409);
    expect(storageBlocked.json().error.code).toBe('PLAN_LIMIT_EXCEEDED');
    expect(db.usageLedger.some((item) => item.direction === 'CREDIT')).toBe(true);
    expect(db.usageLedger.some((item) => item.direction === 'ADJUSTMENT')).toBe(true);
    expect(usage.statusCode).toBe(200);
    expect(summary.statusCode).toBe(200);
    expect(usage.json().data.every((item: Row) => item.schoolId === base.activeSchool.id)).toBe(
      true,
    );
    expect(summary.json().data.usage.AI.allocated).toBe(5);
    expect(summary.json().data.usage.AI.used).toBe(aiUsedFromLedger);
    expect(summary.json().data.usage.AI.used).toBe(2);
    expect(summary.json().data.usage.STORAGE.used).toBe(3);
    expect(summary.json().data.usage.AI.periodStart).toBeTruthy();
    expect(summary.json().data.usage.AI.periodEnd).toBeTruthy();
    await app.close();
  }, 15000);

  it('Phase 5 notification: own list, unread count, mark read, read all, user lain dan tenant lain ditolak', async () => {
    const { buildApp } = await import('../app.js');
    const app = await buildApp();
    createTestUser();
    const superHeaders = authHeader(await loginToken(app, 'super.admin@example.test'));
    const base = await createBaseData(app, superHeaders);
    const adminUser = createTenantUser(
      base.activeSchool.id,
      'SCHOOL_ADMIN',
      'admin.phase5.notify@example.test',
    );
    const otherUser = createTenantUser(
      base.activeSchool.id,
      'TEACHER',
      'teacher.phase5.notify@example.test',
    );
    createTenantUser(base.otherSchool.id, 'SCHOOL_ADMIN', 'other.phase5.notify@example.test');
    const adminHeaders = authHeader(await loginToken(app, adminUser.email, base.activeSchool.id));
    const otherUserHeaders = authHeader(
      await loginToken(app, otherUser.email, base.activeSchool.id),
    );
    const otherTenantHeaders = authHeader(
      await loginToken(app, 'other.phase5.notify@example.test', base.otherSchool.id),
    );
    const first = await mockPrisma.internalNotification.create({
      data: {
        schoolId: base.activeSchool.id,
        recipientUserId: adminUser.id,
        type: 'SYSTEM',
        title: 'Sistem',
        body: 'Notifikasi sistem.',
      },
    });
    await mockPrisma.internalNotification.create({
      data: {
        schoolId: base.activeSchool.id,
        recipientUserId: otherUser.id,
        type: 'SYSTEM',
        title: 'User lain',
        body: 'Tidak boleh terbaca admin.',
      },
    });
    await mockPrisma.internalNotification.create({
      data: {
        schoolId: base.otherSchool.id,
        recipientUserId: adminUser.id,
        type: 'SYSTEM',
        title: 'Tenant lain',
        body: 'Tidak boleh terbaca lintas tenant.',
      },
    });
    const list = await app.inject({
      method: 'GET',
      url: '/api/v1/notifications',
      headers: adminHeaders,
    });
    const count = await app.inject({
      method: 'GET',
      url: '/api/v1/notifications/unread-count',
      headers: adminHeaders,
    });
    const read = await app.inject({
      method: 'PATCH',
      url: `/api/v1/notifications/${first.id}/read`,
      headers: adminHeaders,
    });
    const deniedOtherUser = await app.inject({
      method: 'PATCH',
      url: `/api/v1/notifications/${first.id}/read`,
      headers: otherUserHeaders,
    });
    const deniedOtherTenant = await app.inject({
      method: 'GET',
      url: `/api/v1/notifications/${first.id}`,
      headers: otherTenantHeaders,
    });
    await mockPrisma.internalNotification.create({
      data: {
        schoolId: base.activeSchool.id,
        recipientUserId: adminUser.id,
        type: 'SYSTEM',
        title: 'Sistem 2',
        body: 'Notifikasi kedua.',
      },
    });
    const readAll = await app.inject({
      method: 'POST',
      url: '/api/v1/notifications/read-all',
      headers: adminHeaders,
    });
    const deleted = await app.inject({
      method: 'DELETE',
      url: `/api/v1/notifications/${first.id}`,
      headers: adminHeaders,
    });

    expect(list.json().meta.total).toBe(1);
    expect(count.json().data.count).toBe(1);
    expect(read.json().data.status).toBe('READ');
    expect(deniedOtherUser.statusCode).toBe(404);
    expect(deniedOtherTenant.statusCode).toBe(404);
    expect(readAll.json().data.count).toBe(1);
    expect(deleted.json().data.deletedAt).toBeTruthy();
    await app.close();
  }, 15000);

  it('Phase 6A bootstrap, permissions, feature flags, FREE fallback, serialization, dan request id', async () => {
    const { buildApp } = await import('../app.js');
    const app = await buildApp();
    const admin = createTestUser({ email: 'phase6-admin@example.test', systemRole: 'USER' });
    const school = await mockPrisma.school.create({
      data: {
        code: 'P6-SCH',
        name: 'Phase 6 School',
        npsn: '60000001',
        educationLevel: 'SMK',
      },
    });
    await mockPrisma.schoolMembership.create({
      data: { userId: admin.id, schoolId: school.id, role: 'OWNER', status: 'ACTIVE' },
    });
    await mockPrisma.internalNotification.create({
      data: {
        schoolId: school.id,
        recipientUserId: admin.id,
        type: 'SYSTEM',
        title: 'Unread',
        body: 'Unread',
        status: 'UNREAD',
      },
    });

    const activeToken = accessTokenFor(admin, school.id, 'OWNER');
    const requestId = 'frontend-request-123';
    const bootstrap = await app.inject({
      method: 'GET',
      url: '/api/v1/bootstrap',
      headers: { ...authHeader(activeToken), 'x-request-id': requestId },
    });
    const noActiveToken = createAccessToken({
      sub: admin.id,
      email: admin.email,
      systemRole: admin.systemRole as any,
      activeSchoolId: null,
      schoolRole: null,
      passwordVersion: null,
    });
    const bootstrapNoActive = await app.inject({
      method: 'GET',
      url: '/api/v1/bootstrap',
      headers: authHeader(noActiveToken),
    });
    await mockPrisma.schoolMembership.updateMany({
      where: { userId: admin.id, schoolId: school.id },
      data: { status: 'INACTIVE' },
    });
    const bootstrapInactive = await app.inject({
      method: 'GET',
      url: '/api/v1/bootstrap',
      headers: authHeader(activeToken),
    });

    expect(bootstrap.statusCode).toBe(200);
    expect(bootstrap.headers['x-request-id']).toBe(requestId);
    expect(bootstrap.json().data.backendVersion).toBe('0.7.0');
    expect(bootstrap.json().data.user.passwordHash).toBeUndefined();
    expect(bootstrap.json().data.permissions).toContain('subscription.manage');
    expect(bootstrap.json().data.featureFlags.AI_GENERATION).toBe(true);
    expect(bootstrap.json().data.subscription.source).toBe('FREE');
    expect(bootstrap.json().data.quota.AI.limit).toBeGreaterThan(0);
    expect(bootstrap.json().data.unreadNotificationCount).toBe(1);
    expect(bootstrap.json().data.user.createdAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(typeof bootstrap.json().data.subscription.plan.price).toBe('number');
    expect(bootstrapNoActive.statusCode).toBe(200);
    expect(bootstrapNoActive.json().data.activeSchoolRequired).toBe(true);
    expect(bootstrapNoActive.json().data.schools).toHaveLength(1);
    expect(bootstrapInactive.statusCode).toBe(403);
    expect(bootstrapInactive.json().error.code).toBe('MEMBERSHIP_INACTIVE');
    await app.close();
  }, 15000);

  it('Phase 6A CORS, error envelope, expired token, revoked session, readiness, dan OpenAPI coverage', async () => {
    const { buildApp } = await import('../app.js');
    const app = await buildApp();
    const user = createTestUser({ email: 'phase6-auth@example.test', systemRole: 'USER' });
    const school = await mockPrisma.school.create({
      data: {
        code: 'P6-AUTH',
        name: 'Phase 6 Auth School',
        npsn: '60000002',
        educationLevel: 'SMA',
      },
    });
    await mockPrisma.schoolMembership.create({
      data: { userId: user.id, schoolId: school.id, role: 'OWNER', status: 'ACTIVE' },
    });
    const token = accessTokenFor(user, school.id, 'OWNER');
    const expiredToken = expiredAccessTokenFor(user, school.id, 'OWNER');

    const corsAllowed = await app.inject({
      method: 'OPTIONS',
      url: '/api/v1/bootstrap',
      headers: {
        origin: 'http://localhost:5173',
        'access-control-request-method': 'GET',
        'access-control-request-headers': 'Authorization,Content-Type,Idempotency-Key',
      },
    });
    const corsDenied = await app.inject({
      method: 'OPTIONS',
      url: '/api/v1/bootstrap',
      headers: {
        origin: 'http://evil.localhost',
        'access-control-request-method': 'GET',
      },
    });
    const corsAllowed5174 = await app.inject({
      method: 'OPTIONS',
      url: '/api/v1/bootstrap',
      headers: {
        origin: 'http://localhost:5174',
        'access-control-request-method': 'GET',
        'access-control-request-headers': 'Authorization,Content-Type',
      },
    });
    const missingAuth = await app.inject({ method: 'GET', url: '/api/v1/bootstrap' });
    const expired = await app.inject({
      method: 'GET',
      url: '/api/v1/bootstrap',
      headers: authHeader(expiredToken),
    });
    const login = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: user.email, password: 'PasswordAman#2026', activeSchoolId: school.id },
    });
    const refreshToken = login.json().data.tokens.refreshToken;
    await app.inject({
      method: 'POST',
      url: '/api/v1/auth/logout-all',
      headers: authHeader(token),
    });
    const revoked = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/refresh',
      payload: { refreshToken },
    });
    const ready = await app.inject({ method: 'GET', url: '/api/v1/ready' });
    mockPrisma.$queryRaw.mockRejectedValueOnce(new Error('database down with postgresql://secret'));
    const notReady = await app.inject({ method: 'GET', url: '/api/v1/ready' });
    const openapi = readFileSync('openapi.yaml', 'utf8');

    expect(corsAllowed.statusCode).toBe(204);
    expect(corsAllowed.headers['access-control-allow-origin']).toBe('http://localhost:5173');
    expect(corsAllowed.headers['access-control-allow-credentials']).toBe('true');
    expect(corsAllowed.headers['access-control-expose-headers']).toContain('Content-Disposition');
    expect(corsAllowed.headers['access-control-expose-headers']).not.toContain('Set-Cookie');
    expect(corsAllowed5174.statusCode).toBe(204);
    expect(corsAllowed5174.headers['access-control-allow-origin']).toBe('http://localhost:5174');
    expect(corsAllowed5174.headers['access-control-allow-credentials']).toBe('true');
    expect(corsDenied.headers['access-control-allow-origin']).toBeUndefined();
    expect(missingAuth.statusCode).toBe(401);
    expect(missingAuth.json()).toMatchObject({
      success: false,
      error: { code: 'AUTHENTICATION_REQUIRED' },
    });
    expect(missingAuth.json().requestId).toBeTruthy();
    expect(expired.statusCode).toBe(401);
    expect(expired.json().error.code).toBe('ACCESS_TOKEN_EXPIRED');
    expect(revoked.statusCode).toBe(401);
    expect(revoked.json().error.code).toBe('SESSION_REVOKED');
    expect(ready.statusCode).toBe(200);
    expect(ready.json().data.version).toBe('0.7.0');
    expect(notReady.statusCode).toBe(503);
    expect(JSON.stringify(notReady.json())).not.toMatch(/postgresql:\/\/|secret|\\/);
    [
      '/bootstrap',
      '/ready',
      '/auth/login',
      '/documents/{id}/ai/improve',
      '/ai/prompt-templates',
      '/subscription/checkout',
      '/payments/{id}',
      '/usage',
      '/usage/summary',
      '/notifications/unread-count',
    ].forEach((path) => expect(openapi).toContain(path));
    await app.close();
  }, 15000);

  it('Phase 6A pagination max limit dan idempotency retry checkout konsisten', async () => {
    const { buildApp } = await import('../app.js');
    const app = await buildApp();
    createTestUser();
    const school = await mockPrisma.school.create({
      data: {
        code: 'P6-IDEMP',
        name: 'Phase 6 Idempotency School',
        npsn: '60000003',
        educationLevel: 'SMK',
      },
    });
    const admin = createTestUser({ email: 'phase6-idempotency@example.test', systemRole: 'USER' });
    await mockPrisma.schoolMembership.create({
      data: { userId: admin.id, schoolId: school.id, role: 'OWNER', status: 'ACTIVE' },
    });
    const adminHeaders = authHeader(accessTokenFor(admin, school.id, 'OWNER'));
    const superHeaders = authHeader(await loginToken(app, 'super.admin@example.test'));
    const plan = await createPhase5Plan(app, superHeaders, { price: 12345.67, aiUnits: 50 });
    const idempotencyHeaders = { ...adminHeaders, 'idempotency-key': 'checkout-phase6-key' };
    const first = await app.inject({
      method: 'POST',
      url: '/api/v1/subscription/checkout',
      headers: idempotencyHeaders,
      payload: { planId: plan.id, provider: 'MOCK' },
    });
    const retry = await app.inject({
      method: 'POST',
      url: '/api/v1/subscription/checkout',
      headers: idempotencyHeaders,
      payload: { planId: plan.id, provider: 'MOCK' },
    });
    const conflictingRetry = await app.inject({
      method: 'POST',
      url: '/api/v1/subscription/checkout',
      headers: idempotencyHeaders,
      payload: { planId: randomUUID(), provider: 'MOCK' },
    });
    const otherSchool = await mockPrisma.school.create({
      data: {
        code: 'P6-IDEMP-2',
        name: 'Phase 6 Other Idempotency School',
        npsn: '60000004',
        educationLevel: 'SMK',
      },
    });
    const otherAdmin = createTestUser({
      email: 'phase6-idempotency-other@example.test',
      systemRole: 'USER',
    });
    await mockPrisma.schoolMembership.create({
      data: { userId: otherAdmin.id, schoolId: otherSchool.id, role: 'OWNER', status: 'ACTIVE' },
    });
    const otherSchoolSameKey = await app.inject({
      method: 'POST',
      url: '/api/v1/subscription/checkout',
      headers: {
        ...authHeader(accessTokenFor(otherAdmin, otherSchool.id, 'OWNER')),
        'idempotency-key': 'checkout-phase6-key',
      },
      payload: { planId: plan.id, provider: 'MOCK' },
    });
    const usersTooLarge = await app.inject({
      method: 'GET',
      url: '/api/v1/users?limit=101',
      headers: adminHeaders,
    });
    const usersPage = await app.inject({
      method: 'GET',
      url: '/api/v1/users?page=1&limit=20&sortBy=createdAt&sortOrder=desc',
      headers: adminHeaders,
    });

    expect(first.statusCode).toBe(201);
    expect(retry.statusCode).toBe(200);
    expect(retry.json().data.id).toBe(first.json().data.id);
    expect(retry.json().data.amount).toBe(12345.67);
    expect(conflictingRetry.statusCode).toBe(409);
    expect(conflictingRetry.json().error.code).toBe('IDEMPOTENCY_CONFLICT');
    expect(otherSchoolSameKey.statusCode).toBe(201);
    expect(otherSchoolSameKey.json().data.id).not.toBe(first.json().data.id);
    expect(
      db.paymentTransaction.filter(
        (payment) =>
          payment.schoolId === school.id && payment.idempotencyKey === 'checkout-phase6-key',
      ),
    ).toHaveLength(1);
    expect(usersTooLarge.statusCode).toBe(400);
    expect(usersTooLarge.json().error.code).toBe('VALIDATION_ERROR');
    expect(usersPage.statusCode).toBe(200);
    expect(usersPage.json().meta).toMatchObject({
      page: 1,
      limit: 20,
      totalPages: expect.any(Number),
    });
    await app.close();
  }, 15000);

  it('Phase 6 schema alignment menjaga enum final, unique index, dan data existing migration-safe', () => {
    const migration = readFileSync(
      'prisma/migrations/20260718170000_phase6_schema_alignment/migration.sql',
      'utf8',
    );
    const schema = readFileSync('prisma/schema.prisma', 'utf8');

    expect(approvalDecisionSchema.safeParse({ decision: 'REJECT', revision: 1 }).success).toBe(
      false,
    );
    expect(
      approvalDecisionSchema.safeParse({ decision: 'REQUEST_REVISION', revision: 1 }).success,
    ).toBe(true);
    expect(schema).toContain('enum DocumentApprovalDecision');
    expect(schema).toContain('APPROVE');
    expect(schema).toContain('REQUEST_REVISION');
    expect(schema).not.toMatch(/enum DocumentApprovalDecision\s*{[^}]*\n\s*REJECT\n/s);
    expect(schema).toContain('@@unique([schoolId, idempotencyKey])');
    expect(migration).toContain('WHERE "decision"::text = \'REJECT\'');
    expect(migration).toContain('RAISE EXCEPTION');
    expect(migration).toContain('duplicate_ai_idempotency');
    expect(migration).toContain(
      'CREATE UNIQUE INDEX "ai_generation_jobs_schoolId_idempotencyKey_key"',
    );
    expect(migration).toContain('ALTER COLUMN "updatedAt" DROP DEFAULT');
    expect(migration).toContain(
      'RENAME TO "curriculum_documents_school_doc_type_subject_phase_seq_key"',
    );
    expect(migration).toContain('RENAME TO "document_relations_source_target_type_key"');
    expect(migration).not.toMatch(/\bTRUNCATE\b|\bDELETE\s+FROM\b|\bDROP\s+TABLE\b/i);
  });

  it('Licensing v2.1.0 generator, checksum, hashing, masking, token signature, expiry, dan device binding aman', () => {
    const licenseKey = generateLicenseKey();
    const deviceHash = hashSensitiveValue('device', 'device-activation-test-001');
    const otherDeviceHash = hashSensitiveValue('device', 'device-activation-test-002');

    expect(licenseKey).toMatch(
      /^RLEDU-V2-(?:[A-Z2-9]{4}-){4}[A-Z2-9]{4}$/,
    );
    expect(isValidLicenseKeyFormat(licenseKey)).toBe(true);
    expect(isValidLicenseKeyFormat(generateLicenseKey())).toBe(true);
    expect(isValidLicenseKeyFormat(licenseKey.toLowerCase())).toBe(true);
    expect(isValidLicenseKeyFormat(`  ${licenseKey}  `)).toBe(true);
    expect(
      isValidLicenseKeyFormat(
        licenseKey.toLowerCase().replace(/-/g, ' - '),
      ),
    ).toBe(true);

    expect(
      isValidLicenseKeyFormat('RLEDU-ABCD-EFGH-JKLM-NPQR'),
    ).toBe(false);
    expect(
      isValidLicenseKeyFormat('RLEDU-V2-ABCD-EFGH-JKLM-NPQR'),
    ).toBe(false);

    const originalLastCharacter = licenseKey.at(-1);
    const replacementCharacter =
      originalLastCharacter === 'A' ? 'B' : 'A';
    const tamperedChecksumKey =
      `${licenseKey.slice(0, -1)}${replacementCharacter}`;

    expect(tamperedChecksumKey).not.toBe(licenseKey);
    expect(isValidLicenseKeyFormat(tamperedChecksumKey)).toBe(false);

    const compactBody = licenseKey
      .replace(/^RLEDU-V2-/, '')
      .replace(/-/g, '');

    const tamperedPayloadBody =
      `${compactBody.slice(0, 3)}` +
      `${compactBody[3] === 'A' ? 'B' : 'A'}` +
      `${compactBody.slice(4)}`;

    const tamperedPayloadKey =
      `RLEDU-V2-${tamperedPayloadBody.match(/.{1,4}/g)?.join('-')}`;

    expect(isValidLicenseKeyFormat(tamperedPayloadKey)).toBe(false);
    expect(
      isValidLicenseKeyFormat(
        licenseKey.replace(/^RLEDU/, 'WRONG'),
      ),
    ).toBe(false);
    expect(
      isValidLicenseKeyFormat(
        licenseKey.replace(/^RLEDU-V2/, 'RLEDU-V3'),
      ),
    ).toBe(false);
    expect(
      isValidLicenseKeyFormat(
        licenseKey.replace(/-[A-Z2-9]{4}$/, ''),
      ),
    ).toBe(false);

    const payloadStart = 'RLEDU-V2-'.length;
    for (const invalidCharacter of ['I', 'O', '0', '1']) {
      const invalidAlphabetKey =
        `${licenseKey.slice(0, payloadStart)}${invalidCharacter}` +
        `${licenseKey.slice(payloadStart + 1)}`;
      expect(isValidLicenseKeyFormat(invalidAlphabetKey)).toBe(false);
    }

    expect(isValidLicenseKeyFormat(licenseKey.slice(0, -1))).toBe(false);
    expect(isValidLicenseKeyFormat(`${licenseKey}A`)).toBe(false);
    expect(isValidLicenseKeyFormat('')).toBe(false);

    const sampleKeys = Array.from({ length: 100 }, generateLicenseKey);
    expect(new Set(sampleKeys).size).toBe(sampleKeys.length);

    expect(hashLicenseKey(licenseKey)).toHaveLength(64);
    expect(hashLicenseKey(licenseKey)).toBe(
      hashLicenseKey(licenseKey.toLowerCase()),
    );
    expect(hashLicenseKey(licenseKey)).toBe(
      hashLicenseKey(
        licenseKey.toLowerCase().replace(/-/g, ' - '),
      ),
    );

    expect(maskLicenseKey(licenseKey)).toMatch(
      /^RLEDU-V2-[A-Z2-9]{4}(?:-\*{4}){4}$/,
    );
    expect(maskLicenseKey(licenseKey)).not.toBe(licenseKey);

    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-07-19T00:00:00.000Z'));
    const signedLicenseToken = createLicenseToken({
      licenseId: randomUUID(),
      activationId: randomUUID(),
      deviceIdHash: deviceHash,
      packageName: 'SCHOOL_PLUS',
      schoolId: randomUUID(),
      status: 'active',
      issuedAt: new Date().toISOString(),
      expiresAt: '2027-07-19T00:00:00.000Z',
      validationDueAt: '2026-07-20T00:00:00.000Z',
      offlineGraceUntil: '2026-07-26T00:00:00.000Z',
      tokenVersion: 1,
    });
    const payload = verifyLicenseToken(signedLicenseToken);
    expect(payload.typ).toBe('license');
    expect(payload.iss).toBe('retralabs-edu');
    expect(payload.aud).toBe('retralabs-edu-client');
    expect(() => assertTokenDevice(payload, deviceHash)).not.toThrow();
    expect(() => assertTokenDevice(payload, otherDeviceHash)).toThrow(/Token lisensi/);
    expect(() => verifyLicenseToken(`${signedLicenseToken.slice(0, -1)}x`)).toThrow(
      /Token lisensi tidak valid/,
    );
    vi.setSystemTime(new Date('2026-07-21T00:00:00.000Z'));
    expect(() => verifyLicenseToken(signedLicenseToken)).toThrow(/kedaluwarsa/);
    vi.useRealTimers();
  });
});
