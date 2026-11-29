import { migration as m001 } from './001-foundation.js';
import type { Migration } from './types.js';

// Every migration, in the order it is applied. A new migration is a new
// file and a new line here; a merged migration is never edited.
export const migrations: Migration[] = [m001];
