import { migration as m001 } from './001-foundation.js';
import { migration as m002 } from './002-master-data.js';
import { migration as m003 } from './003-raw-record-fields.js';
import { migration as m004 } from './004-invoices.js';
import type { Migration } from './types.js';

// Every migration, in the order it is applied. A new migration is a new
// file and a new line here; a merged migration is never edited.
export const migrations: Migration[] = [m001, m002, m003, m004];
