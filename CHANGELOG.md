# Changelog

## [0.7.1] - 2026-07-21

### Added

- Konfigurasi environment production dan lifecycle safeguards.
- Validasi konfigurasi production yang lebih ketat.

### Security

- License key V2 menggunakan checksum dan validasi format ketat.
- License key lama tanpa format V2 atau checksum ditolak.

## 0.7.0 - 2026-07-19

- Menambahkan sistem lisensi terpusat untuk mendukung frontend RetraLabs Edu v2.1.0.
- Menambahkan model `License`, `LicenseActivation`, dan `LicenseAuditLog` dengan hash license key, hash device id, limit aktivasi, status lifecycle, offline grace period, dan audit append-only.
- Menambahkan generator license key format `RLEDU-XXXX-XXXX-XXXX-XXXX` berbasis random cryptographically secure, checksum, HMAC hash dengan pepper, prefix administratif, dan masking.
- Menambahkan signed license token HMAC-SHA256 dengan issuer, audience, expiration, tokenVersion, dan binding perangkat.
- Menambahkan endpoint publik `/licenses/activate`, `/licenses/validate`, `/licenses/refresh`, `/licenses/deactivate`, `/licenses/current`, dan `/licenses/status`.
- Menambahkan endpoint admin `SUPER_ADMIN` `/admin/licenses/*` untuk create, list/filter/pagination, detail, update, suspend, reactivate, revoke, activation list, dan audit log list.
- Menambahkan rate limit khusus endpoint lisensi, environment validation lisensi, redaction log untuk license key/token/device id, dan error code lisensi stabil.
- Menambahkan migrasi `20260719070000_licensing_system_v0_7_0`.
- Menambahkan test unit generator key, checksum, hashing, masking, signed token, token expiry, signature invalid, dan device mismatch.
- Menaikkan versi backend ke `0.7.0`.

## 0.6.1 - 2026-07-19

- Menambahkan `GET /api/v1/usage/summary` tenant-safe dari `activeSchoolId` token dengan ringkasan allocated, used, remaining, periodStart, dan periodEnd untuk AI dan storage.
- Mempertahankan `GET /api/v1/usage` sebagai ledger append-only dan memakai helper usage yang sama agar ledger dan summary tidak drift.
- Mengaktifkan kontrak refresh cookie HttpOnly: login mengirim `Set-Cookie`, refresh melakukan rotation dan memperbarui cookie, logout/logout-all menghapus cookie, dan active-school tidak mengubah refresh session.
- Saat refresh cookie aktif, raw refresh token tidak dikirim pada JSON publik login/refresh.
- Memastikan cookie development memakai `SameSite=Lax`, path `/api/v1/auth`, dan tanpa `Secure` untuk HTTP localhost; production `NODE_ENV=production` memaksa `Secure`.
- Memperkuat test kontrak usage summary, refresh cookie, dan CORS credentials untuk localhost 5173/5174.
- Menaikkan versi backend ke `0.6.1`.

## 0.6.0 - 2026-07-18

- Menambahkan endpoint terautentikasi `GET /api/v1/bootstrap` untuk kebutuhan frontend: user aktif, active school, schools aktif, role, permissions, subscription/FREE fallback, feature flags, quota, unread notification count, dan backend version.
- Menstabilkan kontrak response/error envelope dengan `requestId`, error code frontend-friendly, dan redaksi data sensitif.
- Menambahkan dukungan CORS credentials untuk origin development `http://localhost:5173` dan `http://localhost:5174` tanpa wildcard saat credentials aktif.
- Memperjelas kontrak authentication, refresh rotation, optional refresh cookie, logout idempotent, active school token refresh, dan error auth stabil.
- Menambahkan readiness endpoint `GET /api/v1/ready` untuk aplikasi, database, storage lokal, provider MOCK, dan versi backend.
- Menambahkan idempotency retry untuk subscription checkout berbasis `Idempotency-Key`.
- Memperkuat header download attachment/export dengan `Content-Length`, `Content-Disposition` aman, dan `X-Request-Id`.
- Menambahkan test integrasi frontend untuk bootstrap, CORS, requestId, error schema, token expired/revoked, pagination limit, readiness, download header, idempotency, serialization, dan OpenAPI route coverage.
- Menaikkan versi backend ke `0.6.0`.

## 0.5.0 - 2026-07-18

- Menambahkan AI kurikulum tenant untuk `CLEAN_TRANSCRIPT`, generate CP/TP/ATP/PROTA/PROSEM/RPP/MODUL/KKTP/assessment, improve/summarize dokumen, dan review suggestions.
- Menambahkan provider AI abstraction `MOCK` dan `OPENAI_COMPATIBLE` dengan `generateText`, `generateStructuredObject`, `healthCheck`, `estimateUsage`, serta validasi output Zod.
- Menambahkan `AiPromptTemplate` berversi dengan constraint `code + version` unik dan satu template aktif per code/feature.
- Menambahkan paket langganan utama `FREE`, `TEACHER_PRO`, `SCHOOL`, `SCHOOL_PLUS`, dan `ENTERPRISE`; paket legacy `STARTER` dan `NEWSROOM_PRO` dipertahankan sebagai alias kompatibilitas.
- Menambahkan subscription sekolah, default FREE, plan change, cancellation, reactivation, history, dan audit perubahan.
- Menambahkan payment provider abstraction `MOCK` dan `MANUAL`, `PaymentTransaction` Decimal, webhook signature validation, event idempotency, dan proteksi payload/credential sensitif.
- Menambahkan `UsageLedger` append-only untuk AI, storage, export, users, dan documents dengan idempotency key.
- Menambahkan feature gate backend untuk AI generation, export PDF/DOCX, approval, audit log, multi-school, advanced reports, upload file, dan priority support.
- Menambahkan limit atomik untuk AI unit, storage, max users, dan max schools.
- Menambahkan notifikasi internal untuk review dokumen, approval, komentar, subscription, payment, AI job, quota, dan system.
- Menambahkan endpoint `/subscription`, `/payments`, `/usage`, `/ai/generations`, `/ai/prompt-templates`, AI dokumen, webhook payment, dan `/notifications/*` dengan tenant dari `activeSchoolId`.
- Menambahkan acceptance test Phase 5 untuk AI, subscription/payment, usage/limit, notification, dan security sambil menjaga regresi Phase 1-4 tetap lulus.
- Menaikkan versi backend ke `0.5.0`.

## 0.4.0 - 2026-07-18

- Menambahkan approval lanjutan melalui `DocumentApprovalRequest` dengan assigned approver, active request tunggal, approve, revision request, cancel, status history, dan audit atomik.
- Menambahkan versioning dokumen melalui `DocumentVersion`, snapshot otomatis saat PATCH, compare version, dan restore tanpa menghapus histori.
- Menambahkan optimistic locking `CurriculumDocument.revision`; PATCH revision lama menghasilkan `DOCUMENT_REVISION_CONFLICT` HTTP 409.
- Menambahkan review comment melalui `DocumentComment` dengan reply, author edit, resolve/reopen, soft delete, dan tenant isolation.
- Menambahkan attachment aman melalui `FileAttachment` dan storage abstraction `LOCAL`; validasi MIME/ukuran, checksum SHA-256, nama fisik acak, path traversal ditolak, binary tidak disimpan di PostgreSQL.
- Menambahkan export job `ExportJob` format `JSON`, `DOCX`, dan `PDF` dengan hasil disimpan sebagai attachment kategori `EXPORT`.
- Menambahkan audit log append-only dengan `requestId`, IP, user agent, dan metadata yang disaring dari token/password/secret.
- Memperketat acceptance Phase 4: attachment delete memakai quarantine dan restore memulihkan file download, MIME palsu ditolak via extension/header/signature, approval aktif diproteksi partial unique index, export lifecycle `QUEUED -> PROCESSING -> COMPLETED/FAILED`, dan audit metadata disanitasi recursive.
- Menjadikan `revision` wajib pada mutasi status dokumen, approval request/decision, restore dokumen, dan restore versi untuk mencegah lost update tanpa audit/history palsu.
- Menambahkan endpoint Phase 4 final untuk `/approval-requests`, `/comments`, `/attachments`, `/exports/:id/download`, `/audit-logs/:id`, dan `/documents/:id/versions/compare`.
- Menambahkan seed idempotent Phase 4 untuk version, approval selesai, komentar review, attachment metadata, audit log, dan export JSON.
- Menambahkan test acceptance Phase 4 untuk locking, approval, comment, attachment, audit, export JSON/DOCX/PDF, download tenant-safe, dan regresi Phase 1-3.
- Menaikkan versi backend ke `0.4.0`.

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
