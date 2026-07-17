# RetraLabs Edu Backend

Backend REST API untuk RetraLabs Edu. Phase 1 membangun fondasi API, database PostgreSQL, multi-sekolah, multi-jenjang, CRUD master data, soft delete, seed, dan test.

## Stack

- Node.js
- TypeScript
- Fastify
- Prisma ORM
- PostgreSQL
- Zod
- Vitest
- ESLint
- Prettier

## Environment

Salin `.env.example` menjadi `.env`, lalu sesuaikan koneksi PostgreSQL.

```env
DATABASE_URL=postgresql://USER:PASSWORD@HOST:5432/DATABASE?schema=public
PORT=3000
NODE_ENV=development
APP_NAME=RetraLabs Edu API
API_PREFIX=/api/v1
LOG_LEVEL=info
CORS_ORIGINS=http://localhost:5173,http://localhost:5174
```

Jangan menyimpan password database asli ke repository.

## Instalasi

```bash
npm install
npm run prisma:generate
npm run prisma:migrate
npm run prisma:seed
```

Seed aman dijalankan berulang.

## Development

```bash
npm run dev
```

API berjalan pada:

```text
http://localhost:3000/api/v1
```

## Build dan Start

```bash
npm run build
npm run start
```

## Test dan Quality

```bash
npm run lint
npm run test
npm run format
```

## Struktur Folder

```text
src/
  app.ts
  server.ts
  config/
  database/
  plugins/
  common/
    constants/
    errors/
    schemas/
    utils/
  modules/
    health/
    schools/
    teachers/
    subjects/
    classrooms/
    academic-years/
    semesters/
  tests/
prisma/
  schema.prisma
  seed.ts
```

## Model Database

- `School`: sekolah multi-jenjang SD, SMP, SMA, SMK.
- `Teacher`: guru per sekolah.
- `Subject`: mata pelajaran per sekolah dan jenjang.
- `Classroom`: kelas per sekolah, grade, fase, dan field SMK opsional.
- `AcademicYear`: tahun ajaran per sekolah.
- `Semester`: semester ganjil/genap per tahun ajaran dan sekolah.

Semua relasi utama memakai UUID dan foreign key PostgreSQL.

## Aturan Fase

Aturan fase terpusat di `src/common/constants/education.ts`.

- SD I-II: A
- SD III-IV: B
- SD V-VI: C
- SMP VII-IX: D
- SMA X: E
- SMA XI-XII: F
- SMK X: E
- SMK XI-XIII: F

Kombinasi jenjang, kelas, dan fase yang salah ditolak.

## Response

Berhasil:

```json
{
  "success": true,
  "data": {}
}
```

List:

```json
{
  "success": true,
  "data": [],
  "meta": {
    "page": 1,
    "limit": 20,
    "total": 0,
    "totalPages": 0
  }
}
```

Error:

```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Request tidak valid.",
    "details": []
  }
}
```

## Endpoint

Prefix: `/api/v1`

### Health

- `GET /health`
- `GET /health/database`

### Schools

- `POST /schools`
- `GET /schools`
- `GET /schools/:id`
- `PATCH /schools/:id`
- `DELETE /schools/:id`
- `PATCH /schools/:id/restore`

### Teachers

- `POST /schools/:schoolId/teachers`
- `GET /schools/:schoolId/teachers`
- `GET /schools/:schoolId/teachers/:id`
- `PATCH /schools/:schoolId/teachers/:id`
- `DELETE /schools/:schoolId/teachers/:id`
- `PATCH /schools/:schoolId/teachers/:id/restore`

### Subjects

Gunakan pola teachers dengan path `/subjects`.

### Classrooms

Gunakan pola teachers dengan path `/classrooms`.

### Academic Years

Gunakan pola teachers dengan path `/academic-years`.

### Semesters

Gunakan pola teachers dengan path `/semesters`.

## Query List

Endpoint list mendukung:

- `page`
- `limit`
- `search`
- `sortBy`
- `sortOrder`
- `isActive`
- `educationLevel`
- `phase`
- `includeDeleted`

## Batasan Phase 1

Belum mencakup authentication, RBAC, workflow dokumen, upload file, pembayaran, AI Assistant, email, notifikasi, integrasi frontend, dan deployment production.
