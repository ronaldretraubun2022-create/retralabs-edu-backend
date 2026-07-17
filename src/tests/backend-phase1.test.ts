import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { assertValidGradePhase, getPhaseForGrade } from '../common/constants/education.js';

process.env.DATABASE_URL = 'postgresql://postgres:postgres@localhost:5432/retralabs_test';
process.env.PORT = '3000';
process.env.NODE_ENV = 'test';
process.env.API_PREFIX = '/api/v1';
process.env.LOG_LEVEL = 'silent';
process.env.CORS_ORIGINS = 'http://localhost:5173';

type Row = Record<string, any>;

const db: Record<string, Row[]> = {
  school: [],
  teacher: [],
  subject: [],
  classroom: [],
  academicYear: [],
  semester: [],
};

const matches = (row: Row, where: Row = {}): boolean =>
  Object.entries(where).every(([key, value]) => {
    if (key === 'OR') {
      return (value as Row[]).some((condition) => matches(row, condition));
    }
    if (value && typeof value === 'object' && 'not' in value) return row[key] !== value.not;
    if (value && typeof value === 'object' && 'contains' in value) {
      return String(row[key] || '').toLowerCase().includes(String(value.contains).toLowerCase());
    }
    if (value && typeof value === 'object' && !Array.isArray(value) && !(value instanceof Date)) {
      return matches(row[key] || {}, value);
    }
    return row[key] === value;
  });

const createDelegate = (name: keyof typeof db) => ({
  create: vi.fn(async ({ data }) => {
    const item = {
      id: randomUUID(),
      createdAt: new Date(),
      updatedAt: new Date(),
      deletedAt: null,
      ...data,
    };
    db[name].push(item);
    return item;
  }),
  findFirst: vi.fn(async ({ where }) => db[name].find((row) => matches(row, where)) || null),
  findMany: vi.fn(async ({ where = {}, skip = 0, take = 20 }) =>
    db[name].filter((row) => matches(row, where)).slice(skip, skip + take),
  ),
  count: vi.fn(async ({ where = {} }) => db[name].filter((row) => matches(row, where)).length),
  update: vi.fn(async ({ where, data }) => {
    const index = db[name].findIndex((row) => matches(row, where));
    if (index < 0) throw new Error(`${name} not found`);
    db[name][index] = { ...db[name][index], ...data, updatedAt: new Date() };
    return db[name][index];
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
});

const mockPrisma = {
  school: createDelegate('school'),
  teacher: createDelegate('teacher'),
  subject: createDelegate('subject'),
  classroom: createDelegate('classroom'),
  academicYear: createDelegate('academicYear'),
  semester: createDelegate('semester'),
  $queryRaw: vi.fn(async () => [{ ok: 1 }]),
  $disconnect: vi.fn(),
  $on: vi.fn(),
};

vi.mock('../database/prisma.js', () => ({ prisma: mockPrisma }));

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
    const created = await app.inject({
      method: 'POST',
      url: '/api/v1/schools',
      payload: { code: 'SD-TST', name: 'SD Test', educationLevel: 'SD', email: 'sd@test.local' },
    });
    expect(created.statusCode).toBe(201);
    const id = created.json().data.id;

    const list = await app.inject({ method: 'GET', url: '/api/v1/schools?page=1&limit=10&search=Test' });
    expect(list.json().meta.total).toBe(1);

    const deleted = await app.inject({ method: 'DELETE', url: `/api/v1/schools/${id}` });
    expect(deleted.json().data.deletedAt).toBeTruthy();

    const hidden = await app.inject({ method: 'GET', url: '/api/v1/schools' });
    expect(hidden.json().meta.total).toBe(0);

    const restored = await app.inject({ method: 'PATCH', url: `/api/v1/schools/${id}/restore` });
    expect(restored.json().data.deletedAt).toBeNull();
    await app.close();
  });

  it('mengisolasi teacher berdasarkan schoolId', async () => {
    const { buildApp } = await import('../app.js');
    const app = await buildApp();
    const sd = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/schools',
        payload: { code: 'SD-ISO', name: 'SD Isolasi', educationLevel: 'SD' },
      })
    ).json().data;
    const smp = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/schools',
        payload: { code: 'SMP-ISO', name: 'SMP Isolasi', educationLevel: 'SMP' },
      })
    ).json().data;

    await app.inject({
      method: 'POST',
      url: `/api/v1/schools/${sd.id}/teachers`,
      payload: { name: 'Guru SD', teacherType: 'CLASS_TEACHER' },
    });

    const sdTeachers = await app.inject({ method: 'GET', url: `/api/v1/schools/${sd.id}/teachers` });
    const smpTeachers = await app.inject({ method: 'GET', url: `/api/v1/schools/${smp.id}/teachers` });
    expect(sdTeachers.json().meta.total).toBe(1);
    expect(smpTeachers.json().meta.total).toBe(0);
    await app.close();
  });

  it('menolak relasi wali kelas lintas sekolah dan kombinasi fase salah', async () => {
    const { buildApp } = await import('../app.js');
    const app = await buildApp();
    const sd = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/schools',
        payload: { code: 'SD-CLS', name: 'SD Kelas', educationLevel: 'SD' },
      })
    ).json().data;
    const smk = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/schools',
        payload: { code: 'SMK-CLS', name: 'SMK Kelas', educationLevel: 'SMK' },
      })
    ).json().data;
    const teacher = (
      await app.inject({
        method: 'POST',
        url: `/api/v1/schools/${smk.id}/teachers`,
        payload: { name: 'Guru SMK', teacherType: 'VOCATIONAL_TEACHER' },
      })
    ).json().data;

    const wrongPhase = await app.inject({
      method: 'POST',
      url: `/api/v1/schools/${sd.id}/classrooms`,
      payload: { code: 'VII-A', name: 'VII A', grade: 'VII', phase: 'D', educationLevel: 'SD' },
    });
    expect(wrongPhase.statusCode).toBe(400);

    const crossTeacher = await app.inject({
      method: 'POST',
      url: `/api/v1/schools/${sd.id}/classrooms`,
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
    const school = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/schools',
        payload: { code: 'SMA-AY', name: 'SMA AY', educationLevel: 'SMA' },
      })
    ).json().data;
    const subject = await app.inject({
      method: 'POST',
      url: `/api/v1/schools/${school.id}/subjects`,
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
