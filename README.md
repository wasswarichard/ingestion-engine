# Ingestion engine

The first version of an engine that moves a company's books from the export
of its old accounting system into new books: every invoice and payment
posted against the chart of accounts, matched against the bank statement,
and every number traceable to the source row it came from.

It is built for one customer and one export: Nordlicht Werkzeuge GmbH, a
fictional German tool wholesaler with about 100 customers and 60 suppliers.
The task is in [requirements/case-study.html](requirements/case-study.html);
the data is described in [export/README.md](export/README.md).

## Status

**2026-11-29.** The pipeline, the books, the API and the interface are
built, and one command runs all of it. [plan.md](plan.md) lists every
increment and ticks them off as they are merged; this section is updated
with each one.

| Part | State |
| --- | --- |
| Backend (NestJS) with a health endpoint, tests, lint, coverage gate | done |
| Frontend (React) with a status screen in three states, tests, coverage gate | done |
| One command: `docker compose up --build` builds, migrates, loads the first export and serves the interface; refuses to start without the export | done |
| Database connection, migration runner, first migration, tenant isolation | done |
| Logging: JSON lines, one per request, start-up and migrations | done |
| Reading values: dates, amounts, rates, encodings, CSV | done |
| Stage 1, landing: files by content hash, every row raw with its line | done |
| Stage 2, master data: partners, accounts and rates validated and loaded, issues recorded | done |
| Stage 3, invoices: validated, versioned, duplicates and corrections across both exports | done |
| Stage 4, the journal: posting rules, holds for what needs a decision, reversals for corrections | done |
| Stage 5, the bank statement: matching rules, payments and fees booked, holds for the rest | done |
| Decisions: raised from what waits, previewed, applied, changed; all eight kinds (expense accounts, the cent, exchange-rate differences, payments without an invoice, overpayments, reduced invoices, the duplicate partner, the missing country) | done |
| Background jobs: loads on a queue (BullMQ, Redis) with retries, takeover after a crash, one load per tenant at a time | done |
| Reports (trial balance, open items by age, quality, lineage to file and line) and the generated [results](docs/results.md) | done |
| API: loads, books, open items, quality, lineage, decisions; two roles, validated input, typed errors, readiness | done |
| Interface, overview: loads with their stages, start and retry, what loaded, what waits (Mantine) | done |
| Interface, books: trial balance, an account's lines, open items by age, an invoice's path to file and line; paged lists | done |
| Mutation testing of the pure rules (`backend/src/core/`): 97.73 percent, every survivor named in D97 | done |
| Interface, questions: the queue, one question with its evidence and proposal, a preview of what an answer does, the answer, and changing it | done |
| Smoke test: one walk through the built system in a headless browser, from the load to an answer that books (`npm run smoke`) | done |

## Who it is for

The finance lead of Nordlicht Werkzeuge. During onboarding they have one
goal: get the books into the new system and be able to stand behind every
number. They need to:

1. see their books: every invoice and payment posted, and the open items
   (who owes them, whom they owe);
2. know how good the result is: what loaded, what did not, what the system
   was unsure about;
3. decide what only they can decide, and see the effect of each decision;
4. show their tax advisor where any number came from.

## Run it

Requirements: Docker. Put the export folder you received next to this file
as `export/` (the data is not part of the repository, see "Customer data").

```bash
docker compose up --build
```

Then open <http://localhost:3000>. If port 3000 is taken:
`APP_PORT=3100 docker compose up --build`.

That one command does all of this, in order:

1. builds the image (backend and interface) and starts PostgreSQL and Redis;
2. starts the application, which brings the database to the current schema;
3. queues the load of the first export, which the worker runs: on the
   export this was built for it takes a few seconds, and the overview
   shows each stage as it finishes;
4. serves the interface and the API on port 3000.

The later export (`invoices_delta_<date>.csv`) is not loaded by itself. It
is new data arriving, so the finance lead starts it from the overview and
sees what it changes. Stopping and starting again loads nothing twice.

**Without the export it does not start.** If `export/` is missing, empty or
incomplete, the application says which files are missing and stops:

```text
Cannot start: The export in /app/export is incomplete. Missing: fx_rates.csv. Put the
export you received next to docker-compose.yml as the folder "export" and start again.
```

To start from nothing again (this deletes the loaded books and every
answer given, not the export):

```bash
docker compose down -v
```

No `.env` file is needed. Every setting, with its default and what it
does, is listed in [.env.example](.env.example); copy it to `.env` to
change one. `docker compose logs -f worker` shows each stage of a load.

The API is documented at <http://localhost:3000/api/docs> (Swagger; the
OpenAPI document is at `/api/docs-json`). The page is served by the
application itself and loads nothing from another server.

Every call names who is asking in the header `x-role`: `finance_lead`
(reads everything, starts loads, decides) or `tax_advisor` (reads the
books, the open items and the path of a number). There is no sign-in in
this version; see "Left out". For example:

```bash
curl -H 'x-role: tax_advisor' http://localhost:3000/api/books/trial-balance
```

## Develop and test

Requirements: Node 24 (`nvm use` reads `.nvmrc`) and Docker for the
database. The backend tests run against real PostgreSQL: each test file
creates its own database on the Compose server and drops it afterwards.

```bash
docker compose up -d db redis   # PostgreSQL on 127.0.0.1:54329, Redis on 127.0.0.1:63799
npm run setup        # install backend and frontend dependencies
npm run typecheck    # TypeScript, both applications
npm run lint         # oxlint, and prettier on the backend
npm run test         # backend unit, database, queue and HTTP tests; frontend tests
npm run coverage     # the same, failing under 90 percent (it stands at 100)
npm run build        # production builds
npm run verify       # load export/ into a scratch database and check the books
npm run results      # write docs/results.md from the same scratch load
npm run mutation     # Stryker on the pure rules (backend/src/core), about a minute; fails under 90 percent
npm run smoke        # build, then one walk through the whole system in a headless browser, about ten seconds
```

`npm run smoke` starts the built application and worker on a database of
its own with a small invented export, and removes both afterwards; it
does not touch a running installation or `export/`. The first run
downloads Playwright's headless Chromium (about 100 MB) into the user's
cache.

To work on both applications with reload:

```bash
npm run start:dev --prefix backend     # API on http://localhost:3000
npm run dev --prefix frontend          # UI on http://localhost:5173
```

The UI always calls `/api` on its own origin; in development Vite forwards
that to the backend.

## Check the numbers yourself

```bash
npm run verify
```

or, with nothing but Docker installed:

```bash
docker compose run --rm app node dist/src/main verify
```

It loads the export into a database created for the purpose and dropped
afterwards (the application's own database is not touched), runs every
stage for every batch, and checks that the books reconcile:

- every landed file has all of its rows, and every row of a processed file
  has an outcome;
- every journal entry balances and has at least two lines;
- every valid invoice version is booked exactly once, or held with a
  reason, or is zero;
- every replaced version has had its booking reversed, by an exact mirror;
- every line on receivables or payables names its partner;
- loading everything a second time changes nothing.

Each check prints PASS or FAIL with its numbers; the command exits with 1
if any check fails. It prints counts and totals only, never a row.

The numbers the system produced for the export are in
[docs/results.md](docs/results.md). That file is generated, never edited:

```bash
npm run results
```

It loads the export into a database of its own, runs the same checks and
writes the file again; `git diff` then shows whether anything changed.

## Logs

The application writes one JSON object per line to standard output:

```bash
docker compose logs -f app
```

Each line has `level`, `timestamp`, `context` (the part of the system),
`message`, and the fields of that event: for a request `method`, `path`,
`status` and `durationMs`. `LOG_LEVEL` sets the least severe level that is
written (`verbose`, `debug`, `log`, `warn`, `error`; default `log`), for
example `LOG_LEVEL=warn docker compose up`. In development the lines are
readable text; `LOG_FORMAT=json` or `text` overrides the choice.

A log line carries ids and counts, never the content of an export row.
Statements sent to the database are not logged, a request's query string,
headers and body are not logged, and a fixed list of field names (names,
e-mail addresses, account numbers, references, raw rows, statement
parameters) is masked even if an object containing them is logged by
mistake.

## How it is laid out

```text
requirements/   the task as Agent F wrote it (never edited)
export/         the customer's export; only its README is in Git
backend/        NestJS API, database access and migrations; the import
                pipeline from increment B3
backend/migrations/   one hand-written file per schema change, in order
frontend/       React application for the finance lead
docs/           customer document, data findings, design, decisions,
                agent log, results
CLAUDE.md       the working agreement the coding agent follows
plan.md         the increments, their order and their state
```

Both applications were generated with the official tools (`nest new` and
`npm create vite -- --template react-ts`) and then reduced to what this
project needs.

## Architecture

What runs after `docker compose up --build`:

```mermaid
flowchart LR
    user["Finance lead<br/>tax advisor (read-only)"]
    subgraph machine["One machine, bound to 127.0.0.1"]
        subgraph app["app container"]
            ui["React app<br/>(static files)"]
            api["NestJS API<br/>/api"]
        end
        subgraph worker["worker container (same image)"]
            pipe["Import pipeline"]
        end
        queue[("Redis<br/>the job queue")]
        db[("PostgreSQL 16")]
        files[/"export/ folder<br/>mounted read-only"/]
    end
    user -->|browser| ui
    ui -->|same origin| api
    api --> db
    api -->|"load this batch"| queue
    queue --> pipe
    pipe --> db
    files --> pipe
```

No arrow leaves the machine: the running system makes no outbound request.

The pipeline ([docs/design.md](docs/design.md) section 4). Each stage can be run
again without changing the result:

```mermaid
flowchart LR
    A["1 Land<br/>file hash,<br/>raw rows with line numbers"] --> B["2 Parse and validate<br/>typed values,<br/>typed issues"]
    B --> C["3 Resolve<br/>partners,<br/>invoice versions"]
    C --> D["4 Post<br/>journal entries<br/>by named rules"]
    D --> E["5 Match<br/>bank to invoices,<br/>certain or proposed"]
    E --> F["6 Decide<br/>the finance lead's<br/>queue"]
    F --> G["Reports and verify<br/>(read-only, not a stage)<br/>books, open items, lineage"]
    F -. "a decision posts<br/>its effect" .-> D
```

The data model (planned). The arrows are the lineage: any number in a report
can be followed back to a line in a file.

```mermaid
erDiagram
    IMPORT_RUN ||--o{ SOURCE_FILE : loads
    SOURCE_FILE ||--o{ RAW_RECORD : "contains (file, line)"
    RAW_RECORD ||--o| INVOICE_VERSION : "parsed into"
    RAW_RECORD ||--o| BANK_TRANSACTION : "parsed into"
    RAW_RECORD ||--o{ ISSUE : "flagged by"
    PARTNER ||--o{ INVOICE : has
    INVOICE ||--|{ INVOICE_VERSION : "has versions"
    INVOICE_VERSION ||--o{ JOURNAL_ENTRY : "posted as"
    BANK_TRANSACTION ||--o{ JOURNAL_ENTRY : "posted as"
    JOURNAL_ENTRY ||--|{ JOURNAL_LINE : "debits and credits"
    ACCOUNT ||--o{ JOURNAL_LINE : "booked on"
    BANK_TRANSACTION ||--o{ PAYMENT_MATCH : pays
    INVOICE ||--o{ PAYMENT_MATCH : "paid by"
    DECISION ||--o{ JOURNAL_ENTRY : "causes"
    DECISION ||--o{ PAYMENT_MATCH : "confirms"
```

## Decisions

The full log, in order and with the alternative rejected each time, is
[docs/decisions.md](docs/decisions.md). The ones that shape the system:

| Decision | Reason in one line |
| --- | --- |
| TypeScript, Node.js, React, PostgreSQL | The stack the role names. |
| NestJS and Sequelize, migrations written by hand | A known framework; the schema is reviewed SQL-level work, not generated. |
| Rules decide, people decide, no model at runtime | "The model said so" is not an answer for a tax advisor. |
| The source is stored raw and never changed | Evidence first; parsed values sit beside the raw row. |
| Every source row ends in one named state | Loaded, duplicate, superseded or rejected with a reason; the counts add up. |
| Journal entries are append-only | A correction is a reversal plus a new entry, so history survives. |
| Money is integer cents | No float ever touches an amount. |
| Idempotency by unique constraints | The export arrives again; loading it twice changes nothing. |
| One origin, bound to localhost, no outbound request | The customer's data stays on the machine. |

## Customer data

The export contains names, e-mail addresses and bank account numbers. The
brief says to treat it as real, so:

- the six data files are **not in this repository**; `.gitignore` allows
  only `export/README.md` and `export/README.html`;
- tests use small hand-written fixtures, never export rows;
- documents and logs cite ids and `file:line`, never names, e-mails or
  IBANs;
- the running system calls no model and no external service;
- the coding agent read the export on the developer's machine while
  profiling it. That is recorded as a decision with its limits in
  [docs/decisions.md](docs/decisions.md) (D09).

## How this was built

With an AI coding agent (Claude Code), directed through two files that are
part of the repository: [CLAUDE.md](CLAUDE.md), the rules the agent works
under, and [plan.md](plan.md), the increments. One increment is one pull
request, reviewed before it is merged. What the agent got wrong and how it
was caught is written down as it happens in
[docs/agent-log.md](docs/agent-log.md).

## What is handed in

| Asked for | Where |
| --- | --- |
| Customer document | [docs/customer.md](docs/customer.md) |
| Design document | [docs/design.md](docs/design.md) |
| Working system with tests | this repository |
| Decision log | [docs/decisions.md](docs/decisions.md) |
| Agent log | [docs/agent-log.md](docs/agent-log.md) with the [transcript](docs/agent-log/README.md) of the session; the agent's rules in [CLAUDE.md](CLAUDE.md) and its plan in [plan.md](plan.md) |
| Results | [docs/results.md](docs/results.md), generated by `npm run results` |

## Left out

What the first version does not do, each with the reason. The same list,
kept as the work went, is in [plan.md](plan.md).

**Cut for time:** nothing. The end-to-end smoke test in a browser was
first on the cut line and was cut on 2026-11-29 (D98); it was built the
same day after all (D101) and is `npm run smoke`.

**Decided against for this version:**

- **Sign-in and users.** The role is chosen in the interface and the
  system listens on its own machine only. It is the first thing to
  replace before a second person uses it.
- **A model at runtime.** The data does not need one (18 descriptions, a
  handful of reference shapes), and "the model said so" is not an answer
  for a tax advisor. Where one would fit is in the design, section 9.
- **An export for the tax advisor's software** (DATEV or similar). The
  journal it would be built on is there.
- **New accounts in the customer's chart.** Where the chart has none for
  something the data needs, the finance lead is asked which to use.
- **Other source systems and other export formats.** One customer, this
  format.
- **Deployment beyond one machine:** backups, monitoring, schema changes
  as their own step.
- **A list of notes for the tax advisor.** Two things are booked as the
  old system had them and were to be listed: the invoices at 7 percent,
  and the partner whose VAT id is missing or invalid. They are visible as
  bookings under their rule and as findings, not as a list of their own.
- **Ids in the request log.** The log writes the address of a call
  without its query. An address that follows a number to its source
  carries the invoice number, which therefore reaches the log. It is an
  id, never a name or an account number.

**Where the build differs from the customer document** (which was written
first; it was shortened at the end, D102, and what it promises is left as
written):

- **A payment lower than the invoice** is booked as a part payment and the
  rest stays open, by rule. The document said the finance lead decides.
  The data settled it: every such payment is exactly half the invoice.
- **Two rows of one invoice with different amounts:** the row marked
  `corrected` replaces the other, by rule, because every paid pair paid
  the corrected amount. The document said the system shows which the
  payment supports and otherwise asks. The invoices reduced after they
  had been paid in full (4) are asked about.
- **The tax advisor sees no bank account numbers at all,** instead of
  masked ones: none of their views shows one.
- **The second export has no summary screen of its own.** Its load shows
  its counts stage by stage (new, repeated, corrected) on the overview.
- **A row is never "replaced" as a fourth state of a row.** Rows are
  loaded, a repeat, or rejected; that an invoice was corrected is shown
  on the invoice, as its versions.
