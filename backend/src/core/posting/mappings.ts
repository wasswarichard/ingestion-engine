/**
 * The expense accounts known before the finance lead decides anything. Data
 * for the invoice posting rules (Post stage); core layer: no NestJS, no
 * database.
 */

/**
 * The expense account by supplier invoice description, for descriptions
 * with one obvious account in this customer's chart (docs/data-findings.md,
 * Q7). Anything else waits for a decision: there is no default account.
 */
export const BUILT_IN_MAPPINGS: Record<string, string> = {
  'Bewirtung Kundentermin': '6640',
  'Rohmaterial Stahlprofile': '5400',
  'Druckerpatronen und Ordner': '6815',
  'Kfz-Versicherung Transporter': '6520',
  'Telefon und Internet': '6805',
  'Bürobedarf Papier Toner': '6815',
  'Messestand Hannover': '6600',
  'Rechtsberatung Vertrag': '6825',
  'Miete Lagerhalle': '6310',
  'Nebenkosten Büro': '6320',
  'Diesel Tankkarte': '6530',
  'Schrauben und Kleinteile': '5400',
  'Steuerberatung Jahresabschluss': '6827',
};
