import { migration as foundation } from './20261129102540-foundation.js';
import { migration as masterData } from './20261129111405-master-data.js';
import { migration as rawRecordFields } from './20261129111406-raw-record-fields.js';
import { migration as invoices } from './20261129112513-invoices.js';
import { migration as sameTenantReferences } from './20261129113000-same-tenant-references.js';
import { migration as journal } from './20261129114500-journal.js';
import { migration as bank } from './20261129150000-bank.js';
import { migration as decisions } from './20261129180000-decisions.js';
import type { Migration } from './types.js';

// In the order they are applied. A merged migration is never edited.
// Named by the time it was written: YYYYMMDDHHMMSS-what-it-does.ts.
export const migrations: Migration[] = [
  foundation,
  masterData,
  rawRecordFields,
  invoices,
  sameTenantReferences,
  journal,
  bank,
  decisions,
];
