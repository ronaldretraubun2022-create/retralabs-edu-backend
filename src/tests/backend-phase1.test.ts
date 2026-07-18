import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { assertValidGradePhase, getPhaseForGrade } from '../common/constants/education.js';
import { hashPassword } from '../modules/auth/password.js';
import { createAccessToken } from '../modules/auth/tokens.js';

process.env.DATABASE_URL = 'postgresql://postgres:postgres@localhost:5432/retralabs_test';
process.env.PORT = '3000';
process.env.NODE_ENV = 'test';
process.env.API_PREFIX = '/api/v1';
process.env.LOG_LEVEL = 'silent';
process.env.CORS_ORIGINS = 'http://localhost:5173';
process.env.LOGIN_MAX_ATTEMPTS = '3';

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
  return row;
};

const nullableDefaults = (name: keyof typeof db) => {
  if (name === 'refreshSession') return { revokedAt: null, reuseDetectedAt: null };
  if (name === 'passwordResetToken') return { usedAt: null };
  if (name === 'schoolMembership') return { status: 'ACTIVE' };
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

describe('Backend Phase 1', () => {
  beforeEach(() => {
    Object.keys(db).forEach((key) => {
      db[key] = [];
    });
    vi.clearAllMocks();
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
  });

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
    });
    const operatorApprove = await app.inject({
      method: 'POST',
      url: `/api/v1/documents/${workflow.tp.id}/approve`,
      headers: operatorHeaders,
    });
    const revision = await app.inject({
      method: 'POST',
      url: `/api/v1/documents/${workflow.tp.id}/request-revision`,
      headers: principalHeaders,
      payload: { reason: 'Perbaiki tujuan.' },
    });
    await app.inject({
      method: 'POST',
      url: `/api/v1/documents/${workflow.tp.id}/submit-review`,
      headers: operatorHeaders,
    });
    const approved = await app.inject({
      method: 'POST',
      url: `/api/v1/documents/${workflow.tp.id}/approve`,
      headers: principalHeaders,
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
});
