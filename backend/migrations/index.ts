import { migration as m001 } from './001-foundation.js';
import { migration as m002 } from './002-master-data.js';
import { migration as m003 } from './003-raw-record-fields.js';
import { migration as m004 } from './004-invoices.js';
import { migration as sameTenantReferences } from './20261129113000-same-tenant-references.js';
import { migration as journal } from './20261129114500-journal.js';
import type { Migration } from './types.js';

// In the order they are applied. A merged migration is never edited.
// Named YYYYMMDDHHMMSS-what-it-does.ts; the first four predate that rule.
export const migrations: Migration[] = [
  m001,
  m002,
  m003,
  m004,
  sameTenantReferences,
  journal,
];
