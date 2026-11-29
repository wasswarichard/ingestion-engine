# Design document

**Final version, 2026-11-29.** It says how the system works and why it is
shaped that way. It was first written before the pipeline and corrected
with each increment; where the build differs from the first plan, the
section says "as built". The numbers are those of the real export and can
be regenerated ([results.md](results.md)). Sources: the task in `requirements/`, what the data says in
[data-findings.md](data-findings.md), what the user needs in
[customer.md](customer.md), and the reasons in [decisions.md](decisions.md).

## 1. What the system has to guarantee

Five properties drive every choice below. Each one is checked by a command
(`npm run verify`), not only claimed.

1. **Nothing is lost.** Every row of every file ends in a named outcome,
   and the outcomes add up to the row count.
2. **Every number has a path to its source.** From a balance to its
   bookings, to the rule that made each booking, to the row, to the file
   and line.
3. **Loading again changes nothing.** The same file twice, the second
   export twice, or a run that is killed and restarted, all give the same
   books.
4. **The books reconcile.** Every entry balances; the receivables and
   payables accounts equal the open items; the bank total equals what is
   booked plus what waits for a decision.
5. **The system does not guess.** A rule decides, or a person decides.
   What waits for a person is not booked, and is shown as waiting.

## 2. The parts

One image, two processes. The application serves the JSON API under
`/api` and the built React application on the same origin, and puts loads
on a queue. The worker takes them off the queue and runs the import
pipeline. PostgreSQL 16 holds all state. Redis holds the queue: which
batch of which tenant is to be loaded, and nothing of the export. The
export folder is mounted read-only. Nothing is published beyond localhost
and nothing calls out.

The backend has one module per concern:

| Module | Owns |
| --- | --- |
| `core` (plain functions, no framework) | parsing, money, validation, invoice versions, posting rules, matching rules, what an answer to a question may be |
| `db` | Sequelize models, the tenant transaction helper, the migration runner |
| `pipeline` | runs, the six stages, resume, the batched writes |
| `jobs` | the queue, the worker, retries, the lock per tenant |
| `decisions` | the questions, the preview of an answer, applying and changing it |
| `reports` | balances, open items, quality, lineage, the results file |
| `books`, `quality`, `lineage`, `loads` | the API over the reports and the loads |
| `http` | roles, validation of input, the one shape of an error, the API description |
| `verify` | the fourteen checks of the result |
| `startup`, `health`, `logging` | the check for the export, liveness and readiness, structured logs |

A rule about accounting or about the data lives in `core` and can be tested
with a table of inputs and outputs. Everything else arranges calls to it.

## 3. The data model

Every table has `tenant_id`, and row-level security limits every query to
the tenant of the current transaction. Money is `BIGINT` cents.

**Evidence: what arrived.**

| Table | Holds | Key and constraints |
| --- | --- | --- |
| `import_run` | one load of one batch of files: status, times | at most one unfinished run per tenant |
| `run_stage` | each stage of a run: status, times, counts, error | unique (run, stage) |
| `source_file` | name, kind, size, SHA-256, detected encoding, row count | unique (tenant, sha256) |
| `raw_record` | one row as it arrived: file, line, raw text, the hash of that text, and its values by column name (split once at landing); and its outcome, written once: `loaded`, `duplicate` (of which row) or `rejected` (why) | unique (file, line) |
| `issue` | a finding about one source row: a stable code, a severity (info, warning, error) and what is needed to explain it, never the offending value | unique (row, code) |

**Master data.**

| Table | Holds | Key |
| --- | --- | --- |
| `partner` | the partner as exported, nullable where the export is empty; `merged_into` after a merge decision | unique (tenant, partner_no) |
| `account` | the customer's chart | unique (tenant, number) |
| `fx_rate` | date, currency, rate scaled by 10,000 | unique (tenant, date, currency) |
| `account_mapping` | supplier description to expense account, and where the mapping came from (built in, or a decision) | unique (tenant, description) |

**Documents.**

| Table | Holds | Key |
| --- | --- | --- |
| `invoice` | the invoice as an identity: number, direction, partner | unique (tenant, invoice_no) |
| `invoice_version` | one state of that invoice: dates, currency, net, VAT, gross, rate, kind, description, source status, the raw row, and `supersedes` (the version it replaces) | unique (invoice, content_hash) |
| `bank_transaction` | the transaction as exported, and its raw row | unique (tenant, tx_id) |

The valid version of an invoice is the one no other version supersedes.
"Replaced by a later version", the fourth outcome the finance lead sees, is
read from this chain; no row is updated to say it.

**The books.**

| Table | Holds | Key and constraints |
| --- | --- | --- |
| `journal_entry` | date, what it books (an invoice version or a bank transaction, exactly one), the rule, and `reverses` for a reversal | unique `idempotency_key` |
| `journal_line` | account, debit or credit in EUR cents; original currency, amount and the rate used; for lines on 1200 and 3300 the partner and, where there is one, the invoice | an entry's debits equal its credits, enforced by a deferred constraint trigger |
| `payment_match` | transaction, invoice, the amount in the invoice's currency, and the matching rule | unique (transaction, invoice) |

Open items are not stored. An invoice's open amount is the sum of the lines
on 1200 or 3300 that carry it; a line on those accounts with a partner but
no invoice is a credit or debt not yet assigned (an overpayment). That
makes "account 1200 equals the customer open items" true by construction.

**Decisions.**

| Table | Holds | Key |
| --- | --- | --- |
| `decision` | kind, a stable subject key (for example `expense_account:<description>`, `one_cent_difference`), the evidence shown, the proposal, and the current answer with who and when | one decision per subject key |
| `decision_answer` | every answer ever given to a decision, numbered; never changed | unique (decision, number) |

The subject key is a fact from the data, not a database id, so a decision
made once is found again after any re-run and on the next export.

### History is append-only

Raw rows, invoice versions and journal entries are inserted and never
changed or deleted. Two things are written exactly once after insert: a
raw row's outcome, and a run's and a stage's status. A decision's current
answer can be replaced; every answer ever given is kept beside it.
A correction to the books is always two new entries: a reversal that names
the entry it reverses, and the new entry.

## 4. The pipeline

A **batch** is the set of files of one export. The first batch is the five
files of the first export; each `invoices_delta_<date>.csv` is a later
batch, in date order. Starting the system loads the first batch. A later
batch is started by the finance lead, so the arrival of the second export
is something they do and watch, with the before and after in view.

A run takes one batch through six stages. Each stage reads committed
state, writes in its own transaction, and can be repeated without effect.
Checking the result is not a stage: `verify` and the reports read what the
stages wrote. The name in brackets is the stage's name in `run_stage`.

| Stage | Does | Idempotent because |
| --- | --- | --- |
| 1 Land (`land`) | reads and checks every file of the batch first, then registers each file and stores every row raw, one transaction per file | file hash is unique; (file, line) is unique |
| 2 Parse (`parse`) | accounts, partners and rates: each row validated by a pure function, loaded or rejected with its findings | natural keys; finding (row, code) is unique |
| 3 Resolve (`resolve`) | invoices and their versions; duplicates and corrections across exports | invoice number, and the version's content hash |
| 4 Post (`post`) | journal entries for valid versions that have a rule; reversal and new entry when a version is superseded | the entry's idempotency key |
| 5 Match (`match`) | loads the bank statement, matches each transaction to invoices, books payments and fees | (transaction, invoice) is unique; the entry's key |
| 6 Decide (`decide`) | raises the questions the waiting items call for | one decision per subject key |

Two hashes do different jobs. A raw row's hash is of its text exactly as
it arrived, taken at landing, before anything is interpreted; equal hashes
mean the same line was sent twice. An invoice version's content hash is
taken after normalisation (dates to ISO, numbers to
cents, surrounding spaces removed). Two rows that differ only in date
format therefore have the same hash and are duplicates, and the second
export's 60 unchanged rows are recognised without comparing fields.

### Versions

Rows of one invoice number are handled together. Same hash as a known
version: duplicate. Different content with source status `corrected`: a new
version that supersedes the current one (rule from the findings, decision
D18). Any other differing row: both are kept and a decision asks which is
valid; this does not occur in this export and is not guessed.

## 5. Posting rules

Each rule has an id that is stored on the entry and shown to the user. The
accounts are the customer's own; a rule can only name an account that is in
their chart.

| Rule | When | Entry |
| --- | --- | --- |
| `OUT-19` | outgoing, 19 percent | debit 1200 gross; credit 4400 net, 3806 VAT |
| `OUT-07` | outgoing, 7 percent | debit 1200; credit 4300, 3801 |
| `OUT-EU0` | outgoing, 0 percent, partner in another EU country | debit 1200; credit 4125 |
| `OUT-X0` | outgoing, 0 percent, partner outside the EU | debit 1200; credit 4120 (not used by this export) |
| `IN-19` | incoming, 19 percent, description has a mapping | debit the mapped expense account net, 1406 VAT; credit 3300 gross |
| `PAY-IN` | certain match, incoming payment | debit 1800; credit 1200 on the invoice |
| `PAY-OUT` | certain match, outgoing payment | debit 3300 on the invoice; credit 1800 |
| `PAY-OVER` | payment higher than the open amount | as `PAY-IN`, with the excess credited to 1200 on the partner without an invoice |
| `PAY-ACCT` | a payment that names no invoice, assigned to a partner by a decision | bank against 1200 (customer) or 3300 (supplier) on the partner, without an invoice |
| `…+FX` | any of the payment rules, in a foreign currency | the statement's amount at the rate of the booking date; the invoice is settled at its booked EUR amount (a part payment pro rata, the last one takes what is left); the difference goes to the account the finance lead chose |
| `FEE` | the bank's own fees | debit 6855; credit 1800 |
| `REVERSAL` | a version was superseded or a decision was changed | the original entry with sides swapped |

A credit note is the same rule with the sides swapped and positive amounts.
The rate decides the revenue account; the partner's country matters only at
0 percent. So the customer without a country, whose invoices all carry
German VAT, posts without waiting for its master data to be completed.

**US dollars.** An amount in USD becomes EUR cents as
`usd_cents × 10,000 / rate`, rounded to the nearest cent with a half going
away from zero, with the rate of the invoice
date for an invoice and of the booking date for a payment, falling back to
the previous business day. Original amount, rate and rate date are stored
on the line.

### What waits instead of being booked

Following property 5, an item that needs a decision is not booked with a
guess. It waits, visibly, and is booked when the decision is made:

| Waiting | Unlocks | Decisions needed |
| --- | --- | --- |
| Supplier invoices whose description has no mapping | 136 invoices, then their payments | 5 |
| Invoices where gross is a cent away from net plus VAT | 24 invoices | 1 |
| USD payments (the exchange-rate difference has no account) | 38 payments | 1 |
| Payments that name no invoice | 33 payments | 33, with a partner proposed for 15 |
| Zero-rated invoices to a partner without a country | none in this export | 1 per partner |

So a small number of decisions each unlock many bookings, and the finance
lead sees the books fill in as they decide. Four kinds of decision block
nothing, because the facts are booked either way and only the follow-up is
open: the overpayments (one decision for all), each invoice that was
reduced after it had been paid in full (4), the partner listed twice, and
the country of the partner without one. Their answers are recorded for the
reports; the last two also change how master data is read (which partner
record stands for both; which country applies to a zero-rated invoice),
without changing the partner rows as exported.

Applying a decision is one transaction: store the answer (for a mapping,
also the rule row, which names the decision), then run the Post, Match and
Decide steps. Because those steps are idempotent, "apply" is the same code
path as the pipeline and cannot book anything twice. The decision row is
locked first, so the same answer sent twice at the same moment books once.

The preview runs that same transaction and rolls it back, so it cannot
differ from what applying does. What it returns is counts and the accounts
whose balance changes, before and after.

An answer can be replaced. The new answer is stored beside the old one;
the live bookings made under the old answer are reversed and booked again
under the new one, in the same transaction. Payments already matched to
those invoices stay where they are. A changed account for exchange-rate
differences is the one case that does not go back through matching: each
payment is reversed and booked again line for line, with only that account
replaced, so what the payment paid cannot change.

## 6. Matching rules

| Rule | When | Result |
| --- | --- | --- |
| `M-EXACT` | the reference is one invoice number; amount equals the open amount | certain |
| `M-NORM` | one number found after normalisation (missing hyphen, inside a sentence) | certain |
| `M-SUM` | several numbers; amount equals the sum of their open amounts | certain, one match per invoice |
| `M-PART` | one number; amount lower than the open amount | certain; the remainder stays open |
| `M-OVER` | one number; amount higher | certain for the invoice; excess per `PAY-OVER`, and a decision |
| `M-FEE` | no number; the bank's fee text and no counterparty account | booked by `FEE` |
| none | no number otherwise | a decision; a partner is proposed only when the shortened name fits exactly one |

A reference is normalised by one function with one test table. A match also
requires the direction to fit (incoming pays outgoing invoices) and the
currency to be the invoice's. Whatever fails those goes to a decision
rather than to the nearest rule.

## 7. Running, failing, resuming

- **Status.** `import_run` and `run_stage` are the truth about a load; the
  interface reads them. A stage is `pending`, `running`, `done` or
  `failed`, with counts and, on failure, the reason. The job in the queue
  is only the instruction to do the work and is removed when it ends.
- **Queued once.** A load is one job whose id is the tenant and the batch
  (BullMQ on Redis), so starting it twice queues it once.
- **Safe to run again.** Each stage is one transaction and a finished
  stage is skipped. Everything below rests on that: a retry, a second
  delivery or another worker can only continue, never repeat.
- **A failed attempt.** An unexpected error is tried again, three times in
  all, waiting 5 seconds and then 10. An error in a file (a `StageFailure`)
  is not tried again: trying again does not repair a file. After the last
  attempt the run is `failed` with a reason, and can be started again.
- **A crash.** A worker renews its claim on the job while it works. When
  it stops, the claim runs out and another worker takes the job over
  (within about a minute at the default 30 seconds). The stage that was
  interrupted had not committed, so it is done again from its start.
- **One load per tenant at a time.** The worker holds a PostgreSQL
  advisory lock for the tenant while it works; the database releases it
  when the worker's connection ends, however it ends. A second load of the
  same tenant waits and looks again; that is not counted as an attempt.
- **The order of exports.** A later export corrects an earlier one, so it
  is refused, with a reason, until every earlier one is loaded.
- **One process migrates.** The application applies migrations when it
  starts. The worker changes nothing and waits until the schema is the one
  its code expects.
- **A bad file.** A missing column, an unreadable encoding or broken JSON
  fails the Land stage before anything else is written. The message names
  the file, what was expected and what kind of thing was wrong, never the
  text that was found. A bad row, in contrast,
  is rejected on its own and the load continues.
- **What the customer sees.** That it failed, where, why, that nothing is
  half-booked, and one button: try again.
- **Starting.** One command builds, migrates, loads the first export and
  serves the interface. Without the export the application says which
  files are missing and does not start; a restart loads nothing twice.

### How long a load takes

As built, a stage decides row by row in memory and writes in a few
statements of up to 500 rows each, inside its one transaction. The first
export (3,514 rows, 1,690 invoices, 1,362 bank transactions) loads in 2.7
seconds with 1,031 statements. Before that change it took 19.0 seconds
and 18,867 statements, one or more per row. The tables a stage wrote are
analysed after it, so the next stage's queries are planned on real
counts.

### Logging

One JSON line per event on standard output, written through NestJS's
logger: start-up, the migrations applied, every HTTP request (method, path
without query string, status, duration), and from the pipeline increments
on, every run and stage (start, finish with counts, failure with the
reason). The log is for the people who operate the system; the finance
lead reads run status in the interface, from the same tables.

Because the log leaves the database's access rules behind, it follows a
stricter one: ids and counts only. Three things enforce it: statements to
the database are not logged; requests are logged without query, headers or
body; and the logger masks a fixed list of field names wherever they occur
in a logged object.

## 8. Who may read what

- The data is in a local database and in the mounted folder; nothing else
  stores it and nothing sends it anywhere.
- Two roles, enforced in the API: `finance_lead` reads everything, starts
  loads and decides; `tax_advisor` reads the books, the open items and the
  lineage, and cannot start or decide anything.
- As built, no bank account number is shown to the tax advisor at all:
  the books, the open items and the lineage name partners by number and
  sources by file and line. The first plan masked the numbers to their
  last four characters; there turned out to be nothing to mask. The
  questions, which only the finance lead sees, show what is needed to
  answer them.
- Input is checked at the edge of the API (types, ranges, dates), and
  every refusal has the same shape: a code, a sentence, and the fields
  concerned.
- There is no sign-in in this version. The role is chosen in the interface,
  sent with every call in the header `x-role`, and the system is reachable
  only from its own machine. A call without a role is refused (401); a
  role that may not do something is refused (403). This is the first
  thing to replace before a second user exists.
- Tenant isolation is in the database, not in the queries: a query that
  forgets its filter still returns only its tenant's rows.

## 9. Where a model would fit, and where it does not

Nothing in version 1 calls a model. The findings show why it is not
needed: 18 descriptions cover every supplier invoice, and every payment
reference is either an invoice number in one of four shapes or not there at
all. Rules a person can read handle that.

A model becomes useful when descriptions are free text in the thousands.
Then: the model suggests an account; the suggestion goes into the same
decision queue as any other proposal; a person approves; the approval is
stored as a mapping; the mapping is what posts. The model never writes to
the books, sees only the description text and the chart, and could be
measured by how often its proposal is accepted unchanged.

As built, this is unchanged: nothing calls a model. The questions that a
model would otherwise have guessed at are the 47 the finance lead is
asked, each with its evidence and, where a rule can give one, a proposal.

## 10. Alternatives rejected

| Alternative | Why not |
| --- | --- |
| Generated migrations (Prisma, or `sequelize.sync()`) | The schema carries the guarantees: unique keys, the balance trigger, row-level security. It should be written and reviewed, not derived. |
| No ORM, SQL only | My first proposal; overruled. An ORM serves the ordinary reads and writes; reports stay in SQL. |
| SQLite | No row-level security, weaker constraints, and not the database the product runs on. |
| Updating invoices and bookings in place | It would erase what was booked before a correction. |
| A status column per invoice instead of a journal | "Paid" is then a claim; with a journal it is a sum that can be checked. |
| Booking unclear items with a default account | The books would look complete and hide what nobody reviewed. |
| A model to match payments or pick accounts | Not needed for this data, and not defensible to a tax advisor. |
| A queue alone to guarantee "once" | A queue delivers at least once. What makes a second delivery harmless is the idempotent stage, and what keeps two loads of a tenant apart is a lock in the database, where the data is. |
| Storing only parsed values | The raw row is the evidence and costs little. |
| A separate web server for the interface | One origin, one port, one command. |

## 11. How it is checked

A claim in this document is backed by something that runs.

| What | How | State |
| --- | --- | --- |
| The five guarantees of section 1 | `npm run verify`: loads the export into a database of its own and runs fourteen checks, among them that every entry balances, that the bank account in the books agrees with the statement to the cent, that everything that waits is accounted for, and that loading everything a second time changes nothing | 14 of 14 pass |
| The rules | tables of inputs and outputs for every pure function in `core` | 797 tests |
| What else needs no database | logging, the check of input, the shape of an error, the settings | 127 tests |
| The database and the queue | tests against real PostgreSQL and Redis, each test file in a database of its own: constraints, the balance trigger, tenant isolation, a load killed and taken over, two loads of one tenant | 442 tests |
| The interface | each screen in its loading, error, empty and filled state, and each action | 132 tests |
| That the built parts fit together | `npm run smoke`: the built application and worker on a small invented export, walked through in a headless browser: the load, a figure followed to the line of its file, an answer previewed and given, the books before and after, the tax advisor's view | 1 walk of 7 steps |
| That the tests would notice a wrong rule | mutation testing of `core`: 2,027 small changes to the code, each run against the tests | 97.73 percent noticed; the 46 others are named, each with the reason no test can tell it apart (D97) |
| That every line runs in a test | coverage, with a gate at 90 percent | 100 percent in both applications |
| The numbers of the result | `npm run results` writes [results.md](results.md) from the same load, counts and totals only | regenerated for the hand-in |

What is not checked by a machine: that the posting rules are the right
ones for this company. They are the customer's chart and the tax
advisor's judgement, written down so both can read them (section 5).

## 12. What changes as the customer and the data grow

Today: one customer, 3,659 rows in six files, 7,014 journal lines, a
first load in under 3 seconds, every balance summed on request. Below is
what bends first as each of these grows, and what is already in place
for it.

- **More customers.** Tenant isolation is already in every table and
  enforced by the database. What is specific to Nordlicht today (the file
  names, the column names, the description mappings) becomes an import
  profile per tenant; `core` already takes these as inputs. The posting
  rules name accounts of one chart (SKR04); a second chart is a second
  set of rule rows, not new code.
- **Other source systems.** One adapter per system turns its export into
  the same typed rows. Everything after the Parse stage is unchanged.
- **Larger files.** The first limit is memory: a stage reads a batch's
  rows at once. At some hundred thousand rows reading becomes streaming,
  landing uses `COPY`, and a stage works in chunks with its position
  stored in `run_stage`, so a resume continues inside a stage, not at its
  start. The writes are batched already (section 7).
- **Many loads at once.** More worker containers of the same image; the
  queue and the lock per tenant already allow it, and two tenants never
  wait for each other.
- **Large books.** `journal_line` is partitioned by tenant and year;
  balances that are summed on every request today become maintained
  totals, still verifiable against the lines. The lists are paged by the
  server already.
- **Many questions.** 33 of the 47 questions are single payments. With
  ten times the data that is the screen that stops working first: the
  questions need grouping by partner, and an answer that applies to all
  of one kind.
- **Free-text descriptions.** 18 descriptions cover every supplier
  invoice today. In the thousands, a rule table no longer does; that is
  where a model proposes and a person approves (section 9).
- **Real users.** Sign-in, roles per person, and a record of who looked
  at what and who decided what, by name.
- **Handing over to the tax advisor.** An export in the format their
  software reads, built on the same journal.
- **Operations.** Run status and failures to monitoring; backups; a
  documented recovery for a failed migration; the schema change run as
  its own step before the new version starts, not by the application.
