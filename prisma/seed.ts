import 'dotenv/config';
import type { SchoolRole } from '@prisma/client';
import { PrismaClient } from '@prisma/client';
import { hashPassword, passwordNeedsRehash } from '../src/modules/auth/password.js';

const prisma = new PrismaClient();

const requiredEnv = (key: string) => {
  const value = process.env[key]?.trim();
  if (!value) throw new Error(`${key} wajib diisi untuk menjalankan seed.`);
  return value;
};

const seedOwnerEmail = requiredEnv('SEED_OWNER_EMAIL').toLowerCase();
const seedOwnerPassword = requiredEnv('SEED_OWNER_PASSWORD');
const seedAdminPassword = requiredEnv('SEED_ADMIN_PASSWORD');

const schools = [
  {
    code: 'SD-MRK-01',
    name: 'SD RetraLabs Merauke',
    npsn: '10000001',
    educationLevel: 'SD' as const,
    address: 'Jl. Pendidikan No. 1',
    regency: 'Merauke',
    province: 'Papua Selatan',
    principalName: 'Maria Wanimbo',
  },
  {
    code: 'SMP-MRK-01',
    name: 'SMP RetraLabs Merauke',
    npsn: '20000001',
    educationLevel: 'SMP' as const,
    address: 'Jl. Pendidikan No. 2',
    regency: 'Merauke',
    province: 'Papua Selatan',
    principalName: 'Yohan Gebze',
  },
  {
    code: 'SMA-MRK-01',
    name: 'SMA RetraLabs Merauke',
    npsn: '30000001',
    educationLevel: 'SMA' as const,
    address: 'Jl. Pendidikan No. 3',
    regency: 'Merauke',
    province: 'Papua Selatan',
    principalName: 'Agnes Mahuze',
  },
  {
    code: 'SMK-MRK-01',
    name: 'SMK RetraLabs Agribisnis Merauke',
    npsn: '40000001',
    educationLevel: 'SMK' as const,
    address: 'Jl. Pendidikan No. 4',
    regency: 'Merauke',
    province: 'Papua Selatan',
    principalName: 'Ronald Retraubun',
  },
];

const subjectSeeds = {
  SD: [
    { code: 'BINDO', name: 'Bahasa Indonesia', category: 'REQUIRED' as const, phase: 'A' as const },
    { code: 'IPAS', name: 'IPAS', category: 'REQUIRED' as const, phase: 'C' as const },
    {
      code: 'MULOK',
      name: 'Muatan Lokal',
      category: 'LOCAL_CONTENT' as const,
      phase: 'A' as const,
      isLocalContent: true,
    },
  ],
  SMP: [
    { code: 'INFO', name: 'Informatika', category: 'REQUIRED' as const, phase: 'D' as const },
    {
      code: 'SENPRA',
      name: 'Seni dan Prakarya',
      category: 'REQUIRED' as const,
      phase: 'D' as const,
    },
    {
      code: 'MULOK',
      name: 'Muatan Lokal',
      category: 'LOCAL_CONTENT' as const,
      phase: 'D' as const,
      isLocalContent: true,
    },
  ],
  SMA: [
    { code: 'MTK', name: 'Matematika', category: 'REQUIRED' as const, phase: 'E' as const },
    {
      code: 'BIO',
      name: 'Biologi',
      category: 'ELECTIVE' as const,
      phase: 'F' as const,
      isElective: true,
    },
  ],
  SMK: [
    { code: 'INFO', name: 'Informatika', category: 'REQUIRED' as const, phase: 'E' as const },
    {
      code: 'PKL',
      name: 'Praktik Kerja Lapangan',
      category: 'VOCATIONAL' as const,
      phase: 'F' as const,
      isVocational: true,
    },
    {
      code: 'ATPH',
      name: 'Agribisnis Tanaman Pangan dan Hortikultura',
      category: 'VOCATIONAL' as const,
      phase: 'F' as const,
      isVocational: true,
    },
  ],
};

const classroomSeeds = {
  SD: [
    { code: 'I-A', name: 'I A', grade: 'I', phase: 'A' as const },
    { code: 'VI-A', name: 'VI A', grade: 'VI', phase: 'C' as const },
  ],
  SMP: [{ code: 'VII-A', name: 'VII A', grade: 'VII', phase: 'D' as const }],
  SMA: [
    { code: 'X-A', name: 'X A', grade: 'X', phase: 'E' as const },
    { code: 'XI-A', name: 'XI A', grade: 'XI', phase: 'F' as const },
  ],
  SMK: [
    {
      code: 'X-ATPH-1',
      name: 'X ATPH 1',
      grade: 'X',
      phase: 'E' as const,
      expertiseField: 'Agribisnis dan Agroteknologi',
      expertiseProgram: 'Agribisnis Tanaman',
      expertiseConcentration: 'Agribisnis Tanaman Pangan dan Hortikultura',
    },
    {
      code: 'XI-ATPH-1',
      name: 'XI ATPH 1',
      grade: 'XI',
      phase: 'F' as const,
      expertiseField: 'Agribisnis dan Agroteknologi',
      expertiseProgram: 'Agribisnis Tanaman',
      expertiseConcentration: 'Agribisnis Tanaman Pangan dan Hortikultura',
    },
  ],
};

const roleSeeds: Array<{ role: SchoolRole; emailPrefix: string; displayName: string }> = [
  { role: 'SCHOOL_ADMIN', emailPrefix: 'admin', displayName: 'Admin Sekolah' },
  { role: 'PRINCIPAL', emailPrefix: 'principal', displayName: 'Kepala Sekolah' },
  { role: 'TEACHER', emailPrefix: 'teacher', displayName: 'Guru' },
  { role: 'OPERATOR', emailPrefix: 'operator', displayName: 'Operator' },
  { role: 'SUPERVISOR', emailPrefix: 'supervisor', displayName: 'Supervisor' },
  { role: 'GUEST', emailPrefix: 'guest', displayName: 'Tamu' },
];

const upsertSeedUser = async (
  email: string,
  displayName: string,
  password: string,
  systemRole: 'SUPER_ADMIN' | 'USER' = 'USER',
) => {
  const existing = await prisma.user.findUnique({ where: { email } });
  return prisma.user.upsert({
    where: { email },
    update: {
      displayName,
      status: 'ACTIVE',
      systemRole,
      deletedAt: null,
      ...(existing && passwordNeedsRehash(existing.passwordHash)
        ? { passwordHash: hashPassword(password) }
        : {}),
    },
    create: {
      email,
      passwordHash: hashPassword(password),
      displayName,
      systemRole,
      status: 'ACTIVE',
    },
  });
};

const upsertMembership = (userId: string, schoolId: string, role: SchoolRole) =>
  prisma.schoolMembership.upsert({
    where: { userId_schoolId: { userId, schoolId } },
    update: { role, status: 'ACTIVE', deletedAt: null },
    create: { userId, schoolId, role },
  });

const run = async () => {
  await upsertSeedUser(
    'admin@retralabs.edu',
    'RetraLabs Edu Super Admin',
    seedAdminPassword,
    'SUPER_ADMIN',
  );
  const owner = await upsertSeedUser(seedOwnerEmail, 'RetraLabs Edu Owner', seedOwnerPassword);

  for (const [schoolIndex, schoolSeed] of schools.entries()) {
    const school = await prisma.school.upsert({
      where: { code: schoolSeed.code },
      update: { ...schoolSeed, deletedAt: null },
      create: schoolSeed,
    });

    if (schoolIndex < 2) await upsertMembership(owner.id, school.id, 'OWNER');

    const schoolAdmin = await upsertSeedUser(
      `admin.${school.code.toLowerCase()}@example.test`,
      `Admin ${school.name}`,
      seedAdminPassword,
    );
    await upsertMembership(schoolAdmin.id, school.id, 'SCHOOL_ADMIN');

    for (const roleSeed of roleSeeds.filter((item) => item.role !== 'SCHOOL_ADMIN')) {
      const user = await upsertSeedUser(
        `${roleSeed.emailPrefix}.${school.code.toLowerCase()}@example.test`,
        `${roleSeed.displayName} ${school.name}`,
        seedAdminPassword,
      );
      await upsertMembership(user.id, school.id, roleSeed.role);
    }

    const teacher = await prisma.teacher.upsert({
      where: {
        schoolId_employeeNumber: {
          schoolId: school.id,
          employeeNumber: `${schoolSeed.code}-GURU-01`,
        },
      },
      update: { deletedAt: null, isActive: true },
      create: {
        schoolId: school.id,
        employeeNumber: `${schoolSeed.code}-GURU-01`,
        name: `Guru ${school.educationLevel} Contoh`,
        email: `guru.${school.code.toLowerCase()}@example.test`,
        teacherType:
          school.educationLevel === 'SD'
            ? 'CLASS_TEACHER'
            : school.educationLevel === 'SMK'
              ? 'VOCATIONAL_TEACHER'
              : 'SUBJECT_TEACHER',
        employmentStatus: 'PERMANENT',
        isActive: true,
      },
    });

    for (const subject of subjectSeeds[school.educationLevel]) {
      await prisma.subject.upsert({
        where: { schoolId_code: { schoolId: school.id, code: subject.code } },
        update: {
          ...subject,
          educationLevel: school.educationLevel,
          deletedAt: null,
          isActive: true,
        },
        create: { ...subject, schoolId: school.id, educationLevel: school.educationLevel },
      });
    }

    for (const classroom of classroomSeeds[school.educationLevel]) {
      await prisma.classroom.upsert({
        where: { schoolId_code: { schoolId: school.id, code: classroom.code } },
        update: {
          ...classroom,
          educationLevel: school.educationLevel,
          homeroomTeacherId: teacher.id,
          deletedAt: null,
          isActive: true,
        },
        create: {
          ...classroom,
          schoolId: school.id,
          educationLevel: school.educationLevel,
          homeroomTeacherId: teacher.id,
        },
      });
    }

    await prisma.academicYear.updateMany({
      where: { schoolId: school.id },
      data: { isActive: false },
    });
    const academicYear = await prisma.academicYear.upsert({
      where: { schoolId_name: { schoolId: school.id, name: '2026/2027' } },
      update: {
        startDate: new Date('2026-07-01'),
        endDate: new Date('2027-06-30'),
        isActive: true,
        deletedAt: null,
      },
      create: {
        schoolId: school.id,
        name: '2026/2027',
        startDate: new Date('2026-07-01'),
        endDate: new Date('2027-06-30'),
        isActive: true,
      },
    });

    await prisma.semester.updateMany({ where: { schoolId: school.id }, data: { isActive: false } });
    const oddSemester = await prisma.semester.upsert({
      where: { academicYearId_type: { academicYearId: academicYear.id, type: 'ODD' } },
      update: {
        schoolId: school.id,
        startDate: new Date('2026-07-01'),
        endDate: new Date('2026-12-20'),
        isActive: true,
        deletedAt: null,
      },
      create: {
        academicYearId: academicYear.id,
        schoolId: school.id,
        type: 'ODD',
        startDate: new Date('2026-07-01'),
        endDate: new Date('2026-12-20'),
        isActive: true,
      },
    });
    await prisma.semester.upsert({
      where: { academicYearId_type: { academicYearId: academicYear.id, type: 'EVEN' } },
      update: {
        schoolId: school.id,
        startDate: new Date('2027-01-05'),
        endDate: new Date('2027-06-30'),
        isActive: false,
        deletedAt: null,
      },
      create: {
        academicYearId: academicYear.id,
        schoolId: school.id,
        type: 'EVEN',
        startDate: new Date('2027-01-05'),
        endDate: new Date('2027-06-30'),
        isActive: false,
      },
    });

    const primarySubject = await prisma.subject.findUnique({
      where: {
        schoolId_code: {
          schoolId: school.id,
          code: subjectSeeds[school.educationLevel][0].code,
        },
      },
    });
    const primaryClassroom = await prisma.classroom.findUnique({
      where: {
        schoolId_code: {
          schoolId: school.id,
          code: classroomSeeds[school.educationLevel][0].code,
        },
      },
    });

    if (school.educationLevel === 'SMK' && primarySubject && primaryClassroom) {
      const commonDocument = {
        schoolId: school.id,
        teacherId: teacher.id,
        subjectId: primarySubject.id,
        classroomId: primaryClassroom.id,
        academicYearId: academicYear.id,
        semesterId: oddSemester.id,
        educationLevel: school.educationLevel,
        phase: primaryClassroom.phase,
        status: 'APPROVED' as const,
        completionPercentage: 100,
        approvedById: owner.id,
        approvedAt: new Date('2026-07-18'),
        deletedAt: null,
      };
      const documentSeeds = [
        {
          documentType: 'CP' as const,
          sequenceNumber: 1,
          title: `CP ${primarySubject.name}`,
          content: {
            capaian: [`Capaian pembelajaran ${primarySubject.name} fase ${primaryClassroom.phase}`],
          },
        },
        {
          documentType: 'ACP' as const,
          sequenceNumber: 1,
          title: `ACP ${primarySubject.name}`,
          content: { analisis: [`Analisis capaian pembelajaran ${primarySubject.name}`] },
        },
        {
          documentType: 'TP' as const,
          sequenceNumber: 1,
          title: `TP ${primarySubject.name}`,
          content: { tujuan: [`Peserta didik memahami konsep inti ${primarySubject.name}.`] },
        },
        {
          documentType: 'ATP' as const,
          sequenceNumber: 1,
          title: `ATP ${primarySubject.name}`,
          content: { alur: [`Alur tujuan pembelajaran ${primarySubject.name}.`] },
        },
        {
          documentType: 'PROTA' as const,
          sequenceNumber: 1,
          title: `Program Tahunan ${primarySubject.name}`,
          content: { unit: 'Unit 1', tp: ['TP 1'], semester: 'ODD', bulan: 'Juli', alokasiJp: 8 },
        },
        {
          documentType: 'PROSEM' as const,
          sequenceNumber: 1,
          title: `Program Semester ${primarySubject.name}`,
          content: {
            bulan: 'Juli',
            minggu: 1,
            materi: 'Dasar',
            tp: ['TP 1'],
            alokasiJp: 4,
            asesmen: 'Formatif',
          },
        },
        {
          documentType: 'RPP' as const,
          sequenceNumber: 1,
          title: `RPP ${primarySubject.name}`,
          content: {
            tujuan: ['Memahami konsep dasar'],
            materi: ['Materi dasar'],
            modelPembelajaran: 'Problem based learning',
            kegiatan: ['Pembukaan', 'Inti', 'Penutup'],
            asesmen: ['Formatif'],
            remedial: ['Pendampingan'],
            pengayaan: ['Proyek mini'],
            refleksi: ['Refleksi peserta didik'],
          },
        },
        {
          documentType: 'MODUL' as const,
          sequenceNumber: 1,
          title: `Modul Ajar ${primarySubject.name}`,
          content: {
            tujuan: ['Menguasai kompetensi dasar'],
            materi: ['Materi modul'],
            modelPembelajaran: 'Project based learning',
            kegiatan: ['Eksplorasi', 'Praktik', 'Refleksi'],
            asesmen: ['Produk'],
            remedial: ['Latihan ulang'],
            pengayaan: ['Studi kasus'],
            refleksi: ['Jurnal belajar'],
          },
        },
        {
          documentType: 'KKTP' as const,
          sequenceNumber: 1,
          title: `KKTP ${primarySubject.name}`,
          content: {
            tp: ['TP 1'],
            indikator: ['Indikator 1'],
            kriteria: ['Tuntas'],
            rubrik: ['Baik'],
            interval: '75-100',
          },
        },
        {
          documentType: 'ASESMEN' as const,
          sequenceNumber: 1,
          title: `Asesmen ${primarySubject.name}`,
          content: {
            diagnostik: [],
            formatif: ['Kuis'],
            sumatif: ['Tes akhir'],
            praktik: ['Praktik'],
            proyek: ['Proyek'],
            portofolio: [],
            kisiKisi: ['Kisi-kisi'],
            soal: ['Soal 1'],
            kunci: ['Kunci 1'],
            rubrik: ['Rubrik'],
          },
        },
      ];
      const seededDocuments: Record<string, { id: string }> = {};
      for (const documentSeed of documentSeeds) {
        const code = `${documentSeed.documentType}-${primarySubject.code}-${primaryClassroom.phase}-${String(
          documentSeed.sequenceNumber,
        ).padStart(2, '0')}`;
        const document = await prisma.curriculumDocument.upsert({
          where: { schoolId_code: { schoolId: school.id, code } },
          update: {
            ...commonDocument,
            documentType: documentSeed.documentType,
            code,
            sequenceNumber: documentSeed.sequenceNumber,
            title: documentSeed.title,
            content: documentSeed.content,
          },
          create: {
            ...commonDocument,
            documentType: documentSeed.documentType,
            code,
            sequenceNumber: documentSeed.sequenceNumber,
            title: documentSeed.title,
            content: documentSeed.content,
            createdById: owner.id,
            updatedById: owner.id,
          },
        });
        seededDocuments[documentSeed.documentType] = document;
        const existingHistory = await prisma.documentStatusHistory.findFirst({
          where: { documentId: document.id, toStatus: 'APPROVED' },
        });
        if (!existingHistory) {
          await prisma.documentStatusHistory.create({
            data: {
              documentId: document.id,
              fromStatus: null,
              toStatus: 'APPROVED',
              changedById: owner.id,
              reason: 'Seed dokumen kurikulum SMK.',
            },
          });
        }
      }

      const relations = [
        ['CP', 'ACP'],
        ['ACP', 'TP'],
        ['TP', 'ATP'],
        ['ATP', 'PROTA'],
        ['PROTA', 'PROSEM'],
        ['PROSEM', 'RPP'],
        ['PROSEM', 'MODUL'],
        ['TP', 'KKTP'],
        ['KKTP', 'ASESMEN'],
        ['TP', 'ASESMEN'],
      ] as const;
      for (const [sourceType, targetType] of relations) {
        await prisma.documentRelation.upsert({
          where: {
            sourceDocumentId_targetDocumentId_relationType: {
              sourceDocumentId: seededDocuments[sourceType].id,
              targetDocumentId: seededDocuments[targetType].id,
              relationType: 'DERIVED_FROM',
            },
          },
          update: { sequence: targetType === 'ASESMEN' && sourceType === 'TP' ? 2 : 1 },
          create: {
            sourceDocumentId: seededDocuments[sourceType].id,
            targetDocumentId: seededDocuments[targetType].id,
            relationType: 'DERIVED_FROM',
            sequence: targetType === 'ASESMEN' && sourceType === 'TP' ? 2 : 1,
          },
        });
      }
    }
  }
};

run()
  .then(async () => {
    console.info('Seed RetraLabs Edu Backend selesai.');
    await prisma.$disconnect();
  })
  .catch(async (error) => {
    console.error(error);
    await prisma.$disconnect();
    process.exit(1);
  });
