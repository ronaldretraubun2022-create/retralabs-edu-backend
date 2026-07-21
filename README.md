# RetraLabs Edu Backend

Backend REST API untuk RetraLabs Edu. Phase 6A menambahkan kontrak integrasi frontend di atas fondasi Phase 1-5: bootstrap data, response envelope stabil, auth/refresh contract, CORS development, readiness, pagination, request id, idempotency, dan dokumentasi OpenAPI.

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
CORS_CREDENTIALS=true
ACCESS_TOKEN_SECRET=change-before-production-access-secret-min-32-chars
REFRESH_TOKEN_SECRET=change-before-production-refresh-secret-min-32-chars
ACCESS_TOKEN_TTL_SECONDS=900
REFRESH_TOKEN_TTL_SECONDS=2592000
REFRESH_TOKEN_COOKIE_ENABLED=true
REFRESH_TOKEN_COOKIE_NAME=retralabs_refresh_token
REFRESH_TOKEN_COOKIE_SECURE=false
REFRESH_TOKEN_COOKIE_SAME_SITE=lax
REFRESH_TOKEN_COOKIE_PATH=/api/v1/auth
PASSWORD_RESET_TTL_SECONDS=1800
LOGIN_MAX_ATTEMPTS=5
LOGIN_LOCKOUT_SECONDS=900
FILE_STORAGE_PROVIDER=local
FILE_STORAGE_PATH=./storage
FILE_MAX_SIZE_MB=10
FILE_ALLOWED_MIME_TYPES=application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/msword,image/jpeg,image/png
AI_PROVIDER=mock
AI_MODEL=mock-edu-v1
AI_PROVIDER_BASE_URL=
AI_PROVIDER_API_KEY=
AI_PROVIDER_TIMEOUT_MS=30000
PAYMENT_PROVIDER=mock
PAYMENT_WEBHOOK_SECRET=change-before-production-payment-webhook-secret
LICENSE_KEY_PEPPER=change-before-production-license-key-pepper-min-32-chars
LICENSE_TOKEN_SECRET=change-before-production-license-token-secret-min-32-chars
LICENSE_TOKEN_ISSUER=retralabs-edu
LICENSE_TOKEN_AUDIENCE=retralabs-edu-client
LICENSE_TOKEN_TTL_SECONDS=86400
LICENSE_VALIDATION_INTERVAL_HOURS=24
LICENSE_OFFLINE_GRACE_DAYS=7
LICENSE_MAX_ACTIVATION_ATTEMPTS=5
LICENSE_RATE_LIMIT_WINDOW_MS=900000
LICENSE_RATE_LIMIT_MAX=30
LICENSE_DEFAULT_ACTIVATION_LIMIT=3
SEED_OWNER_EMAIL=owner@example.test
SEED_OWNER_PASSWORD=change-before-production-owner-password
SEED_ADMIN_PASSWORD=change-before-production-admin-password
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
npm run openapi:check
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
    auth/
    health/
    memberships/
    schools/
    users/
    teachers/
    subjects/
    classrooms/
    academic-years/
    semesters/
    documents/
    billing/
    ai/
    notifications/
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
- `CurriculumDocument`: dokumen kurikulum dan perangkat ajar CP sampai Asesmen per tenant sekolah.
- `DocumentRelation`: relasi sumber/turunan dokumen berbasis UUID internal.
- `DocumentStatusHistory`: histori perubahan status review dan approval dokumen.
- `DocumentApprovalRequest`: approval request lanjutan per dokumen.
- `DocumentApprovalDecisionRecord`: histori keputusan approve atau request revision.
- `DocumentVersion`: snapshot versi dokumen.
- `DocumentComment`: komentar review dan balasan dengan soft delete.
- `FileAttachment`: metadata lampiran file tenant-safe. Binary disimpan di storage lokal, bukan PostgreSQL.
- `ExportJob`: job export dokumen `JSON`, `DOCX`, dan `PDF` dengan file hasil sebagai attachment.
- `DocumentFile` dan `DocumentExport`: tabel kompatibilitas metadata/export draft awal Phase 4.
- `AuditLog`: audit trail aksi penting tenant.
- `SubscriptionPlan`: paket langganan sekolah, harga Decimal, limit user/sekolah/storage/AI, dan feature set.
- `SchoolSubscription`: riwayat subscription sekolah dengan satu subscription aktif per sekolah.
- `PaymentTransaction`: pembayaran provider mock/manual tanpa secret/token provider.
- `UsageLedger`: ledger append-only untuk AI, storage, export, users, dan documents.
- `QuotaLedger`: tabel kompatibilitas kuota AI lama yang sudah diintegrasikan ke usage ledger umum.
- `AiPromptTemplate`: versi prompt AI per fitur kurikulum dengan output schema.
- `AiGenerationJob`: job AI tenant untuk transcript cleaning, generate CP/TP/ATP/PROTA/PROSEM/RPP/MODUL/KKTP/assessment, improve/summarize dokumen, dan review suggestions.
- `InternalNotification`: notifikasi internal tenant/user.
- `License`: sumber kebenaran lisensi RetraLabs Edu v2.1.0; menyimpan hash key, prefix administratif, paket, sekolah, limit aktivasi, status, expiry, dan metadata tanpa raw license key.
- `LicenseActivation`: aktivasi perangkat per lisensi; menyimpan hash device id, status aktivasi, app/platform, hash IP, dan user agent ringkas.
- `LicenseAuditLog`: audit append-only untuk create, activate, validate, refresh, deactivate, expire, suspend, revoke, dan rejection.
- `User`: akun login internal.
- `SchoolMembership`: role user per sekolah.
- `RefreshSession`: sesi refresh token yang disimpan sebagai hash.
- `PasswordResetToken`: token reset password sekali pakai yang disimpan sebagai hash.

Semua relasi utama memakai UUID dan foreign key PostgreSQL. Kode dokumen hanya identifier unik per sekolah, bukan foreign key.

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
  "data": {},
  "meta": {}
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
    "details": {}
  },
  "requestId": "0190e7df-4f56-7c03-9f6c-8d2606fbd001"
}
```

Setiap response mengirim header `X-Request-Id`. Request boleh membawa `X-Request-Id` valid dari reverse proxy. Error code stabil untuk frontend dan tidak mengandalkan teks message.

## Kontrak Frontend

Base URL development:

```text
http://localhost:3000/api/v1
```

Frontend development origin yang didukung default:

```text
http://localhost:5173
http://localhost:5174
```

`CORS_CREDENTIALS=true` memakai allowlist exact `CORS_ORIGINS`; wildcard origin tidak dipakai saat credentials aktif. Header request yang didukung: `Authorization`, `Content-Type`, `Idempotency-Key`, `If-Match`, `X-Request-Id`, dan `X-Payment-Signature`. Header response yang diekspos: `X-Request-Id`, `Content-Disposition`, dan `Content-Length`. `Set-Cookie` tidak perlu diekspos ke JavaScript.

Authentication:

- Login: `POST /auth/login` mengembalikan `accessToken`, user aman, active school, dan membership aktif. Jika `REFRESH_TOKEN_COOKIE_ENABLED=true`, refresh token dikirim sebagai cookie HttpOnly dan tidak muncul di JSON publik.
- Bearer auth: kirim `Authorization: Bearer <accessToken>` untuk endpoint terautentikasi.
- Refresh: `POST /auth/refresh` merotasi refresh token dan mengirim cookie baru. Body `refreshToken` tetap didukung untuk mode cookie nonaktif; pada cookie mode browser cukup mengirim request dengan `credentials: include`.
- Logout: `POST /auth/logout` idempotent, merevoke satu refresh token bila tersedia, dan menghapus cookie. `POST /auth/logout-all` merevoke semua sesi user dan menghapus cookie.
- Active school: `PATCH /auth/active-school` memilih membership aktif milik user dan mengembalikan access token baru dengan `activeSchoolId` baru tanpa mengubah refresh session/cookie.

Refresh cookie:

- `REFRESH_TOKEN_COOKIE_ENABLED=true`
- `REFRESH_TOKEN_COOKIE_NAME=retralabs_refresh_token`
- `REFRESH_TOKEN_COOKIE_PATH=/api/v1/auth`
- `REFRESH_TOKEN_COOKIE_SAME_SITE=lax` menghasilkan `SameSite=Lax`.
- Development HTTP localhost memakai `REFRESH_TOKEN_COOKIE_SECURE=false`.
- Production memaksa cookie `Secure` saat `NODE_ENV=production`.

Error auth stabil:

- `AUTHENTICATION_REQUIRED`
- `INVALID_CREDENTIALS`
- `ACCESS_TOKEN_EXPIRED`
- `REFRESH_TOKEN_INVALID`
- `SESSION_REVOKED`
- `ACCOUNT_LOCKED`
- `MEMBERSHIP_INACTIVE`
- `ACTIVE_SCHOOL_REQUIRED`
- `TENANT_ACCESS_DENIED`

Bootstrap:

- `GET /bootstrap` mengembalikan user aktif, active school, daftar school membership aktif, role, permissions, subscription aktif atau fallback `FREE`, feature flags, quota summary, unread notification count, dan `backendVersion`.
- Endpoint ini memakai service subscription, feature gate, permission, quota, dan notification yang sudah ada. Tenant selalu dari `activeSchoolId` token.
- Jika user belum punya active school, response tetap 200 dengan `activeSchool: null` dan `activeSchoolRequired: true` agar frontend bisa menampilkan school switcher.

Pagination list:

- Query standar: `page`, `limit`, `search`, `sortBy`, `sortOrder`.
- `limit` dibatasi maksimum 100.
- Meta standar: `page`, `limit`, `total`, `totalPages`.

Optimistic locking:

- Mutasi dokumen/status/approval/restore memakai `revision` terakhir. Stale revision menghasilkan `DOCUMENT_REVISION_CONFLICT` HTTP 409.
- Header `If-Match` terdokumentasi untuk integrasi proxy/client, tetapi kontrak implementasi utama tetap `revision` di body.

Idempotency:

- Kirim `Idempotency-Key` untuk retry AI generation, subscription checkout, usage debit/adjustment, dan operasi create lain yang mendukung idempotency.
- Retry dengan key dan payload sama mengembalikan resource/result konsisten. Key sama dengan payload berbeda menghasilkan `IDEMPOTENCY_CONFLICT`.

Date, Decimal, dan data sensitif:

- Tanggal dikirim ISO 8601.
- Decimal price/amount dikirim konsisten sebagai nilai JSON yang dapat dikonsumsi frontend.
- Response tidak mengembalikan `passwordHash`, `tokenHash`, provider secret, absolute storage path, API key, webhook secret, raw provider payload, stack trace, SQL, atau Prisma internal error.

Upload dan download:

- Attachment upload saat ini memakai JSON `contentBase64` dengan `originalName`, `mimeType`, dan optional `category`; MIME, extension, magic bytes, dan ukuran divalidasi server.
- Download attachment/export mengirim `Content-Type`, `Content-Length` bila tersedia, `Content-Disposition` dengan filename tersanitasi, dan `X-Request-Id`.
- Download tetap divalidasi tenant/permission, menolak export expired, dan menolak attachment yang sudah deleted.

## Endpoint

Prefix: `/api/v1`

### Health

- `GET /health`
- `GET /health/database`
- `GET /ready`

`GET /ready` memeriksa aplikasi, database, storage lokal, provider MOCK, dan versi aplikasi tanpa membocorkan connection string, path absolut, atau secret.

### Bootstrap

- `GET /bootstrap`

### Auth

- `POST /auth/login`
- `POST /auth/refresh`
- `POST /auth/logout`
- `POST /auth/logout-all`
- `GET /auth/sessions`
- `DELETE /auth/sessions/:id`
- `POST /auth/change-password`
- `POST /auth/password-reset/request`
- `POST /auth/password-reset/confirm`
- `GET /auth/me`
- `GET /auth/schools`
- `PATCH /auth/active-school`

Password disimpan dengan Argon2id. Refresh token disimpan sebagai hash, dirotasi saat refresh, dan reuse token yang sudah direvoke akan menandai sesi serta merevoke sesi aktif user.

`PATCH /auth/active-school` adalah endpoint pemilihan sekolah aktif. Sekolah aktif hanya dapat dipilih dari membership aktif milik user, kecuali `SUPER_ADMIN`.

## Role dan Permission

- `SUPER_ADMIN`: global admin, mengelola master sekolah dan dapat mengakses endpoint legacy lintas sekolah.
- `OWNER`: role membership sekolah, dapat memiliki beberapa sekolah, memilih sekolah aktif, dan mengelola tenant yang dimilikinya.
- `SCHOOL_ADMIN`: mengelola user, membership terbatas, dan data tenant sekolah aktif.
- `PRINCIPAL`: membaca data tenant dan membership.
- `TEACHER`: membaca data tenant.
- `OPERATOR`: membaca dan menulis data tenant operasional.
- `SUPERVISOR`: membaca data tenant, tanpa write.
- `GUEST`: akses terbatas ke `/auth/schools` dan `/tenant/school`.

`OWNER` adalah role membership sekolah, sehingga aksesnya tetap berbasis membership aktif. OWNER tidak otomatis mendapat akses ke sekolah lain yang tidak memiliki membership.

Role assignment:

- `SUPER_ADMIN` dapat memberi semua role.
- `OWNER` dapat memberi `SCHOOL_ADMIN`, `PRINCIPAL`, `TEACHER`, `OPERATOR`, `SUPERVISOR`, `GUEST`.
- `SCHOOL_ADMIN` dapat memberi `PRINCIPAL`, `TEACHER`, `OPERATOR`, `SUPERVISOR`, `GUEST`.
- Role lain tidak dapat menaikkan role user.

Permission dokumen:

- `documents.read`: `OWNER`, `SCHOOL_ADMIN`, `PRINCIPAL`, `TEACHER`, `OPERATOR`, `SUPERVISOR`
- `documents.create`: `OWNER`, `SCHOOL_ADMIN`, `TEACHER`, `OPERATOR`
- `documents.update`: `OWNER`, `SCHOOL_ADMIN`, `TEACHER`, `OPERATOR`
- `documents.delete`: `OWNER`, `SCHOOL_ADMIN`, `TEACHER`, `OPERATOR`
- `documents.review`: `OWNER`, `SCHOOL_ADMIN`, `PRINCIPAL`, `SUPERVISOR`
- `documents.approve`: `OWNER`, `SCHOOL_ADMIN`, `PRINCIPAL`
- `documents.archive`: `OWNER`, `SCHOOL_ADMIN`, `PRINCIPAL`
- `documents.version.read`: `OWNER`, `SCHOOL_ADMIN`, `PRINCIPAL`, `TEACHER`, `OPERATOR`, `SUPERVISOR`
- `documents.version.restore`: `OWNER`, `SCHOOL_ADMIN`, `TEACHER`, `OPERATOR`
- `documents.comment.create`: `OWNER`, `SCHOOL_ADMIN`, `PRINCIPAL`, `TEACHER`, `OPERATOR`, `SUPERVISOR`
- `documents.comment.resolve`: `OWNER`, `SCHOOL_ADMIN`, `PRINCIPAL`, `SUPERVISOR`
- `attachments.read`: `OWNER`, `SCHOOL_ADMIN`, `PRINCIPAL`, `TEACHER`, `OPERATOR`, `SUPERVISOR`
- `attachments.upload`: `OWNER`, `SCHOOL_ADMIN`, `TEACHER`, `OPERATOR`
- `attachments.delete`: `OWNER`, `SCHOOL_ADMIN`, `OPERATOR`
- `exports.create/read/delete`: `OWNER`, `SCHOOL_ADMIN`, `PRINCIPAL`, `TEACHER`, `OPERATOR`, `SUPERVISOR`
- `audit.read`: `OWNER`, `SCHOOL_ADMIN`, `PRINCIPAL`, `SUPERVISOR`
- `ai.use`: `OWNER`, `SCHOOL_ADMIN`, `PRINCIPAL`, `TEACHER`, `OPERATOR`
- `ai.jobs.read`, `ai.prompts.read`, `subscription.read`, `payments.read`, `usage.read`, `notifications.read`: role tenant read.
- `ai.jobs.manage`, `ai.prompts.manage`, `subscription.manage`, `usage.adjust`: `OWNER`, `SCHOOL_ADMIN`
- `plans.manage`: `SUPER_ADMIN`

### Tenant Sekolah

Endpoint tenant wajib memakai header:

```text
Authorization: Bearer <accessToken>
```

Semua endpoint `/tenant/*` mengambil tenant dari `activeSchoolId` di token, bukan dari request body/query/path.

- `GET /tenant/school`
- `GET /tenant/memberships`
- `POST /tenant/memberships`
- `PATCH /tenant/memberships/:id`
- `DELETE /tenant/memberships/:id`
- `POST /tenant/teachers`
- `GET /tenant/teachers`
- `GET /tenant/teachers/:id`
- `PATCH /tenant/teachers/:id`
- `DELETE /tenant/teachers/:id`
- `PATCH /tenant/teachers/:id/restore`

Pola `/tenant/teachers` juga tersedia untuk `subjects`, `classrooms`, `academic-years`, dan `semesters`.

### Documents

Endpoint dokumen selalu memakai `activeSchoolId` dari token. `schoolId` dari body/query tidak dipakai sebagai sumber tenant.

- `POST /documents`
- `GET /documents`
- `GET /documents/:id`
- `PATCH /documents/:id`
- `DELETE /documents/:id`
- `PATCH /documents/:id/restore`
- `POST /documents/:id/submit-review`
- `POST /documents/:id/request-revision`
- `POST /documents/:id/approve`
- `POST /documents/:id/approval-requests`
- `GET /documents/:id/approval-requests`
- `GET /approval-requests`
- `GET /approval-requests/:id`
- `POST /approval-requests/:id/approve`
- `POST /approval-requests/:id/request-revision`
- `POST /approval-requests/:id/cancel`
- `POST /documents/:id/archive`
- `POST /documents/:id/versions`
- `GET /documents/:id/versions`
- `GET /documents/:id/versions/:versionId`
- `GET /documents/:id/versions/compare?fromVersionId=&toVersionId=`
- `POST /documents/:id/versions/:versionId/restore`
- `POST /documents/:id/comments`
- `GET /documents/:id/comments`
- `PATCH /documents/:id/comments/:commentId`
- `DELETE /documents/:id/comments/:commentId`
- `POST /documents/:id/comments/:commentId/resolve`
- `POST /documents/:id/comments/:commentId/reopen`
- `POST /documents/:id/attachments`
- `GET /documents/:id/attachments`
- `GET /attachments/:id`
- `GET /attachments/:id/download`
- `DELETE /attachments/:id`
- `PATCH /attachments/:id/restore`
- `POST /documents/:id/exports`
- `GET /documents/:id/exports`
- `GET /exports/:id`
- `GET /exports/:id/download`
- `DELETE /exports/:id`
- `GET /audit-logs`
- `GET /audit-logs/:id`
- `GET /documents/:id/sources`
- `GET /documents/:id/children`
- `POST /documents/:id/relations`
- `PATCH /documents/:id/relations/reorder`
- `DELETE /documents/:id/relations/:relationId`

### Billing, AI, dan Notifications

Endpoint Phase 5 selalu memakai `activeSchoolId` dari token/session. Field `schoolId` dari body/query diabaikan sebagai sumber tenant.

- `GET /subscription-plans`
- `POST /subscription-plans` (`SUPER_ADMIN`)
- `PATCH /subscription-plans/:id` (`SUPER_ADMIN`)
- `DELETE /subscription-plans/:id` (`SUPER_ADMIN`)
- `GET /subscription`
- `POST /subscription/checkout`
- `POST /subscription/change-plan`
- `POST /subscription/cancel`
- `POST /subscription/reactivate`
- `GET /subscription/history`
- `GET /payments`
- `GET /payments/:id`
- `POST /payments/:id/cancel`
- `POST /webhooks/payments/:provider`
- `GET /usage`
- `GET /usage/summary`
- `POST /usage/adjustments`
- `GET /billing/subscription` (alias kompatibilitas)
- `POST /billing/subscription/checkout` (alias kompatibilitas)
- `GET /billing/payments` (alias kompatibilitas)
- `GET /billing/quota`
- `POST /ai/generations`
- `GET /ai/generations`
- `GET /ai/generations/:id`
- `POST /ai/generations/:id/cancel`
- `POST /ai/generations/:id/apply`
- `POST /documents/:id/ai/improve`
- `POST /documents/:id/ai/summarize`
- `POST /documents/:id/ai/review-suggestions`
- `POST /ai/prompt-templates`
- `GET /ai/prompt-templates`
- `GET /ai/prompt-templates/:id`
- `PATCH /ai/prompt-templates/:id`
- `POST /ai/prompt-templates/:id/activate`
- `POST /ai/prompt-templates/:id/deactivate`
- `GET /ai/jobs` dan `GET /ai/jobs/:id` (alias kompatibilitas)
- `GET /notifications`
- `GET /notifications/:id`
- `GET /notifications/unread-count`
- `PATCH /notifications/:id/read`
- `POST /notifications/read-all`
- `DELETE /notifications/:id`
- `PATCH /notifications/:id/archive`

### Licensing v0.7.0

Backend adalah sumber kebenaran lisensi untuk frontend RetraLabs Edu v2.1.0. Frontend hanya mengirim aktivasi, validasi, refresh, dan menampilkan status.

Endpoint publik:

- `POST /licenses/activate`
- `POST /licenses/validate`
- `POST /licenses/refresh`
- `POST /licenses/deactivate`
- `GET /licenses/current`
- `GET /licenses/status`

Endpoint admin `SUPER_ADMIN`:

- `POST /admin/licenses`
- `GET /admin/licenses`
- `GET /admin/licenses/:id`
- `PATCH /admin/licenses/:id`
- `POST /admin/licenses/:id/suspend`
- `POST /admin/licenses/:id/reactivate`
- `POST /admin/licenses/:id/revoke`
- `GET /admin/licenses/:id/activations`
- `GET /admin/licenses/:id/audit-logs`

Admin create mengembalikan full license key hanya sekali:

```json
{
  "packageName": "SCHOOL_PLUS",
  "schoolName": "SMK RetraLabs Merauke",
  "ownerName": "Admin Sekolah",
  "activationLimit": 3,
  "maximumUsers": 250,
  "expiresAt": "2027-07-19T00:00:00.000Z"
}
```

Aktivasi perangkat:

```json
{
  "licenseKey": "RLEDU-ABCD-EFGH-JKLM-NPQR",
  "deviceId": "frontend-device-fingerprint",
  "deviceName": "Chrome Windows",
  "appVersion": "2.1.0",
  "platform": "web",
  "schoolProfile": {
    "schoolName": "SMK RetraLabs Merauke"
  }
}
```

Response aktivasi berisi `license`, `activation`, `signedLicenseToken`, `serverTime`, `nextValidationAt`, dan `offlineGraceUntil`. Hash license key, hash device id, hash IP, secret, dan raw key tidak dikembalikan.

Validasi:

```json
{
  "signedLicenseToken": "eyJhbGciOiJIUzI1NiIs...",
  "deviceId": "frontend-device-fingerprint",
  "appVersion": "2.1.0"
}
```

Response validasi:

```json
{
  "valid": true,
  "status": "active",
  "packageName": "SCHOOL_PLUS",
  "school": {
    "id": null,
    "name": "SMK RetraLabs Merauke",
    "ownerName": "Admin Sekolah"
  },
  "expiresAt": "2027-07-19T00:00:00.000Z",
  "nextValidationAt": "2026-07-20T00:00:00.000Z",
  "offlineGraceUntil": "2026-07-26T00:00:00.000Z",
  "restrictions": {
    "activationLimit": 3,
    "activeDeviceCount": 1,
    "maximumUsers": 250,
    "offlineGraceDays": 7
  },
  "serverTime": "2026-07-19T00:00:00.000Z"
}
```

Signed license token:

- JWT HMAC-SHA256 memakai `LICENSE_TOKEN_SECRET`.
- Validasi `issuer`, `audience`, `exp`, `tokenVersion`, signature, dan binding `deviceIdHash`.
- Payload minimal: `licenseId`, `activationId`, `deviceIdHash`, `packageName`, `schoolId`, `status`, `issuedAt`, `expiresAt`, `validationDueAt`, `offlineGraceUntil`, `tokenVersion`.
- Token tidak dapat dipakai untuk aktivasi perangkat lain karena refresh/validate/deactivate wajib membawa `deviceId` yang hash-nya sama dengan payload.

Offline grace period:

- Dihitung backend dari validasi server terakhir yang sukses.
- `nextValidationAt` berasal dari `LICENSE_VALIDATION_INTERVAL_HOURS`.
- `offlineGraceUntil` berasal dari `LICENSE_OFFLINE_GRACE_DAYS` atau override per lisensi.
- Lisensi `expired`, `suspended`, `revoked`, dan `invalid` tidak mendapat grace baru.
- Frontend wajib memakai `serverTime` sebagai referensi tampilan, bukan jam lokal sebagai sumber keputusan.

Activation limit:

- `activationLimit` diterapkan per lisensi.
- Aktivasi device yang sama idempotent dan memperbarui `lastSeenAt`.
- Device lama yang `deactivated` dapat diaktifkan ulang jika limit belum tercapai.
- Transaksi serializable dan unique constraint `(licenseId, deviceIdHash)` mencegah double activation dan race condition.

Error code lisensi:

- `LICENSE_INVALID`
- `LICENSE_EXPIRED`
- `LICENSE_SUSPENDED`
- `LICENSE_REVOKED`
- `LICENSE_ACTIVATION_LIMIT_REACHED`
- `LICENSE_DEVICE_MISMATCH`
- `LICENSE_TOKEN_INVALID`
- `LICENSE_TOKEN_EXPIRED`
- `LICENSE_REFRESH_REQUIRED`
- `LICENSE_ACTIVATION_NOT_FOUND`
- `LICENSE_ALREADY_DEACTIVATED`
- `LICENSE_RATE_LIMITED`

Migration:

```bash
npm run prisma:generate
npm run prisma:migrate
```

Seed development tidak membuat credential production dan tidak membuat license key production. Buat lisensi development lewat `POST /admin/licenses` dengan akun `SUPER_ADMIN`.

Troubleshooting:

- `LICENSE_INVALID`: format/checksum key salah atau hash tidak ditemukan.
- `LICENSE_DEVICE_MISMATCH`: token dipakai pada device id berbeda.
- `LICENSE_ACTIVATION_LIMIT_REACHED`: nonaktifkan device lama atau naikkan `activationLimit`.
- `LICENSE_TOKEN_EXPIRED`: lakukan validasi ulang dengan license key atau refresh sebelum token kedaluwarsa.

Catatan operasional:

- Provider AI default development/test adalah `MOCK`; `OPENAI_COMPATIBLE` tersedia via abstraction tanpa panggilan nyata pada test.
- Interface AI provider mencakup `generateText`, `generateStructuredObject`, `healthCheck`, dan `estimateUsage`. Output terstruktur divalidasi Zod.
- API key AI, webhook secret, token pembayaran, credential provider, dan raw provider payload tidak disimpan di database, audit, log, atau response publik.
- Provider pembayaran default `MOCK`; `MANUAL` tersedia untuk alur pembayaran manual.
- Webhook pembayaran memakai signature validation, event idempotency, dan tidak menyimpan raw payload sensitif.
- Sekolah tanpa subscription efektif memakai paket `FREE`. Paket seed utama: `FREE`, `TEACHER_PRO`, `SCHOOL`, `SCHOOL_PLUS`, `ENTERPRISE`.
- Kuota AI dikonsumsi lewat `UsageLedger` hanya setelah provider sukses. Gagal sebelum provider dipanggil tidak mengurangi kuota.
- Retry dengan `idempotencyKey` sama tidak membuat debit ganda.
- Hasil AI tidak otomatis menimpa dokumen `APPROVED`; apply ke dokumen approved ditolak.

Tipe dokumen: `CP`, `ACP`, `TP`, `ATP`, `PROTA`, `PROSEM`, `RPP`, `MODUL`, `KKTP`, `ASESMEN`, `JURNAL_MENGAJAR`, `DAFTAR_HADIR`, `REMEDIAL`, `PENGAYAAN`, `ANALISIS_MINGGU_EFEKTIF`, `JADWAL_MENGAJAR`, `CATATAN_PERKEMBANGAN`.

Status: `DRAFT`, `REVIEW`, `REVISION`, `APPROVED`, `ARCHIVED`.

Approval lanjutan:

- `POST /documents/:id/approval-requests` membuat approval request aktif dan mengirim dokumen ke `REVIEW` bila belum review.
- Body wajib berisi `assignedToId` milik user dengan membership aktif dan permission approve, serta `revision` dokumen terakhir.
- `APPROVE` hanya untuk `OWNER`, `SCHOOL_ADMIN`, dan `PRINCIPAL`.
- `SUPERVISOR` dapat review, comment, request revision, dan membaca audit tenant.
- Satu dokumen hanya boleh punya satu approval request `PENDING`.
- Satu request aktif diproteksi transaksi, advisory lock, dan partial unique index database.
- Approve dan request revision wajib membawa `revision`; stale revision menghasilkan `DOCUMENT_REVISION_CONFLICT` tanpa audit/history palsu.
- Setiap approval request, decision, version, comment, attachment, dan export menulis audit log tenant.

Versioning:

- `POST /documents/:id/versions` membuat snapshot eksplisit.
- `POST /documents/:id/versions/:versionId/restore` membuat snapshot sebelum restore, lalu mengembalikan title dan content dari versi target.
- `PATCH /documents/:id` wajib membawa `revision`; revision lama menghasilkan `DOCUMENT_REVISION_CONFLICT` HTTP 409.
- `submit-review`, `request-revision`, `approve`, `archive`, restore dokumen, restore versi, dan approval decision juga wajib membawa `revision`.
- `APPROVED` dan `ARCHIVED` tidak dapat diedit langsung; revisi harus melalui alur revision yang valid.

Attachment dan export:

- Attachment menerima `contentBase64`, memvalidasi MIME/ukuran, menyimpan binary ke `FILE_STORAGE_PATH`, menghitung SHA-256 checksum, dan tidak mengembalikan absolute path server.
- MIME upload default: PDF, DOCX, DOC, JPEG, PNG. Ukuran default: `FILE_MAX_SIZE_MB=10`.
- Validasi upload memakai extension, MIME header, dan signature/magic bytes untuk PDF, JPEG, PNG, dan DOCX. MIME palsu ditolak.
- Delete attachment/export memindahkan file ke quarantine di storage lokal, bukan menghapus fisik langsung. Restore attachment mengembalikan file dari quarantine sebelum metadata aktif lagi.
- Permanent purge file quarantine/export kedaluwarsa dilakukan job operasional terpisah setelah masa retensi, misalnya menghapus `FILE_STORAGE_PATH/.trash/*` yang lebih tua dari kebijakan retensi.
- Export tersedia dalam format `JSON`, `DOCX`, dan `PDF`; hasil export disimpan melalui storage abstraction sebagai attachment kategori `EXPORT`.
- Export berjalan sinkron dengan lifecycle `QUEUED -> PROCESSING -> COMPLETED/FAILED`; `fileAttachmentId` hanya diisi pada `COMPLETED`.
- File export kedaluwarsa dibersihkan dengan menandai `ExportJob` sebagai `EXPIRED`, soft delete metadata attachment, lalu memindahkan file ke quarantine pada `storageKey` yang tervalidasi.
- Download sebelum `COMPLETED` atau setelah `expiresAt` ditolak dengan `EXPORT_NOT_READY`.
- JSON dapat diparse, DOCX adalah ZIP/Office Open XML, dan PDF memiliki header/struktur PDF minimal.
- Audit log bersifat append-only; tidak ada endpoint update atau delete audit.
- Metadata audit disanitasi recursive dari password, token, secret, authorization, cookie, hash, reset token, refresh token, binary, dan payload file.

Error code Phase 4:

- `DOCUMENT_REVISION_CONFLICT`
- `APPROVAL_REQUEST_ALREADY_ACTIVE`
- `APPROVAL_PERMISSION_DENIED`
- `INVALID_APPROVAL_TRANSITION`
- `FILE_TOO_LARGE`
- `FILE_TYPE_NOT_ALLOWED`
- `FILE_NOT_FOUND`
- `FILE_STORAGE_ERROR`
- `EXPORT_NOT_READY`
- `EXPORT_FAILED`
- `VERSION_NOT_FOUND`
- `COMMENT_NOT_FOUND`

Workflow utama:

```text
CP -> ACP -> TP -> ATP -> PROTA -> PROSEM -> RPP/MODUL -> KKTP -> ASESMEN
```

Aturan status:

- Dokumen baru selalu `DRAFT`.
- `DRAFT` dan `REVISION` dapat dikirim ke `REVIEW`.
- `REVIEW` dapat menjadi `APPROVED` atau `REVISION`.
- `APPROVED` dan `ARCHIVED` read-only.
- Dokumen induk yang masih memiliki turunan tidak dapat dihapus.

Generator kode:

```text
{TYPE}-{SUBJECT_CODE}-{PHASE}-{NUMBER}
```

Contoh: `TP-INF-E-04`, `ATP-INF-E-02`, `PROTA-INF-E-01`.
Kode dibuat oleh server dari `activeSchoolId`, tipe dokumen, kode mapel, fase, dan nomor urut; `code` tidak menjadi input create.

Contoh payload:

```json
{
  "subjectId": "uuid-mapel",
  "classroomId": "uuid-kelas",
  "teacherId": "uuid-guru",
  "academicYearId": "uuid-tahun-ajaran",
  "semesterId": "uuid-semester",
  "phase": "E",
  "documentType": "MODUL",
  "title": "Modul Ajar Informatika",
  "sourceDocumentIds": ["uuid-prosem"],
  "content": {
    "tujuan": ["Memahami konsep dasar"],
    "materi": ["Materi dasar"],
    "modelPembelajaran": "Project based learning",
    "kegiatan": ["Pembukaan", "Inti", "Penutup"],
    "asesmen": ["Formatif"],
    "remedial": ["Pendampingan"],
    "pengayaan": ["Proyek mini"],
    "refleksi": ["Jurnal belajar"]
  }
}
```

### Users

Endpoint `/users` selalu memakai `activeSchoolId` dari token.

- `POST /users`
- `GET /users`
- `GET /users/:id`
- `PATCH /users/:id`
- `DELETE /users/:id`
- `PATCH /users/:id/restore`

`DELETE /users/:id` memakai soft delete akun hanya jika user tidak memiliki membership aktif di sekolah lain. Jika user masih terhubung ke sekolah lain, gunakan endpoint membership untuk menonaktifkan membership pada tenant aktif.

### Schools

Endpoint master legacy tetap tersedia untuk kompatibilitas, tetapi seluruh endpoint di bawah ini wajib auth. `/schools` hanya untuk `SUPER_ADMIN`; endpoint nested `/schools/:schoolId/*` hanya untuk `SUPER_ADMIN` atau user dengan `activeSchoolId` token yang sama dengan `:schoolId`.

- `POST /schools`
- `GET /schools`
- `GET /schools/:id`
- `PATCH /schools/:id`
- `DELETE /schools/:id`
- `PATCH /schools/:id/restore`

### School Memberships

- `POST /schools/:schoolId/memberships`
- `GET /schools/:schoolId/memberships`
- `PATCH /schools/:schoolId/memberships/:id`
- `DELETE /schools/:schoolId/memberships/:id`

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
- `documentType`
- `status`
- `academicYearId`
- `semesterId`
- `subjectId`
- `classroomId`
- `teacherId`
- `action`
- `entityType`
- `entityId`
- `actorId`

## Batasan Saat Ini

Belum mencakup binary upload streaming, integrasi frontend, email/notifikasi eksternal, payment gateway nyata, OpenAI call nyata pada test, dan deployment production.
