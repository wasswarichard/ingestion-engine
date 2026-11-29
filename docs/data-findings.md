# Data findings

What the export says, found by profiling the six files on 2026-11-29 before
any pipeline code. Every finding has a count and, where it helps, one
example as `file:line`. Rows are cited by id and line only; no name, e-mail
address or bank account number appears here.

This document is the specification of the data's problems. Each finding
ends in one of three outcomes:

- **Rule**: the data itself settles it; the engine applies a named rule.
- **Decision**: only the finance lead can settle it; it goes to their queue.
- **Note**: booked as exported and pointed out to the tax advisor.

How it was produced: throwaway scripts read the files on the developer's
machine and printed counts, ids and line numbers. They are not part of the
system. The engine will produce the same counts from its own tables; where
it disagrees with this document, one of the two is wrong and
`docs/results.md` will say which.

Line numbers count the header as line 1. For the bank file they point to
the line on which the transaction starts (its opening brace), which is
also the line number the system stores for it.

## 1. The files

| File | Encoding and format | Rows |
| --- | --- | --- |
| `partners.csv` | Latin-1 (the only one that is not UTF-8), comma, CRLF | 161 |
| `invoices.csv` | UTF-8, semicolon, CRLF, German numbers (`7.912,86`) | 1,732 |
| `invoices_delta_2026-10-31.csv` | as above | 145 |
| `bank_transactions.json` | UTF-8, amounts as strings with a point | 1,362 |
| `fx_rates.csv` | UTF-8, comma, CRLF | 234 |
| `chart_of_accounts.csv` | UTF-8, comma, CRLF | 25 |

Reading `partners.csv` as UTF-8 does not fail; it silently replaces every
umlaut. **Rule:** the encoding is detected per file and recorded with it.

## 2. Partners (161: 101 customers `K…`, 60 suppliers `L…`)

| Finding | Count | Example | Outcome |
| --- | --- | --- | --- |
| The same partner listed twice: same VAT id, same bank account, name differs by a trailing space | 1 pair | K00004 `partners.csv:5`, K00161 `partners.csv:162` | Decision: merge. K00161 has no invoices, so merging moves no booking. |
| No country | 1 | K00018 `partners.csv:19` | Decision, proposal "DE" (see Q6). |
| VAT id of impossible length | 1 | K00043 `partners.csv:44` | Warning. All 9 of its invoices are domestic with VAT, so no booking depends on the id. |
| VAT id `n/a` on a customer in another EU country | 1 | K00059 `partners.csv:60` | Note for the tax advisor: its 11 invoices are zero-rated, which presupposes a valid VAT id. |
| No city | 16 | | Accepted; not needed for the books. |
| Same name, different VAT id and bank account | 14 groups | | Rule: never merged by name. |
| Bank account number fails its checksum | 160 of 161 | | Warning only. Rejecting on it would reject the file. |

All 60 suppliers are German. Of the 101 customers, 84 are German, 7 AT,
4 FR, 2 NL, 2 PL, 1 DK, and 1 has no country.

## 3. Invoices

Outgoing `RE-…` to customers, incoming `ER-…` from suppliers. No invoice
names an unknown partner; no outgoing number belongs to a supplier or the
reverse; no due date lies before the invoice date.

### 3.1 The first export (`invoices.csv`, 1,732 rows, 1,690 numbers)

| Finding | Count | Example | Outcome |
| --- | --- | --- | --- |
| `Datum` in ISO format instead of German | 156 rows | `invoices.csv:6` | Rule: both formats are read; the format is not part of a row's content. |
| The same number twice, rows identical | 24 numbers | RE-2026-00828 `invoices.csv:22` and `:309` | Rule: second row is a duplicate. |
| The same number twice, rows differ only in date format | 6 numbers | | Rule: duplicate. |
| The same number twice, one row `open`, one `corrected`, amounts differ | 12 numbers | RE-2026-00571 `invoices.csv:17` and `:1441` | Rule: the `corrected` row is the valid version (see Q1). |
| Net plus VAT is one cent less than gross | 28 rows, 25 numbers, across both exports | `invoices.csv:89` | Decision (see 3.4). |

Expected states for this file: 1,690 loaded, 30 duplicates, 12 replaced by
their corrected version, 0 rejected. 1,690 + 30 + 12 = 1,732.

### 3.2 The second export (`invoices_delta_2026-10-31.csv`, 145 rows)

| Finding | Count | Outcome |
| --- | --- | --- |
| New invoice numbers | 80 | Loaded. |
| Known number, row identical to the first export | 48 | Duplicate: nothing changes. |
| Known number, differs only in date format | 12 | Duplicate: nothing changes. |
| Known number, now `corrected` with a lower amount (10 percent) | 5 | New version; reversal and new booking (see Q1). |

80 + 48 + 12 + 5 = 145. Together the two exports hold 1,770 invoice
numbers: 1,320 outgoing, 450 incoming.

### 3.3 Amounts, VAT and currency

- **VAT is always exact:** in all 1,877 rows VAT equals net times rate,
  rounded to the cent.
- **Credit notes:** 40, all with negative amounts and their own numbers.
  None is referenced by a bank transaction. **Rule:** booked like an
  invoice with the signs of the source; they reduce the partner's balance.
- **VAT rates on outgoing invoices:** 19 percent; 7 percent on 260 invoices
  (see Q5); 0 percent on 187, every one to a customer in another EU country
  (AT 84, FR 41, PL 30, NL 20, DK 12). No customer outside the EU exists,
  so account 4120 is not used by this export.
- **Incoming invoices:** all at 19 percent, 18 distinct descriptions (Q7).
- **US dollars:** 55 invoices, all outgoing; 50 zero-rated, 5 with 19
  percent to K00018 (Q4, Q6).

### 3.4 One cent between net, VAT and gross (28 rows)

In 28 rows gross is exactly 0.01 higher than net plus VAT. VAT is correct
in each of them, so the cent sits in the gross. Of the 23 that were paid,
20 were paid at the stated gross (the other three are a half payment, an
overpayment and a corrected pair). So the customer owes, and paid, the
gross as written.

**Decision:** an entry must balance, and the chart has no rounding account.
Proposal: the receivable or payable is booked at the stated gross, VAT as
stated, and the cent is added to the revenue or expense line; each such
entry is marked. Total effect: 0.28.

## 4. Bank statement (1,362 transactions, 2026-01-05 to 2026-11-15)

944 incoming, 418 outgoing. 1,324 in EUR, 38 in USD. Every transaction id
is unique. No reference names an invoice that does not exist, no invoice is
named by two transactions, and no payment comes from an account other than
the invoice partner's. Incoming payments always name outgoing invoices and
outgoing payments incoming ones.

### 4.1 How transactions name invoices

| Reference | Count | Example | Outcome |
| --- | --- | --- | --- |
| Exactly one invoice number | 1,133 | | Rule. |
| One invoice number inside a sentence | 90 | TX000393 `:355` | Rule: the number is extracted. |
| One invoice number without its first hyphen (`RE2026-…`) | 52 | TX000508 `:335` | Rule: normalised, then matched. |
| Both: no hyphen, inside a sentence | 5 | | Rule. |
| Two invoice numbers | 19 | TX000914 `:115` | Rule: in all 19 the amount equals the sum of both invoices. |
| No invoice number | 63 | | See 4.3. |

### 4.2 Do the amounts agree? (1,299 transactions that name invoices)

| Finding | Count | Example | Outcome |
| --- | --- | --- | --- |
| Amount equals the invoice's valid amount | 1,202 | | Rule: matched, certain. |
| Two invoices, amount equals their sum | 19 | | Rule: matched, certain. |
| Amount is exactly half of the invoice | 55 | TX000110 `:165` | Rule: payment booked, the other half stays open (Q2). |
| Amount is exactly 10.00 more than the invoice | 18 | TX000225 `:1025` | Decision (Q3). |
| Invoice was reduced by the second export after it had been paid in full | 4 | RE-2026-00194 | Decision (Q1). |
| Invoice was reduced by the second export after half of it had been paid | 1 | RE-2026-00098 | Rule: still a partial payment; less remains open. |

1,202 + 19 + 55 + 18 + 4 + 1 = 1,299. Five payments are dated before their
invoice's date: a warning, not a reason to refuse the match.

### 4.3 Transactions that name no invoice (63)

| Reference text | Count | What else is known | Outcome |
| --- | --- | --- | --- |
| "Kontoführung" (account fee), from the bank itself | 30 | All outgoing, no counterparty account, total 372.98 | Rule: booked to 6855. |
| "Rechnung" (invoice), incoming | 25 | Counterparty account belongs to no partner; name is a shortened company name | Decision (Q8). |
| "Rückerstattung Gutschrift" (refund of a credit note), outgoing | 8 | No counterparty account at all | Decision (Q8). |

### 4.4 Coverage

1,318 of 1,770 invoices are named by a payment; 452 are not (382 outgoing,
70 incoming) and remain open in full. All 21 transactions dated after the
second export name invoices that the exports contain.

## 5. Exchange rates and chart of accounts

- `fx_rates.csv`: one USD rate per business day, 2026-01-01 to 2026-11-27,
  quoted as USD per 1 EUR; no weekends, no holidays. 9 of the 55 USD
  invoices are dated on a day without a rate; 14 of the 38 USD payments are
  booked on one. **Rule:** the previous business day's rate, and the rate
  used is stored on the booking.
- `chart_of_accounts.csv`: 25 accounts. It has no account for exchange-rate
  differences, cash discount, rounding or payments that cannot be
  identified, and input VAT only at 19 percent (which is all the export
  needs).

## 6. The eight questions

**Q1. In an `open`/`corrected` pair, which row is valid?**
The `corrected` row. Of the 12 pairs in the first export, 10 were paid, and
all 10 at the corrected amount (5 percent higher than the open one); 2 are
unpaid. The order of the two rows in the file varies, so position decides
nothing. **Rule:** the `corrected` row replaces the `open` row.
The second export is different: its 5 corrections lower the amount by 10
percent, and by then 4 of the invoices had been paid in full at the old
amount and 1 at half of it. **Decision** for the 4: after the correction
these customers have paid more than they owe, and the finance lead decides
what happens to the difference. The fifth needs none: half of the old
amount is still less than the new one, so it stays a partial payment.

**Q2. Are underpayments cash discounts or partial payments?**
Partial payments. All 55 are exactly half of the invoice (34 to the cent,
21 where the half of an odd amount was rounded); none is a 2 or 3 percent
reduction. **Rule:** the payment is booked and the remainder stays open.

**Q3. Are overpayments the corrected amount of a pair?**
No. All 18 are exactly 10.00 above an invoice that has only one version.
**Decision:** the invoice is settled; the 10.00 stays visible as a credit
of that customer until the finance lead decides (refund, or keep).

**Q4. Which rate applies to a USD payment, and where does the difference
go?**
All 38 USD transactions name USD invoices and state the amount in dollars
(35 exactly the invoice's gross; the other 3 are among the half payments
and overpayments of section 4.2), on an account held in EUR. The statement does not show what arrived in EUR.
**Rule:** the payment is converted at the rate of its booking date.
**Decision:** the difference between that and the invoice-date amount is an
exchange-rate gain or loss, and the chart has no account for it. One
decision for all 38, shown with the total.

**Q5. Seven percent VAT on tools and services?**
260 outgoing invoices carry 7 percent. The same four descriptions appear at
19 percent, and 82 customers have invoices at both rates, so the rate
cannot be derived from product or customer. **Note:** booked as exported to
4300 and 3801, and listed for the tax advisor.

**Q6. The customer without a country (K00018)?**
Its VAT id has the German form, and all 12 of its invoices carry German VAT
(11 at 19 percent, 1 at 7), including 5 in USD. **Decision**, proposal:
Germany. The proposal changes no booking; it completes the master data.

**Q7. Which expense account for each supplier description?**
13 of the 18 descriptions (309 invoices) have one obvious account in the
chart. 5 descriptions (141 invoices) do not. **Rule** for the 13;
**decision** for the 5, one per description, not one per invoice.

| Description | Invoices | Account | |
| --- | --- | --- | --- |
| Bewirtung Kundentermin | 63 | 6640 Bewirtungskosten | rule |
| Rohmaterial Stahlprofile | 34 | 5400 Wareneingang | rule |
| Druckerpatronen und Ordner | 32 | 6815 Bürobedarf | rule |
| Kfz-Versicherung Transporter | 25 | 6520 Kfz-Versicherungen | rule |
| Telefon und Internet | 24 | 6805 Telefon | rule |
| Bürobedarf Papier Toner | 23 | 6815 Bürobedarf | rule |
| Messestand Hannover | 23 | 6600 Werbekosten | rule |
| Rechtsberatung Vertrag | 22 | 6825 Rechts- und Beratungskosten | rule |
| Miete Lagerhalle | 15 | 6310 Miete | rule |
| Nebenkosten Büro | 14 | 6320 Heizung und Nebenkosten | rule |
| Diesel Tankkarte | 13 | 6530 Laufende Kfz-Betriebskosten | rule |
| Schrauben und Kleinteile | 12 | 5400 Wareneingang | rule |
| Steuerberatung Jahresabschluss | 9 | 6827 Abschluss- und Prüfungskosten | rule |
| Beratung Digitalisierung | 37 | 6825 proposed | decision |
| AWS Cloud Services Rechnung | 30 | 6837 or 6835 | decision |
| Schulung + Reise | 27 | no training or travel account; 6300 proposed | decision |
| Wartung und Lizenz Paket | 25 | 6837 proposed | decision |
| Hetzner Server Miete | 22 | 6835 or 6837 | decision |

**Q8. Can the 33 unreferenced payments be assigned?**
Not by a rule. None comes from a partner's account, and none has the amount
of any open invoice (they range from 57.16 to 867.19). The shortened name
fits exactly one partner in 15 cases, two or three in 12, none in 6.
**Decision** for each, with the partner proposed only where exactly one
fits. Until decided they are reported as received or paid but not booked,
so the bank total still adds up.

## 7. What the finance lead will be asked

| Decision | How many |
| --- | --- |
| Merge the partner listed twice | 1 |
| Country of the partner without one | 1 |
| The cent between net, VAT and gross | 1, covering 28 rows |
| Account for five supplier descriptions | 5, covering 141 invoices |
| Invoices reduced after they were paid in full | 4 |
| Overpayments of 10.00 | 18, or 1 for all |
| Exchange-rate differences on USD payments | 1, covering 38 payments |
| Payments that name no invoice | 33 |

And for the tax advisor, as notes: 260 invoices at 7 percent; 11 zero-rated
invoices to a customer without a valid VAT id.

## 8. Corrections to the first profiling pass

The baseline in `plan.md` was written from a quicker pass and was wrong in
two places, both corrected there:

- It said the 38 transactions without a counterparty account were the 38
  USD payments. They are the 30 bank fees and the 8 refunds; the two
  counts happen to be equal.
- It said 547 invoices had no payment. That pass did not yet read
  references without a hyphen or with two numbers; the figure is 452.
