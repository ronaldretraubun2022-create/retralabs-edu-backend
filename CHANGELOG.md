# Changelog

## 0.3.0 - 2026-07-18

- Menambahkan model final `CurriculumDocument`, `DocumentRelation`, dan `DocumentStatusHistory` untuk API kurikulum dan perangkat ajar.
- Menambahkan enum `DocumentType`, `DocumentWorkflowStatus`, dan `DocumentRelationType`.
- Menambahkan endpoint `/api/v1/documents` untuk CRUD, restore, submit review, request revision, approval, archive, sumber, turunan, dan reorder relasi.
- Menambahkan generator kode `{TYPE}-{SUBJECT_CODE}-{PHASE}-{NUMBER}` berbasis transaksi.
- Menambahkan validasi workflow CP sampai Asesmen, ATP multi-TP, relasi UUID internal, tenant isolation, dan metadata konsisten.
- Menambahkan validasi jadwal mengajar agar tidak bentrok guru, kelas, ruang, hari, dan waktu.
- Menambahkan seed idempotent CP, ACP, TP, ATP, PROTA, PROSEM, RPP, MODUL, KKTP, dan ASESMEN untuk sekolah SMK seed.
- Menambahkan test Phase 3 untuk generator kode, uniqueness, workflow, relasi, reorder, filter, review, approval, read-only, delete parent block, jadwal bentrok, soft delete, dan regresi Phase 1/2.

## 0.2.0 - 2026-07-18

- Menambahkan authentication email/password dengan password hash Argon2id dan token access/refresh.
- Menambahkan RBAC global dan per sekolah melalui `User`, `SchoolMembership`, dan `RefreshSession`.
- Menambahkan endpoint `/api/v1/auth/*` untuk login, refresh rotation, logout, logout-all, revoke session, profil user, switch sekolah aktif, change password, dan reset password berbasis token hash.
- Menambahkan role final `OWNER`, `SCHOOL_ADMIN`, `PRINCIPAL`, `TEACHER`, `OPERATOR`, `SUPERVISOR`, dan `GUEST`; migrasi kompatibel memetakan legacy `STAFF` ke `OPERATOR`.
- Menambahkan endpoint tenant `/api/v1/tenant/*` yang selalu memakai `activeSchoolId` dari token.
- Menambahkan endpoint `/api/v1/users` untuk user management berbasis tenant aktif.
- Menambahkan endpoint `/api/v1/schools/:schoolId/memberships` untuk CRUD membership sekolah dengan guard path tenant.
- Menambahkan endpoint `/api/v1/auth/schools` untuk daftar sekolah dari membership aktif user login.
- Melindungi endpoint master Phase 1 kecuali health check.
- Menambahkan account lockout login dan deteksi reuse refresh token.
- Menambahkan seed idempotent untuk super admin, OWNER dari environment, dan seluruh role sekolah final.
- Menambahkan OpenAPI awal untuk endpoint Auth, Users, Schools, Memberships, dan Tenant.
- Menambahkan test Phase 2 untuk auth, isolasi tenant, RBAC, user management, membership, role baru, dan regresi Phase 1.

## 0.1.0 - 2026-07-18

- Membuat fondasi backend RetraLabs Edu dengan Fastify, TypeScript, Prisma, PostgreSQL, Zod, Vitest, ESLint, dan Prettier.
- Menambahkan schema database multi-sekolah untuk School, Teacher, Subject, Classroom, AcademicYear, dan Semester.
- Menambahkan helper aturan fase SD/SMP/SMA/SMK terpusat.
- Menambahkan endpoint REST versioned `/api/v1` untuk health check dan CRUD master data.
- Menambahkan soft delete dan restore untuk resource master.
- Menambahkan response dan error handler konsisten.
- Menambahkan security headers, CORS berbasis environment, request ID, body limit, rate limit, dan logging.
- Menambahkan seed idempotent untuk SD, SMP, SMA, SMK, guru, mapel, kelas, tahun ajaran, dan semester.
- Menambahkan test Backend Phase 1 dengan mock Prisma in-memory agar tidak merusak database development.
