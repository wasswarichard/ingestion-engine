/**
 * The check made before the application starts loading by itself: is the
 * export there, and is it complete? The answer is a sentence for the
 * person who started the system, with what to do about it.
 */
import { readdir } from 'node:fs/promises';
import { planExport } from '../core/files/export-files.js';

const WHAT_TO_DO =
  'Put the export you received next to docker-compose.yml as the folder "export" and start again.';

/**
 * Says what is wrong with the export folder.
 *
 * @returns Null when the folder holds every file of the first export. For
 *   a folder that is missing, holds none of the files or lacks some, what
 *   is wrong and what to do. File names only: nothing of any file is read.
 */
export async function exportProblem(exportDir: string): Promise<string | null> {
  let names: string[];
  try {
    names = await readdir(exportDir);
  } catch {
    return `The export folder ${exportDir} does not exist. ${WHAT_TO_DO}`;
  }
  const plan = planExport(names);
  if (plan.missing.length === 0) {
    return null;
  }
  // A fresh checkout holds the folder with its README only, and Docker
  // creates the folder when it is not there: both mean "nothing was put
  // there yet", which is said differently from "a file is missing".
  const nothing = plan.missing.length === plan.batches[0].files.length;
  return nothing
    ? `The export folder ${exportDir} holds none of the export's files. ${WHAT_TO_DO}`
    : `The export in ${exportDir} is incomplete. Missing: ${plan.missing.join(', ')}. ${WHAT_TO_DO}`;
}
