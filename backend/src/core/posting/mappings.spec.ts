import { BUILT_IN_MAPPINGS } from './mappings.js';

describe('BUILT_IN_MAPPINGS', () => {
  it('maps the thirteen descriptions that have one obvious account', () => {
    expect(Object.keys(BUILT_IN_MAPPINGS)).toHaveLength(13);
  });

  it('maps to four-digit expense accounts only', () => {
    for (const account of Object.values(BUILT_IN_MAPPINGS)) {
      expect(account).toMatch(/^[56]\d{3}$/);
    }
  });

  it.each([
    ['Beratung Digitalisierung'],
    ['AWS Cloud Services Rechnung'],
    ['Schulung + Reise'],
    ['Wartung und Lizenz Paket'],
    ['Hetzner Server Miete'],
  ])('leaves %s to the finance lead', (description) => {
    expect(BUILT_IN_MAPPINGS[description]).toBeUndefined();
  });
});
