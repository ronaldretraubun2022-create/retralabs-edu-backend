import 'dotenv/config';
import type { SchoolRole } from '@prisma/client';
import { PrismaClient } from '@prisma/client';
import { hashPassword, passwordNeedsRehash } from '../src/modules/auth/password.js';

const prisma = new PrismaClient();

const requiredEnv = (key: string) => {
  const value = process.env[key]?.trim();
  const developmentDefaults: Record<string, string> = {
    SEED_OWNER_EMAIL: 'owner@example.test',
    SEED_OWNER_PASSWORD: 'change-before-production-owner-password',
    SEED_ADMIN_PASSWORD: 'change-before-production-admin-password',
  };
  if (!value && process.env.NODE_ENV !== 'production' && developmentDefaults[key]) {
    return developmentDefaults[key];
  }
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

const baseFeatures = {
  AI_GENERATION: true,
  EXPORT_PDF: true,
  EXPORT_DOCX: true,
  APPROVAL: true,
  AUDIT_LOG: true,
  MULTI_SCHOOL: false,
  ADVANCED_REPORTS: false,
  FILE_UPLOAD: true,
  PRIORITY_SUPPORT: false,
};

const subscriptionPlanSeeds = [
  {
    code: 'FREE',
    name: 'Free',
    description: 'Paket gratis untuk sekolah mencoba fitur dasar RetraLabs Edu.',
    price: 0,
    maxUsers: 5,
    maxSchools: 1,
    aiUnits: 25,
    storageBytes: 100 * 1024 * 1024,
    features: { ...baseFeatures, APPROVAL: false, AUDIT_LOG: false },
  },
  {
    code: 'TEACHER_PRO',
    name: 'Teacher Pro',
    description: 'Paket guru untuk produktivitas dokumen kurikulum AI.',
    price: 99000,
    maxUsers: 1,
    maxSchools: 1,
    aiUnits: 500,
    storageBytes: 1024 * 1024 * 1024,
    features: { ...baseFeatures },
  },
  {
    code: 'SCHOOL',
    name: 'School',
    description: 'Paket sekolah untuk kolaborasi dokumen kurikulum.',
    price: 499000,
    maxUsers: 50,
    maxSchools: 1,
    aiUnits: 3000,
    storageBytes: 10 * 1024 * 1024 * 1024,
    features: { ...baseFeatures },
  },
  {
    code: 'SCHOOL_PLUS',
    name: 'School Plus',
    description: 'Paket sekolah lanjutan dengan multi-school dan laporan.',
    price: 999000,
    maxUsers: 250,
    maxSchools: 5,
    aiUnits: 10000,
    storageBytes: 50 * 1024 * 1024 * 1024,
    features: { ...baseFeatures, MULTI_SCHOOL: true, ADVANCED_REPORTS: true },
  },
  {
    code: 'ENTERPRISE',
    name: 'Enterprise',
    description: 'Paket enterprise untuk yayasan atau dinas pendidikan.',
    price: 0,
    maxUsers: null,
    maxSchools: null,
    aiUnits: 100000,
    storageBytes: 500 * 1024 * 1024 * 1024,
    features: { ...baseFeatures, MULTI_SCHOOL: true, ADVANCED_REPORTS: true, PRIORITY_SUPPORT: true },
  },
  {
    code: 'STARTER',
    name: 'Starter Legacy Alias',
    description: 'Alias kompatibilitas untuk paket FREE.',
    price: 0,
    maxUsers: 25,
    maxSchools: 1,
    aiUnits: 25,
    storageBytes: 100 * 1024 * 1024,
    features: { ...baseFeatures },
  },
  {
    code: 'NEWSROOM_PRO',
    name: 'Newsroom Pro Legacy Alias',
    description: 'Alias kompatibilitas untuk SCHOOL_PLUS.',
    price: 299000,
    maxUsers: 250,
    maxSchools: 5,
    aiUnits: 10000,
    storageBytes: 50 * 1024 * 1024 * 1024,
    features: { ...baseFeatures, MULTI_SCHOOL: true, ADVANCED_REPORTS: true },
  },
];

const aiPromptTemplateSeeds = [
  'CLEAN_TRANSCRIPT',
  'GENERATE_CP',
  'GENERATE_TP',
  'GENERATE_ATP',
  'GENERATE_PROTA',
  'GENERATE_PROSEM',
  'GENERATE_RPP',
  'GENERATE_MODUL',
  'GENERATE_KKTP',
  'GENERATE_ASSESSMENT',
  'IMPROVE_DOCUMENT',
  'SUMMARIZE_DOCUMENT',
  'GENERATE_REVIEW_SUGGESTIONS',
] as const;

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

  for (const plan of subscriptionPlanSeeds) {
    await prisma.subscriptionPlan.upsert({
      where: { code: plan.code },
      update: {
        ...plan,
        priceCents: Math.round(plan.price * 100),
        aiNewsQuota: plan.aiUnits,
        aiTranscriptionMinutesQuota: plan.aiUnits,
        aiImageQuota: plan.aiUnits,
        status: 'ACTIVE',
        currency: 'IDR',
        billingInterval: 'MONTHLY',
        isActive: true,
        deletedAt: null,
      },
      create: {
        ...plan,
        priceCents: Math.round(plan.price * 100),
        aiNewsQuota: plan.aiUnits,
        aiTranscriptionMinutesQuota: plan.aiUnits,
        aiImageQuota: plan.aiUnits,
        status: 'ACTIVE',
        currency: 'IDR',
        billingInterval: 'MONTHLY',
        isActive: true,
      },
    });
  }

  for (const feature of aiPromptTemplateSeeds) {
    const code = `DEFAULT_${feature}`;
    await prisma.aiPromptTemplate.upsert({
      where: { code_version: { code, version: 1 } },
      update: {
        name: `Default ${feature}`,
        feature,
        systemPrompt: 'Anda adalah asisten AI kurikulum RetraLabs Edu. Gunakan bahasa Indonesia profesional dan struktur dokumen pendidikan.',
        userPromptTemplate: `Buat output terstruktur untuk fitur ${feature} berdasarkan input tenant aktif.`,
        outputSchema: {
          type: 'object',
          required: ['title', 'summary', 'content'],
          properties: {
            title: { type: 'string' },
            summary: { type: 'string' },
            content: { type: 'object' },
            suggestions: { type: 'array', items: { type: 'string' } },
          },
        },
        isActive: true,
        deletedAt: null,
      },
      create: {
        code,
        name: `Default ${feature}`,
        feature,
        version: 1,
        systemPrompt: 'Anda adalah asisten AI kurikulum RetraLabs Edu. Gunakan bahasa Indonesia profesional dan struktur dokumen pendidikan.',
        userPromptTemplate: `Buat output terstruktur untuk fitur ${feature} berdasarkan input tenant aktif.`,
        outputSchema: {
          type: 'object',
          required: ['title', 'summary', 'content'],
          properties: {
            title: { type: 'string' },
            summary: { type: 'string' },
            content: { type: 'object' },
            suggestions: { type: 'array', items: { type: 'string' } },
          },
        },
        isActive: true,
      },
    });
  }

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

      for (const document of Object.values(seededDocuments)) {
        const existingVersion = await prisma.documentVersion.findFirst({
          where: { documentId: document.id, versionNumber: 1 },
        });
        if (!existingVersion) {
          const fullDocument = await prisma.curriculumDocument.findUnique({
            where: { id: document.id },
          });
          if (fullDocument) {
            await prisma.documentVersion.create({
              data: {
                schoolId: school.id,
                documentId: fullDocument.id,
                versionNumber: 1,
                title: fullDocument.title,
                status: fullDocument.status,
                content: fullDocument.content as any,
                metadata: {
                  code: fullDocument.code,
                  documentType: fullDocument.documentType,
                  subjectId: fullDocument.subjectId,
                  classroomId: fullDocument.classroomId,
                  teacherId: fullDocument.teacherId,
                  academicYearId: fullDocument.academicYearId,
                  semesterId: fullDocument.semesterId,
                  phase: fullDocument.phase,
                  educationLevel: fullDocument.educationLevel,
                  completionPercentage: fullDocument.completionPercentage,
                },
                changeSummary: 'Seed versi awal dokumen.',
                createdById: owner.id,
              },
            });
          }
        }
      }

      const modul = await prisma.curriculumDocument.findUnique({
        where: {
          schoolId_code: {
            schoolId: school.id,
            code: `MODUL-${primarySubject.code}-${primaryClassroom.phase}-01`,
          },
        },
      });
      if (modul) {
        const storageKey = `seed/${school.code.toLowerCase()}/${modul.code.toLowerCase()}.json`;
        await prisma.documentFile.upsert({
          where: { schoolId_storageKey: { schoolId: school.id, storageKey } },
          update: {
            documentId: modul.id,
            fileName: `${modul.code}.json`,
            mimeType: 'application/json',
            sizeBytes: 2048,
            checksum: 'seed-modul-json-checksum',
            uploadedById: owner.id,
            deletedAt: null,
          },
          create: {
            schoolId: school.id,
            documentId: modul.id,
            fileName: `${modul.code}.json`,
            mimeType: 'application/json',
            sizeBytes: 2048,
            storageKey,
            checksum: 'seed-modul-json-checksum',
            uploadedById: owner.id,
          },
        });

        const exportContent = JSON.stringify(
          {
            id: modul.id,
            code: modul.code,
            title: modul.title,
            documentType: modul.documentType,
            status: modul.status,
            content: modul.content,
          },
          null,
          2,
        );
        const existingExport = await prisma.documentExport.findFirst({
          where: { schoolId: school.id, documentId: modul.id, format: 'JSON' },
        });
        if (!existingExport) {
          await prisma.documentExport.create({
            data: {
              schoolId: school.id,
              documentId: modul.id,
              format: 'JSON',
              fileName: `${modul.code}.json`.toLowerCase(),
              mimeType: 'application/json',
              content: exportContent,
              generatedById: owner.id,
            },
          });
        }

        const attachmentStorageKey = `seed/${school.code.toLowerCase()}/attachments/${modul.code.toLowerCase()}.json`;
        const fileAttachment = await prisma.fileAttachment.upsert({
          where: { schoolId_storageKey: { schoolId: school.id, storageKey: attachmentStorageKey } },
          update: {
            documentId: modul.id,
            uploadedById: owner.id,
            originalName: `${modul.code}.json`,
            storedName: `${modul.code.toLowerCase()}.json`,
            storageProvider: 'LOCAL',
            mimeType: 'application/json',
            sizeBytes: 2048,
            checksum: 'seed-modul-json-checksum',
            category: 'EXPORT',
            deletedAt: null,
          },
          create: {
            schoolId: school.id,
            documentId: modul.id,
            uploadedById: owner.id,
            originalName: `${modul.code}.json`,
            storedName: `${modul.code.toLowerCase()}.json`,
            storageProvider: 'LOCAL',
            storageKey: attachmentStorageKey,
            mimeType: 'application/json',
            sizeBytes: 2048,
            checksum: 'seed-modul-json-checksum',
            category: 'EXPORT',
          },
        });

        const existingExportJob = await prisma.exportJob.findFirst({
          where: { schoolId: school.id, documentId: modul.id, format: 'JSON' },
        });
        if (!existingExportJob) {
          await prisma.exportJob.create({
            data: {
              schoolId: school.id,
              documentId: modul.id,
              requestedById: owner.id,
              format: 'JSON',
              status: 'COMPLETED',
              fileAttachmentId: fileAttachment.id,
              startedAt: new Date('2026-07-18'),
              completedAt: new Date('2026-07-18'),
              expiresAt: new Date('2026-08-18'),
            },
          });
        }

        const existingApproval = await prisma.documentApprovalRequest.findFirst({
          where: { schoolId: school.id, documentId: modul.id, status: 'APPROVED' },
        });
        if (!existingApproval) {
          const approvalRequest = await prisma.documentApprovalRequest.create({
            data: {
              schoolId: school.id,
              documentId: modul.id,
              requestedById: owner.id,
              assignedToId: owner.id,
              status: 'APPROVED',
              note: 'Seed approval dokumen.',
              message: 'Seed approval dokumen.',
              decisionNote: 'Seed approved.',
              decidedById: owner.id,
              resolvedAt: new Date('2026-07-18'),
              decidedAt: new Date('2026-07-18'),
            },
          });
          await prisma.documentApprovalDecisionRecord.create({
            data: {
              schoolId: school.id,
              documentId: modul.id,
              approvalRequestId: approvalRequest.id,
              decidedById: owner.id,
              decision: 'APPROVE',
              comment: 'Seed approved.',
            },
          });
        }

        const existingComment = await prisma.documentComment.findFirst({
          where: { documentId: modul.id, content: 'Seed komentar review Phase 4.' },
        });
        if (!existingComment) {
          await prisma.documentComment.create({
            data: {
              documentId: modul.id,
              authorId: owner.id,
              content: 'Seed komentar review Phase 4.',
              sectionKey: 'content',
              isResolved: true,
              resolvedById: owner.id,
              resolvedAt: new Date('2026-07-18'),
            },
          });
        }

        const existingAudit = await prisma.auditLog.findFirst({
          where: {
            schoolId: school.id,
            action: 'EXPORT_CREATE',
            entityType: 'CurriculumDocument',
            entityId: modul.id,
          },
        });
        if (!existingAudit) {
          await prisma.auditLog.create({
            data: {
              schoolId: school.id,
              actorId: owner.id,
              action: 'EXPORT_CREATE',
              entityType: 'CurriculumDocument',
              entityId: modul.id,
              metadata: { documentCode: modul.code, phase: 'v0.4.0' },
              requestId: 'seed-phase4',
            },
          });
        }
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
