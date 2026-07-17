# Changelog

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
