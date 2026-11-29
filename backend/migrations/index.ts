import { migration as m001 } from './001-foundation.js';
import { migration as m002 } from './002-master-data.js';
import { migration as m003 } from './003-raw-record-fields.js';
import { migration as m004 } from './004-invoices.js';
import { migration as sameTenantReferences } from './20261129113000-same-tenant-references.js';
import { migration as journal } from './20261129114500-journal.js';
import type { Migration } from './types.js';

// Every migration, in the order it is applied. A new migration is a new
// file and a new line here; a merged migration is never edited.
//
// A file is named by the time it was written, as Sequelize's own tool names
// them: YYYYMMDDHHMMSS-what-it-does.ts. The first four predate that rule.
export const migrations: Migration[] = [
  m001,
  m002,
  m003,
  m004,
  sameTenantReferences,
  journal,
];
