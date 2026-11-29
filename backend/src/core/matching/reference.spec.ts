import { referencedInvoices } from './reference.js';

describe('referencedInvoices', () => {
  it.each([
    ['RE-2026-00041', ['RE-2026-00041'], true],
    ['ER-L00124-01377', ['ER-L00124-01377'], true],
    ['  RE-2026-00041  ', ['RE-2026-00041'], true],
    // Without the first hyphen: read as the number, but not "exact".
    ['RE2026-00277', ['RE-2026-00277'], false],
    ['Zahlung RE-2026-01150 danke', ['RE-2026-01150'], false],
    ['Zahlung RE2026-01150 danke', ['RE-2026-01150'], false],
    ['Rechnung RE-2026-00041.', ['RE-2026-00041'], false],
    [
      'RE-2026-00533 + RE-2026-00791',
      ['RE-2026-00533', 'RE-2026-00791'],
      false,
    ],
    ['RE-2026-00791, RE-2026-00533', ['RE-2026-00791', 'RE-2026-00533'], false],
    [
      'ER-L00124-01377 und RE-2026-00041',
      ['ER-L00124-01377', 'RE-2026-00041'],
      false,
    ],
    // Named twice: once.
    ['RE-2026-00041 RE-2026-00041', ['RE-2026-00041'], false],
    ['RE-2026-00041 / RE2026-00041', ['RE-2026-00041'], false],
  ])('reads %j', (reference, numbers, exact) => {
    expect(referencedInvoices(reference)).toEqual({ numbers, exact });
  });

  it.each([
    [null],
    [''],
    ['Rechnung'],
    ['Kontoführung'],
    ['Rückerstattung Gutschrift'],
    // Too few or too many digits, or part of a longer word.
    ['RE-2026-0004'],
    ['RE-2026-000411'],
    ['RE-26-00041'],
    ['XRE-2026-00041'],
    ['ER-K00124-01377'],
    ['ERL00124-01377'],
    ['re-2026-00041'],
  ])('finds no invoice number in %j', (reference) => {
    expect(referencedInvoices(reference)).toEqual({
      numbers: [],
      exact: false,
    });
  });
});
