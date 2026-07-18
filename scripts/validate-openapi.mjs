/* global console, process */

import { readFileSync } from 'node:fs';

const spec = readFileSync('openapi.yaml', 'utf8');

const requiredFragments = [
  'BearerAuth:',
  'Idempotency-Key',
  'X-Request-Id',
  'Content-Disposition',
  '/bootstrap:',
  '/ready:',
  '/auth/login:',
  '/auth/refresh:',
  '/auth/active-school:',
  '/users:',
  '/schools:',
  '/schools/{schoolId}/memberships:',
  '/tenant/teachers:',
  '/tenant/subjects:',
  '/tenant/classrooms:',
  '/tenant/academic-years:',
  '/tenant/semesters:',
  '/documents:',
  '/approval-requests:',
  '/audit-logs:',
  '/exports/{id}/download:',
  '/ai/generations:',
  '/ai/prompt-templates:',
  '/subscription-plans:',
  '/subscription:',
  '/payments:',
  '/usage:',
  '/usage/summary:',
  '/notifications:',
  'ErrorResponse:',
  'PaginationMeta:',
  'BootstrapResponse:',
];

const missing = requiredFragments.filter((fragment) => !spec.includes(fragment));

if (missing.length > 0) {
  console.error(`OpenAPI validation failed. Missing fragments: ${missing.join(', ')}`);
  process.exit(1);
}

console.log(`OpenAPI validation passed (${requiredFragments.length} checks).`);
