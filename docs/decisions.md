# Decision log

The significant decisions in the order they were made, each with its reason
and the alternative that was rejected. A decision is added in the same
change that acts on it. Nothing here is rewritten later: a decision that is
reversed gets a new entry that names the one it replaces.

The one exception is the final read-through (D100). Where a decision was
later replaced, or states something that the finished system shows to be
different, it gained a last line starting "Read at the end". The text
above that line is as it was written.

## D01 — The stack follows the job description (2026-11-29)

TypeScript, Node.js, React and PostgreSQL.

- **Reason:** the brief allows any language; the role names this stack and
  asks for relational modelling, reviewed migrations and tests against a
  real database. Building in it shows the work the role is about.
- **Rejected:** Python with SQLite. Smaller and exact with `Decimal`, but
  it would not show transactions, constraints or migrations on the database
  the team uses.

## D02 — NestJS on the server (2026-11-29)

- **Reason:** neither the brief nor the job description names a framework.
  NestJS gives each concern (imports, books, decisions, reports) a
  visible boundary, and I can defend it line by line.
- **Rejected:** Fastify alone. Less framework to explain, but the
  structure would have to be invented.
- **Limit set:** decorators only where the framework needs them. Every
  accounting rule is a plain function that imports neither NestJS nor the
  ORM.

## D03 — Sequelize, with migrations written by hand (2026-11-29)

One file per schema change in `backend/migrations/`, written when the change
makes sense, reviewed, never edited after it is merged. Never
`sequelize.sync()`.

- **Reason:** an ORM for ordinary reads and writes, while the schema stays
  deliberate, reviewed work. What an ORM cannot express (row-level security,
  the constraint that a journal entry balances) is raw SQL inside the
  migration.
- **Rejected:** Prisma. Its migrations are generated from a schema file;
  hand-written ones work against the tool. Plain SQL with no ORM: my first
  proposal, overruled; see the agent log.

- **Read at the end (D100):** "never edited" means never changed in what it does. The first migrations were renamed (D58) and given comments (D74) after they were merged.

## D04 — Both applications start from the official generators (2026-11-29)

`nest new backend` and `npm create vite -- --template react-ts`.

- **Reason:** a reviewer recognises the standard layout at once, and the
  starting point is the maintainers' current recommendation, not my memory
  of an older one.
- **Consequences accepted:** NestJS 12 is ESM-only (relative imports end in
  `.js`); tests run on Vitest in both applications; linting is oxlint;
  Node 24 is required (`.nvmrc`); the backend is on TypeScript 6 and the
  frontend on TypeScript 7, as generated.
- **Rejected:** a hand-written scaffold pinned to NestJS 11 with Jest. It
  was my first attempt; see the agent log.

## D05 — Two packages, `backend/` and `frontend/`, no workspace (2026-11-29)

- **Reason:** each keeps the lockfile and configuration its generator
  produced. The root `package.json` only forwards the gate commands.
- **Rejected:** npm workspaces with hoisted dependencies. One install, but
  the two generators' TypeScript versions differ and would have to be
  reconciled for no benefit at this size.

## D06 — One origin: the API serves the built UI (2026-11-29)

- **Reason:** one container, one port, no cross-origin configuration, and
  the browser provably talks to one host only.
- **Rejected:** a separate web server container. More moving parts for the
  reviewer's one command.

- **Read at the end (D100):** it is one image and one published port. Since D70 the same image also runs as the worker, and Compose starts four containers.

## D07 — The export is not committed (2026-11-29)

`.gitignore` excludes `export/*` except its two README files. The reviewer
places the folder they already have.

- **Reason:** the data holds names, e-mails and IBANs and is to be treated
  as real. Git history is permanent and this repository is hosted by a
  third party. The answer to "what may leave your machine" should be visible
  in the repository itself.
- **Cost accepted:** a clean checkout needs the folder put in place before
  the one command shows data.
- **Rejected:** committing it for a zero-step run.

## D08 — No model at runtime in version 1 (2026-11-29)

Every posting and every match names the rule that produced it. What no rule
decides safely becomes a decision for the finance lead.

- **Reason:** the finance lead must be able to tell the tax advisor where a
  number came from. A rule can be read; a model's answer cannot be defended
  the same way. It also means no customer data reaches a model provider.
- **Where a model would fit later:** suggesting an account for a
  description no rule knows. The suggestion is shown, a person approves it,
  the approval is stored as a rule, and the rule is what posts.
- **Rejected:** model-based matching of payments to invoices.

## D09 — What the coding agent saw of the customer data (2026-11-29)

To find out what the data says, the coding agent (Claude Code, running on my
machine, sending context to Anthropic's API) read the six export files and
profiled them. Rows therefore passed through a model provider during
development.

- **Reason:** the data is synthetic, the brief expects agents to be used,
  and profiling is where an agent saves the most time.
- **How it would be done for a real customer:** the agent writes the
  profiling scripts against a synthetic sample with the same shape; I run
  them locally on the real files; only counts and issue codes come back
  into the conversation. Nothing in the delivered system depends on the
  agent having seen the data.
- **Limits kept regardless:** no export row in Git, in fixtures, in logs or
  in documents; transcripts are scrubbed before they are added to the agent
  log.

## D10 — Money is integer cents (2026-11-29)

`BIGINT` cents in the database, an integer type in TypeScript, FX rates as
integers scaled by 10,000, one rounding function (half-up).

- **Reason:** floats cannot represent 0.10 exactly; a books migration that
  is off by a cent is wrong.
- **Rejected:** `NUMERIC` with a decimal library. Correct as well, but one
  more dependency and two representations to convert between.

- **Read at the end (D100):** the rounding is not half-up: a half goes away from zero (D34).

## D11 — History is append-only (2026-11-29)

A journal entry, an invoice version and a raw row are never updated or
deleted. A correction is a reversal entry plus a new entry.

- **Reason:** the second export corrects amounts of the first. The tax
  advisor must see what was booked before and why it changed.
- **Rejected:** updating rows in place. Simpler, and it destroys the answer
  to "what did this number use to be".

## D12 — One increment, one pull request (2026-11-29)

Each increment of `plan.md` is a branch and a pull request with its
verification output; I review and merge. The first commit goes to `main`
directly, because a pull request needs a base to compare against.

- **Reason:** the history shows how the work was split and checked, which
  is what the brief asks to see.
- **Rejected:** committing to `main` throughout.

## D13 — Generator extras that send data elsewhere were removed (2026-11-29)

`nest new` added a `deploy` script, the `@nestjs/mau` deployment tool and a
section in `backend/AGENTS.md` describing a hosted telemetry service.
All three were removed.

- **Reason:** this system makes no outbound request (D07, D08). A deploy
  command or telemetry hint left in place is an invitation to break that.
- **Rejected:** leaving the generator's output untouched.

## D14 — Ports are bound to 127.0.0.1 (2026-11-29)

The application and the database are published on localhost only. The
database password in `docker-compose.yml` is for that local database and
nothing else.

- **Reason:** without real authentication (left out, stated) the system must
  not be reachable from another machine.

- **Read at the end (D100):** since D66 Redis is published on localhost too.

## D15 — `requirements/` and `export/` (2026-11-29)

The task as written by Agent F is in `requirements/`; the data is in
`export/`, the name the brief itself uses. Neither is ever edited.

## D16 — The finance lead gets a web interface (2026-11-29)

The brief leaves the form open: a UI, a report or command-line output.

- **Reason:** the user is a finance lead, not a developer, and two of their
  four needs are interactive: deciding with the effect in view, and walking
  from a number to its source. A report can state a decision; it cannot
  show what changes when it is made.
- **Rejected:** a command-line tool with a generated report and a decisions
  file. Smallest to build, and the right shape for a developer, not for
  this user. The command line remains underneath for starting a load and
  for the checks.

## D17 — The customer document is not edited after the build starts (2026-11-29)

`docs/customer.md` was written before any pipeline code and stays as
written. Where the build differs from it, the difference is recorded here
and under "Left out" in `plan.md`.

- **Reason:** the brief asks for it "written before you build". A version
  quietly adjusted to match the result would hide exactly what the reader
  wants to see: what was intended and what was cut.

- **Read at the end (D100):** the differences are listed in the README under "Left out".

## D18 — The `corrected` row is the valid version of an invoice (2026-11-29)

Where one invoice number has an `open` and a `corrected` row with different
amounts, the `corrected` row replaces the other, whatever their order.

- **Reason:** evidence from the bank, not the word. Of the 12 such pairs in
  the first export, 10 were paid, all 10 at the corrected amount
  (`docs/data-findings.md`, Q1).
- **Rejected:** taking the later row in the file (the order varies), or
  asking the finance lead 12 times for something the data answers.
- **Limit:** a correction that arrives after the invoice was paid at the old
  amount (5 in the second export) is booked, and the resulting difference is
  the finance lead's decision.

- **Read at the end (D100):** of the 5 corrections in the second export, 4 arrive after the invoice was paid in full and are decisions; the fifth was half paid and stays a part payment.

## D19 — A lower payment is a partial payment, not a discount (2026-11-29)

The payment is booked against the invoice and the remainder stays open.

- **Reason:** all 55 lower payments are exactly half of the invoice; none
  has the size of a cash discount, and the chart has no discount account
  (`docs/data-findings.md`, Q2).
- **Rejected:** writing the difference off, or a decision per payment.

## D20 — Expense accounts by description: 13 rules, 5 decisions (2026-11-29)

Supplier invoices are assigned to an account by their description through a
table. 13 descriptions have one obvious account in the customer's chart; 5
do not and are put to the finance lead once each. The answer is stored as a
rule and applies to every invoice with that description, now and in later
exports.

- **Reason:** 18 descriptions cover all 450 supplier invoices. A table that
  a person can read and correct is the whole problem; nothing here needs a
  model, and a model's choice could not be defended to a tax advisor.
- **Rejected:** a default account for whatever is unclear. It would make the
  books look complete while hiding 141 unreviewed invoices.

- **Read at the end (D100):** 141 is the count from profiling. As built, 136 invoices wait for an account (results, section 3).

## D21 — What is not derivable is booked as exported and noted (2026-11-29)

260 outgoing invoices carry 7 percent VAT, and 11 zero-rated invoices go to
a customer without a valid VAT id. Both are booked exactly as the old
system had them and listed for the tax advisor.

- **Reason:** the migration's job is to carry the books over faithfully and
  to make what is questionable visible. Changing a tax rate is not a
  decision a migration tool may take.
- **Rejected:** "fixing" the rate or refusing the rows.

- **Read at the end (D100):** a separate list for the tax advisor was not built. Both are visible as the bookings under rule `OUT-07` and as a finding on the partner. Listed under "Left out".

## D22 — What needs a decision waits; it is not booked with a guess (2026-11-29)

An invoice with no account mapping, a row with the one-cent difference, a
US dollar payment, a payment that names no invoice: none of them is booked
until the finance lead has decided. The overview shows them as waiting and
the bank total as "booked plus waiting".

- **Reason:** a provisional booking looks exactly like a real one in a
  balance. The finance lead has to stand behind every number, so a number
  nobody decided must not be among them. It also makes the effect of a
  decision visible: five mapping decisions book 141 invoices.
- **Cost accepted:** the books are incomplete until about ten decisions are
  made, and the pipeline must be able to continue after each one.
- **Rejected:** booking with the proposed account and a "provisional" flag.

- **Read at the end (D100):** as built, 136 invoices wait for five accounts, and the real export raises 47 decisions, 33 of them one per payment without an invoice (D68).

## D23 — A decision is applied by the pipeline's own steps (2026-11-29)

Applying a decision stores the choice and then runs the Post and Match
steps for the items it unlocks, in one transaction.

- **Reason:** there is one way a booking comes into existence, and it is
  idempotent. A second code path for "decided" bookings would be a second
  place to get them wrong, and to book them twice.
- **Rejected:** decision handlers that write journal entries directly.

- **Read at the end (D100):** applying a decision runs three steps: Post, Match and Decide.

## D24 — One export is one batch; the second is started by the finance lead (2026-11-29)

Starting the system loads the first export. Each later
`invoices_delta_<date>.csv` is a batch of its own, loaded on request and in
date order.

- **Reason:** "the export will arrive again" is something the finance lead
  does and watches, with the books before and after. Loading both at start
  would hide the most important behaviour of the system.
- **Rejected:** loading every file found at start.

## D25 — The worker runs inside the backend, with a table and a lock (2026-11-29)

Runs and stages are rows; the worker is a loop in the backend process; an
advisory lock per tenant ensures one load at a time, and a run found
`running` with a free lock is a crashed run and is resumed.

- **Reason:** one customer and one load at a time. The lock is released by
  the database when the process dies, so a crash cannot leave a load
  blocked forever.
- **Rejected:** a queue service (one more thing to run and to explain); a
  "running" flag alone (a crash would leave it set).

- **Read at the end (D100):** replaced by D66 and D70: loads run as jobs on a queue, in a worker of their own. The lock per tenant stays.

## D26 — Open items are computed from the journal, not stored (2026-11-29)

Lines on the receivables and payables accounts carry the partner and the
invoice. An invoice's open amount is the sum of its lines.

- **Reason:** "account 1200 equals the open items" is then true by
  construction, and an overpayment is simply a line with a partner and no
  invoice.
- **Rejected:** an `open_amount` column updated on every payment: a second
  source of truth that can drift from the journal.

## D27 — The application gives up the owner's rights for every unit of work (2026-11-29)

The connection belongs to the owner of the schema, which is needed for
migrations. Every read and write of customer data runs inside
`withTenant`, which opens a transaction, switches to the role
`ingestion_app` and sets the tenant, both for that transaction only.
The role may read, insert and update. It may not delete, and it may not
create a tenant.

- **Reason:** PostgreSQL does not apply row-level security to the owner of
  a table or to a superuser. A policy that the application's own
  connection bypasses protects nothing. With `SET LOCAL` the settings end
  with the transaction, so a pooled connection cannot carry one tenant into
  the next request; a test on a pool of one connection proves it.
- **No delete** is the append-only rule (D11) enforced by the database, not
  by discipline.
- **Rejected:** a second connection pool logged in as the application role
  (two pools and a second password to manage; the right answer once
  migrations are a separate deployment step); filtering by tenant in every
  query (one forgotten filter is a data leak).

## D28 — Migrations run when the application starts (2026-11-29)

Pending migrations are applied before the first request is accepted.

- **Reason:** one command on a clean machine has to end in a working
  system, and there is one instance.
- **What changes later:** with several instances starting at once,
  migrations become their own step in the deployment, run once, before the
  new version starts. The runner is already a separate function for that.
- **Rejected:** a manual migration command in the README: a second step
  the reviewer can forget.

## D29 — The order of migrations is a list in code (2026-11-29)

`backend/migrations/index.ts` names every migration in order. The runner
does not scan the folder.

- **Reason:** the order is reviewed like any other code, and the same list
  works unchanged in the tests, in development and in the compiled image,
  where file extensions and paths differ.
- **Rejected:** a file pattern (`migrations/*.ts`): it needs different
  patterns before and after compilation and sorts by file name silently.

## D30 — Each test file gets its own database on the real server (2026-11-29)

A test file that needs PostgreSQL creates an empty database, applies the
real migrations, and drops the database at the end.

- **Reason:** the guarantees under test are the database's own (unique
  keys, checks, the write-once trigger, row-level security). Only the real
  engine can show them. Separate databases let test files run in parallel
  without seeing each other's rows, and cleaning up needs no delete, which
  the application role does not have anyway.
- **Rejected:** an in-memory substitute or mocks (they would test nothing
  that matters here); one shared database cleaned between tests (order
  dependent, and impossible without delete rights).

## D31 — Logs are JSON lines that carry ids and counts, never row content (2026-11-29)

NestJS's own logger, configured once: JSON in the container, readable text
in development, level from `LOG_LEVEL`. Every request, the start-up, the
applied migrations, and later every run and stage write a line.

- **Reason:** a failed import is investigated from its log, so the log must
  say what ran, on what, and how it ended. But a log is copied to places
  the database's access rules do not reach, so it must not hold what those
  rules protect.
- **Three layers, because one would be a promise:** statements to the
  database are not logged at all; requests are logged without query string,
  headers or body; and the logger masks a list of field names (names,
  e-mail addresses, account numbers, references, raw rows, statement
  parameters) in any object it is given. A test logs a whole row on purpose
  and checks that none of its values reaches the output.
- **Rejected:** a logging library (pino, winston): the framework's logger
  already writes JSON, takes structured fields and masks keys, so a
  dependency would add nothing I need. Logging SQL in development: the
  habit ends up in a shared log sooner or later.

- **Read at the end (D100):** every run and stage writes a line; it is built.

## D32 — A value that does not fit its format is refused, not interpreted (2026-11-29)

An amount is read only as German format with exactly two decimals
(`7.912,86`), or for the bank file as point format with exactly two
decimals. A date only as `DD.MM.YYYY` or `YYYY-MM-DD`, and only if that day
exists. Everything else comes back as a named reason, never as a best
guess and never as an exception.

- **Reason:** `7.912` could be seven thousand or seven point nine. A parser
  that picks one books a wrong number silently; one that refuses produces a
  rejected row the finance lead can see. Run over the real export, every
  value in every date, amount, rate and percentage column is accepted, so
  strictness costs nothing here.
- **Rejected:** a lenient number parser; JavaScript's own `Date` and
  `parseFloat`, which accept almost anything.

## D33 — Cents are a checked whole number; dates are text (2026-11-29)

`Cents` is a JavaScript number that is only created through a function
which refuses anything that is not an exact whole number. Dates are kept as
ISO text and never become a `Date` object.

- **Reason for cents as a number:** whole numbers are exact up to about 90
  trillion euros, far beyond any amount here, and a number passes through
  JSON and the user interface unchanged. The one calculation whose
  intermediate result is larger (currency conversion) uses BigInt
  internally.
- **Reason for dates as text:** a date in the books has no time and no time
  zone. A `Date` has both, and moves a date across midnight when the
  machine's time zone differs. ISO text also sorts correctly as text.
- **Rejected:** BigInt for every amount (it does not survive JSON, and
  mixing it with numbers is an error at run time, not at compile time); a
  decimal library (a dependency for something integers already do).

## D34 — Conversion rounds a half away from zero, in one place (2026-11-29)

`convertToEur` is the only function that rounds. It rounds to the nearest
cent, and exactly half a cent goes away from zero.

- **Reason:** a credit note is the negative of an invoice. Rounding a half
  "up" would send 0.5 to 1 and -0.5 to 0, and the two would no longer
  cancel. Away from zero, they always do; a test proves it.
- **Rejected:** banker's rounding (harder to explain to a finance lead,
  and not what they expect on an invoice).

- **Read at the end (D100):** three functions round (`convertToEur`, `shareOf`, `vatOn`), all through one private function, `divideRounded`.

## D35 — The CSV parser is a library; line numbers are counted by us (2026-11-29)

`csv-parse` splits the text into records and returns each with its original
text. The line a record starts on is counted from those original texts.

- **Reason for the library:** quoted separators, doubled quotes and line
  breaks inside a value are where a hand-written `split` goes wrong, and
  real exports contain them.
- **Reason for our own counting:** the library's own line counter gave a
  wrong number after a value that spans two lines with Windows line
  endings. Traceability to `file:line` is a guarantee of this system, so it
  rests on code that is tested here.

## D36 — A batch is checked completely before any of it is written (2026-11-29)

Landing reads and splits every file of the batch first. A missing file, a
missing column, an empty file or broken JSON fails the stage before a
single row is stored. Then each file is written in one transaction: the
file and all its rows, or nothing.

- **Reason:** "at some point it will go wrong: decide what the customer
  sees." They see one message naming the file and what is wrong, and a
  database that holds nothing of the broken export. Half an export in the
  database would need an explanation of which half.
- **A bad row is different from a bad file.** A row with the wrong number
  of fields is landed like any other and rejected by the next stage, so one
  bad line does not block 1,700 good ones.
- **Rejected:** writing file by file as they are read (a failure in the
  fourth file would leave three landed); one transaction for the whole
  batch (unnecessary, since nothing is written until everything is known
  to be readable, and it would hold a long transaction for no gain).

## D37 — A file is known by its content, and the database decides (2026-11-29)

A file is identified by the SHA-256 of its bytes. Landing inserts it with
`ON CONFLICT DO NOTHING` on the unique key and writes rows only if the
insert happened.

- **Reason:** the export will arrive again, perhaps renamed, perhaps
  twice at once. Identity by content makes all of these the same no-op,
  and letting the unique key decide means two simultaneous loads cannot
  both land the file, which a lookup before the insert would allow.
- **Measured on the real export:** 3,514 rows in about 0.2 seconds the
  first time, nothing written the second time.

## D38 — An error message never quotes the file (2026-11-29)

A failure names the file, what was expected and what kind of thing was
wrong. It does not repeat any text found in the file, not even the header
line.

- **Reason:** when a file arrives without its header, the "header" is a
  row of customer data. A message that lists the columns found would print
  that row to the interface and the log.
- **For unexpected errors** (not written for the user) only the kind of
  error is logged, because such a message may quote a statement or a value.

- **Read at the end (D100):** one message did repeat text of the file: for a bank file that is not JSON, the parser's own message was passed on, and it quotes a few characters. Found in the final read-through and changed to a fixed sentence (D100).

## D39 — The bank statement is split by walking its text (2026-11-29)

`JSON.parse` checks the file and gives the values; a walk over the text
finds where each transaction starts and ends, so that each is stored with
its line and its own original text. If the two disagree on the number of
transactions, the file is refused.

- **Reason:** traceability to `file:line` holds for the bank file as for
  the others, and the stored text is the file's, not a re-serialisation.
- **Not landed:** the statement's two header fields (the company's own
  account number and currency). No row depends on them yet; they are read
  when the bank stage needs them.

- **Read at the end (D100):** the bank stage as built does not read them.

## D40 — A row's values are split once, at landing, and stored beside its text (2026-11-29)

Migration 003 adds `raw_record.fields`: for a CSV row its values by column
name, for a bank transaction its JSON object, NULL when the row could not
be split. The write-once trigger covers it like the text.

- **Reason:** the stage after landing needs "the value in column X". With
  only the original line stored, it would have needed the file's header and
  separator again, which are not in the database. Splitting once at landing
  also means no later stage parses CSV at all.
- **How it came up:** a gap in the design, found when writing the second
  stage. Landing (already merged) was changed to fill the column.
- **Rejected:** storing the header on the file and re-splitting each line in
  every stage; reading the file from disk again after landing (the database
  is the source once a file is landed).

- **Read at the end (D100):** the migration is `raw-record-fields`; it lost its number in D58.

## D41 — A row is rejected only when it cannot be used; otherwise it is loaded and reported (2026-11-29)

A partner without a valid partner number, a name or a known type is
rejected. A partner with a missing country, an implausible VAT id or a
failing account-number checksum is loaded, and the finding is recorded
against its row.

- **Reason:** an invoice can be booked for a partner whose VAT id is wrong,
  but not for a partner that was thrown away. Rejecting on quality would
  turn four questionable partners into dozens of rejected invoices.
- **Accounts and rates are stricter:** one that cannot be read is rejected,
  because a booking on an unnamed account or a conversion at a guessed rate
  is worse than a visible gap.
- **Checksum failures are information, not warnings:** 160 of 161 fail in
  this export. A warning on almost every row would bury the four that
  matter.

## D42 — The same key with different content is refused; the first stays (2026-11-29)

If a second row has the partner number, account number or rate day of a
loaded record: the same content makes it a duplicate; different content
makes it a rejected row with the reason `conflicts_with_loaded_record`.

- **Reason:** which of two contradicting rows is right is not something the
  import can know. Overwriting would change master data silently; keeping
  the first and showing the conflict leaves the choice to a person.
- **Left out, stated:** master data is not versioned. A partner that
  legitimately changes in a later export shows up as such a conflict for
  the finance lead to resolve, not as a new version.

## D43 — Findings are codes about one source row, without the offending value (2026-11-29)

An issue is `(source row, code, severity, detail)`. The detail names the
field or the other record involved; it never repeats the value that is
wrong.

- **Reason:** the code is stable for tests and for counting; the sentence
  shown to the finance lead belongs to the interface. Leaving the value out
  means an issue can be listed, logged and exported without carrying
  customer data; the value is one click away, on the row itself.
- **Simpler than first designed:** the design spoke of a finding on "a row
  or a record". Every record points to its source row, so the row alone is
  enough.

## D44 — VAT ids are checked for plausibility, not against each country's format (2026-11-29)

A VAT id must be the country's two letters followed by 8 to 12 letters or
digits, and match the partner's country.

- **Reason:** that catches what is in this data (a value far too short to be one, `n/a`) with a
  rule that fits in one line. Whether an id really exists can only be
  answered by the tax authority's service, which this system does not call.
- **Left out, stated:** per-country formats and online validation.

## D45 — A version is identified by what it says, not by where it stood (2026-11-29)

An invoice version's identity is the SHA-256 of its normalised content:
number, partner, both dates as ISO text, currency, the three amounts in
cents, rate, kind, description and status. The pair (invoice, hash) is
unique in the database.

- **Reason:** this one key does three jobs. A row repeated in the same file
  is a duplicate. A row that differs only in how a date is written is a
  duplicate. And when the next export restates an unchanged invoice, it is
  a duplicate too, without comparing a single field.
- **Proven on the real export:** 30 duplicates in the first file (24
  identical, 6 differing in date format) and 60 in the second (48 and 12),
  the numbers profiling found by other means.
- **Rejected:** comparing rows field by field against the stored version
  (the same result with more code); identifying a version by file and line
  (the next export would look entirely new).

## D46 — The rows of one invoice number are placed together, open before corrected (2026-11-29)

Within a file the rows of one number are taken as a group and placed in the
order `open`, then `corrected`. A `corrected` row replaces the current
version; a differing `open` row is a contradiction and replaces nothing.

- **Reason:** the export does not order a pair consistently (the corrected
  row comes first in half of the twelve), and a version can only name a
  predecessor that exists. Placing by status makes the result independent
  of file order; two tests feed the same pair in both orders and get the
  same versions.
- **The rule itself is a pure function** (`core/versions.ts`) that knows
  nothing of the database, so every case is a line in a table of tests.

## D47 — What cannot be booked without guessing is rejected at the door (2026-11-29)

An invoice row is rejected when its number, partner, dates, currency,
amounts, rate, kind or status cannot be read; when a negative amount is
called an invoice or a positive one a credit note; when net plus VAT misses
gross by more than a cent; when its partner is unknown; or when its partner
does not fit its direction.

- **Reason:** each of these would force a later stage to choose an account
  or a side by assumption. Rejected rows are few, visible and carry their
  reason; a wrong booking is neither.
- **One cent is not a rejection.** 25 invoices have a gross one cent above
  net plus VAT, and their customers paid that gross. They are loaded with a
  finding; how the cent is booked is the finance lead's decision (next
  increment).
- **On the real export nothing is rejected:** all 1,877 rows become a
  version or a duplicate.

- **Read at the end (D100):** 25 rows carry the finding and 24 invoices wait for the decision (results, sections 2 and 3). How the cent is booked is D65.

## D48 — An invoice's partner is part of its identity (2026-11-29)

A later row that carries a known invoice number with a different partner is
refused.

- **Reason:** the open item of an invoice belongs to a partner. A
  "correction" that silently moves it to another one would move a debt
  between customers. That needs a person, not a rule.

## D49 — "Current" is a view, with the caller's rights (2026-11-29)

The valid version of an invoice is the one no other version replaces; the
view `invoice_current` returns those. It is created with
`security_invoker`.

- **Reason:** nothing stored has to change when a version is replaced, so
  history stays append-only. And a PostgreSQL view runs with its owner's
  rights unless told otherwise: without the option it would have returned
  every tenant's invoices. A test queries it as a second tenant and gets
  nothing.
- **Rejected:** an `is_current` flag (an update on a row that must never be
  updated).

## D50 — A reference between two tenant tables includes the tenant (2026-11-29)

Every foreign key to a table that has a `tenant_id` gets a second key over
`(tenant_id, column)`. A migration added it to the 13 references of the
earlier migrations; every later migration adds it for its own tables.

- **Reason:** row-level security checks the row that is written. It does not
  check what that row points to, and a plain foreign key is satisfied by any
  existing row. A second tenant could store a journal entry that pointed at
  the first tenant's invoice and accounts. It could not read them, but one
  customer's books must not be able to refer to another's at all.
- **How it was found:** by trying the journal's rules as a second tenant
  before review; one attempt that should have failed was allowed.
- **Kept honest by a test** that reads every single-column foreign key from
  the catalogue and fails when one has no same-tenant twin.
- **Rejected:** trusting that ids are unguessable.

## D51 — The journal's invariants are the database's (2026-11-29)

Three rules are enforced by triggers and keys, not by application code: an
entry's debits equal its credits (checked at commit, at least two lines);
an entry or line cannot be updated; an idempotency key is unique.

- **Reason:** these are the properties the finance lead and the tax advisor
  rely on. Code that enforces them can have a bug or be bypassed by the next
  feature; a constraint cannot.
- **Rejected:** checking the balance in the service that books (the check
  would be one of several places that write lines).

## D52 — What waits is recorded as a hold (2026-11-29)

An invoice version that cannot be booked without a decision gets a row in
`posting_hold` with a reason. When it is booked, or replaced by a
correction, the hold is released (a timestamp), not deleted.

- **Reason:** D22 says such items wait visibly. The overview needs to count
  them by reason, and the history of what waited for what is itself
  evidence.
- **On the real export:** 160 of 1,770 invoices wait: 136 for an expense
  account and 24 for the one-cent decision. Everything else is booked.
- **Rejected:** working out the reason again in every report (the rule
  would exist twice, in TypeScript and in SQL).

## D53 — A reversal carries the date and lines of the entry it cancels (2026-11-29)

When a version is replaced, its entry is reversed by a new entry with the
same date, the same lines with the sides exchanged, and the same exchange
rate where there was one. The correction is then booked like any version.

- **Reason:** the two cancel exactly, in the same period, to the cent. The
  old figure, its reversal and the new figure are all visible.
- **Rejected:** dating the reversal on the day of the correction (the export
  does not say when a correction was made).

## D54 — In a foreign currency, net is what remains (2026-11-29)

Gross and VAT are converted to EUR; net is gross minus VAT.

- **Reason:** converting three amounts separately can round each one up and
  leave the entry a cent out of balance. Deriving one of them guarantees it
  balances. Net is the derived one because gross is what the customer owes
  and VAT is what is owed to the tax office.

## D55 — Migrations are named by the time they were written (2026-11-29)

`YYYYMMDDHHMMSS-what-it-does.ts`, as Sequelize's own tool names them. The
first four keep the names `001` to `004` they were merged under.

- **Reason:** a timestamp orders migrations written on different branches
  without anyone having to agree on the next number.
- **Why the first four are not renamed:** the name is what a database
  records as applied. Renaming a merged migration would make every existing
  database try to apply it again.

- **Read at the end (D100):** the second half is replaced by D58: the first four were renamed too.

## D56 — Comments say why, and only where the code cannot (2026-11-29)

A comment stays when it states a rule, a trap or a decision; it goes when
it restates the code. No long header at the top of a file.

- **Reason:** the reasoning already lives in this log. Repeating it above
  every function made the code longer to read without saying more, and a
  comment that paraphrases code goes stale the first time the code changes.

- **Read at the end (D100):** replaced by D74.

## D57 — The books are checked by a command anyone can run (2026-11-29)

`npm run verify` loads the export into a database of its own, runs every
stage for every batch, and checks the invariants; it exits with 1 if one
fails.

- **Reason:** the brief says the numbers should be easy to check and that
  the system will be run on a clean machine. A reviewer should not have to
  trust a screenshot or read a test: one command prints the counts and
  whether the books reconcile.
- **A database of its own:** the check never touches the application's
  database, can run while the application runs, and leaves nothing behind.
- **Each check is one SQL statement** returning the number of violations
  and a line of numbers. Adding an invariant is adding a statement; the
  code that runs them is a loop.
- **The second-run check calls the stages directly,** not through the
  recorded run, which would skip a stage that is already done. The stages
  themselves have to find nothing left to do.
- **Honest scope:** bank rows are counted as "not yet processed" until the
  bank stage exists; they are not yet covered by a check.
- **Rejected:** verifying inside the test suite only (a reviewer would have
  to read tests); checking against the application's live database (a
  check that can be affected by what a user just did proves less).

- **Read at the end (D100):** bank rows are checked since D61, and the second-run check compares content since D76.

## D58 — The first four migrations are renamed after all (2026-11-29)

This replaces the second half of D55. `001-foundation` to `004-invoices`
become `20261129102540-foundation`, `20261129111405-master-data`,
`20261129111406-raw-record-fields` and `20261129112513-invoices`, the times
they were first committed. What they do is unchanged.

- **Reason:** one naming scheme for all migrations, as the owner asked. Two
  schemes in one folder would need explaining for as long as the folder
  exists.
- **Why it was safe here, and would not be later:** the name is what a
  database records as applied. A renamed migration looks new, and an
  existing database would try to apply it again and fail. At this point no
  database but the local development one had them applied; its records
  were updated with one statement
  (`UPDATE "SequelizeMeta" SET name = ... WHERE name = ...`), and the
  application then reported "schema is current". Once a database exists
  that I do not control, a merged migration is never renamed again.

## D59 — A payment is matched by what it says, or it waits (2026-11-29)

A bank transaction is matched only through the invoice numbers in its
reference: one number with the amount owed, several numbers with their sum,
one number with less (a part payment) or more (an overpayment). The bank's
own charges are recognised by their text and the missing counterparty
account. Nothing else is matched.

- **Reason:** the findings showed that every reference is an invoice number
  in one of four shapes or not there at all, and that no unreferenced
  payment has the amount of any open invoice. Matching by amount or by
  name would therefore only ever produce wrong matches in this data.
- **What waits, and why each is not guessed:** a payment in dollars (the
  chart has no account for the exchange-rate difference); a payment for an
  invoice that itself waits for a decision (booking it would leave a debt
  on the books with no invoice behind it); a payment that names no invoice.
- **On the real export:** 1,155 of 1,362 transactions are booked (1,036
  for the exact amount, 19 over two invoices, 54 part payments, 16
  overpayments, 30 bank charges); 207 wait (136 whose invoice waits, 38 in
  dollars, 33 without an invoice number).
- **Rejected:** a score for "probably this invoice"; treating a lower
  payment as a cash discount.

- **Read at the end (D100):** how each is resolved: D67 (dollars), D68 and D75 (no usable invoice number).

## D60 — An overpayment is booked; what happens to it is asked (2026-11-29)

The payment is booked in full: the invoice is settled and the excess is
credited to the partner on the receivables account without an invoice. A
finding is recorded against the transaction.

- **Reason:** the money arrived; not booking it would make the bank account
  in the books disagree with the statement. What is open is only whether
  the excess is refunded or kept against a later invoice, and that is the
  finance lead's to say.
- **The same holds for an invoice reduced after it was paid:** the
  customer's open amount becomes negative, visibly.

## D61 — The bank account in the books must agree with the statement (2026-11-29)

`verify` gained three checks: every transaction is booked exactly once or
held; the balance of account 1800 equals the sum of the booked
transactions; and for every matched payment, what it pays plus any excess
is the whole transaction. What waits is shown per currency.

- **Reason:** a migration that books invoices correctly and loses a payment
  is still wrong, and nothing but a comparison with the statement shows it.

## D62 — A decision is one question about many items, and its answer is a rule (2026-11-29)

A decision is raised per subject, not per invoice: one per supplier
description without an expense account, and one for all invoices whose
gross is a cent away from net plus VAT. Its key is a fact from the data
(`expense_account:<description>`), so a re-run or the next export finds the
same decision and never asks twice. The answer to an expense-account
decision is stored as an account mapping that names the decision.

- **Reason:** the finance lead has an afternoon. On the real export six
  decisions unlock 160 invoices and, behind them, 136 payments.
- **A proposal only where there is a basis.** Consulting, maintenance and
  training have an account whose name says so. For AWS and Hetzner two
  accounts are equally plausible, so nothing is proposed.
- **Applies to the future:** an invoice with the same description in a
  later export is booked without a question.
- **Checked:** `verify` fails if anything waits for an account or for the
  cent and no decision of the same tenant exists for it.

- **Read at the end (D100):** this check was replaced by the wider one of D75.

## D63 — The preview is the decision itself, rolled back (2026-11-29)

"What will this do" is answered by applying the decision in a transaction
and rolling it back. There is no second implementation that estimates.

- **Reason:** an estimate that differs from the effect is worse than none.
  A test compares preview and effect field by field.
- **Cost:** a preview takes as long as applying, because it runs the Post
  and Match steps. Measured and revisited in P1.

- **Read at the end (D100):** the preview was not measured on its own. It runs the same three steps as applying (Post, Match, Decide), which D79 made fast.

## D64 — An answer can be replaced; nothing is lost (2026-11-29)

Replaces what the migration reviewed earlier in this increment did, which
refused a second answer. `decision` holds the current answer;
`decision_answer` holds every answer in order and cannot be updated or
deleted. A changed expense account reverses the live bookings made under
the old account and books them again, in the same transaction. A decision
cannot go back to open, and the same answer twice is refused.

- **Reason:** `docs/customer.md` promises that a decision can be changed
  later and that the books then show both. A final answer would have made
  a mistyped account permanent.
- **Payments are not touched:** they are matched to the invoice, not to a
  booking, so bank and payables do not move when an invoice is rebooked.
- **On the real export:** changing one answer reversed 30 bookings and
  made 30 new ones; all checks passed afterwards.

## D65 — The cent goes to the net amount, gross as stated (2026-11-29)

For the 24 invoices whose gross is one cent away from net plus VAT, the
only treatment offered is: book the gross the invoice states, the VAT as
stated, and let the net carry the cent. The entry's rule id ends in
`+CENT`.

- **Reason:** the gross is what the partner pays and what the bank shows;
  the VAT is what is declared. The net is the only amount nobody outside
  sees. Total effect on the real export: 24 cents.
- **Still a decision:** the system does not choose it silently; until the
  finance lead says so the invoices wait.
- **Rejected:** a rounding-difference account, which the chart does not
  have.

## D66 — Background work runs on BullMQ and Redis (2026-11-29)

Replaces D25. Loads run as jobs on a queue (`@nestjs/bullmq`, Redis in
Compose) with retries and backoff; `import_run` and `run_stage` stay the
record of what was done, and a retried job continues at the stage that
failed. Built in B9.

- **Reason:** the job description names queues, safe retries and recovery
  from partial failures as core experience, and the owner asked for it.
  D25's loop with an advisory lock met the customer's need with less; it
  did not show that experience.
- **Cost:** one more service to run and to test against. Tests use a real
  Redis, as they use a real database.
- **Unchanged:** safety does not depend on the queue. Every stage is
  idempotent, so a job that runs twice changes nothing.

## D67 — A dollar payment is booked at the rate of its day; the difference goes where the finance lead says (2026-11-29)

A payment in a foreign currency is converted at the rate of its booking
date (the last rate on or before it). The invoice is settled at the EUR
amount it was booked at; the difference is one line on an account the
finance lead chooses once, for all such payments. A part payment settles
its share of the booked amount; the last payment takes what is left, so
the invoice closes to the cent. The rule id ends in `+FX`.

- **Reason:** the chart has no account for exchange-rate differences, and
  choosing one is not ours to do. Without the difference line the invoice
  would stay open by a few euros for ever.
- **No proposal:** two accounts of the chart are equally arguable (6300,
  6855), and the proper ones (SKR04 4840 and 6880) are missing. The answer
  must be an expense account of the chart; a gain is a credit on it.
- **Limit, stated to the finance lead:** the statement gives dollars on a
  EUR account and not what the bank credited. The EUR amount is our
  conversion at the reference rate, not the bank's.
- **On the real export:** 38 payments booked, 36 with a difference; net a
  loss of 2,484.31.
- **Checked:** `verify` works the EUR value out again from the rate table,
  and fails if an invoice paid in full has anything left open in the books.
- **Rejected:** adding accounts to the customer's chart ourselves; a
  separate entry for the difference (two entries for one fact).

## D68 — A payment without an invoice number goes on a partner's account, by decision (2026-11-29)

Each of the 33 is one decision: whose is it? The answer books the payment
on that partner (receivables for a customer, payables for a supplier)
without an invoice, rule `PAY-ACCT`. A partner is proposed only when the
statement's name, which often lacks the legal form, fits exactly one
partner: 15 of 33.

- **Reason:** none comes from a known account and none has the amount of
  an open invoice, so no rule can place them, and the chart has no account
  for unidentified payments.
- **Not offered:** assigning it to an invoice. Nothing in the data
  supports one; setting a partner's credit against an invoice is a later
  step and not part of the migration.
- **Changed answer:** the booking is reversed and made again for the other
  partner, through the same matching step.

## D69 — Four kinds of decision book nothing (2026-11-29)

Overpayments (one decision for all; keep as credit, or refund), an
invoice reduced after it was paid in full (one each; the same two
answers), the partner listed twice (which record stands for both, or
neither), and the partner without a country.

- **Reason:** the facts are already in the books or in the master data.
  What is open is what the finance lead will do about them, and the
  reports need the answer.
- **One decision for all overpayments** because all are the same 10.00
  and an afternoon is short. A later overpayment falls under the same
  answer; the decision's evidence shows the new count while it is open.
- **The partner rows stay as exported.** A merge sets `merged_into_id`
  (a column made for it, not part of the exported content); the country
  lives in the decision and is read from there when a zero-rated invoice
  is booked. Loading the partner file again therefore finds no change.
- **A changed country** reverses the zero-rated bookings of that partner
  and books them again under the rule of the new country.

## D70 — The queue delivers; the database decides (2026-11-29)

How D66 was built. A load is a BullMQ job whose id is the tenant and the
batch. The worker is a second process of the same image. What each part is
trusted with:

- **Redis, the queue:** that a load is waiting, its retries with backoff
  (three attempts, 5 then 10 seconds), and noticing a worker that stopped.
  It holds the tenant id and the batch name; nothing of the export.
- **PostgreSQL:** everything that must be right. A stage is one
  transaction and a done stage is skipped, so a job delivered twice does
  nothing twice. One load per tenant at a time is an advisory lock held by
  the worker's database session, which the database releases when that
  session ends, however it ends.
- **Reason:** a queue delivers at least once and knows nothing of the
  data. A lock in Redis can run out while its holder still works; the
  database's cannot.
- **Only the unexpected is retried.** A file at fault fails once, with its
  reason.
- **The job is not the record.** It is removed when it ends; the run and
  its stages in the database are what the finance lead sees.
- **Tried in Compose on the real export:** the worker was killed during
  the fifth stage. Another took the load over about a minute after the kill, skipped the
  four finished stages, did the fifth again and finished: 1,690 invoices
  and 43 decisions, as `verify` gives.
- **Cost:** a takeover takes up to about a minute at the default claim of
  30 seconds. Shorter is a setting; a load that takes seconds does not
  need it.

- **Read at the end (D100):** 1,690 invoices and 43 decisions are the first export alone; with the second, 1,770 and 47.

## D71 — One process migrates; the others wait (2026-11-29)

The application applies migrations when it starts. The worker and the
`load` command change nothing and wait until every migration their code
knows is recorded as applied; after a minute they stop with a reason.

- **Reason:** two processes of one image start at the same moment.
- **Rejected:** a lock around the migrations. The first version held it on
  one connection while the migrations ran on others, and would have hung
  with a pool of one connection. An existing test uses such a pool, which
  is how it was seen before anything ran.

## D72 — A later export waits for the earlier ones (2026-11-29)

A batch is refused, with a reason and without a retry, until every
earlier batch in the export folder is loaded.

- **Reason:** the later export corrects the earlier one. Loaded first, its
  corrections would be read as new invoices and the first export's rows
  as the corrections.
- **Where:** in the function every caller uses, not in the queue, so
  `verify` and the command line are covered too.

## D73 — BullMQ gets its Redis client through its own hook (2026-11-29)

BullMQ 6 loads `ioredis` with `require()`, which this ES-module build
does not have. The client is constructed in `jobs/redis-client.ts` and
handed over through `RedisConnection.clientFactory`, the hook BullMQ
documents for it.

- **Rejected:** passing a ready connection to every queue and worker.
  BullMQ then leaves closing it to the caller, in each place.
- **Found by:** the first test run. The agent's knowledge of the library
  predated this change; it read the installed source instead of guessing.

## D74 — The code is documented for a first-time reader; the API with Swagger (2026-11-29)

Replaces the "few comments" rule of the same day. Every source file opens
with what it is for; every exported name has a TSDoc block that says what
it does in the customer's words; a field whose unit is not in its name
says it. Inside a function a comment still says only why. The HTTP API is
described with `@nestjs/swagger` and served at `/api/docs`.

- **Reason:** the code is read in a walkthrough by people who have not
  seen it. A name tells what a thing is called, not what it is for or what
  its numbers mean (cents, sign, what `null` stands for).
- **What stays from the earlier rule:** no comment that restates the code,
  no narration, no essay; the longer reasoning lives here and a comment
  names the decision.
- **Dependency:** `@nestjs/swagger`, the NestJS module for OpenAPI. Reason:
  the API's description is generated from the code that serves it, so it
  cannot drift from it. Its page is served from the application; nothing
  is loaded from another server.
- **Kept true by a test, not by the rule:** a route without a summary, a
  tag or a typed answer fails `app.e2e-spec.ts`. Comments have no such
  gate; a change to them is reviewed like code.
- **Cost:** response shapes are classes with a decorator per field. Request
  validation stays with zod (`CLAUDE.md`, API and UI); the two are joined when
  the first endpoint with a body is built (A1).

- **Read at the end (D100):** this replaces D56. The two descriptions of the API were joined in D85.

## D75 — Everything that waits is accounted for (2026-11-29)

Replaces the check "everything that waits for a decision has one", which
looked at five reasons and passed whatever else waited. Every open hold is
now one of three things, or the check fails:

- **A question in front of the finance lead.** A payment that names an
  unknown invoice, one of the wrong direction or currency, one with
  nothing open, or several whose sum does not fit, raises the same
  question as a payment that names none: whose is it? Answered, it is
  booked on that partner's account (D68).
- **A payment whose invoice itself waits.** It needs no question of its
  own; the invoice's question unlocks it.
- **Something the export lacks**: an exchange rate, an account of the
  chart, a foreign country for a zero-rated invoice. No answer can supply
  it; it is counted and shown.
- **Reason:** the old check's name promised more than it tested. On the
  real export nothing changes (367 items: 231 for a decision, 136 for
  their invoice, none for what the export lacks), but an export with an
  unknown invoice number would have left a payment waiting for ever with
  the check green.
- **A payment that can be matched is matched**, even when a partner was
  decided for it: the decision only applies while no rule can place it.

- **Read at the end (D100):** this replaces the check of D62.

## D76 — "A second load changes nothing" compares content (2026-11-29)

The check compared the number of rows per table and the journal's totals.
It now compares, per table, the number of rows and a fingerprint of their
content, so a row changed in place is seen. On failure it names the tables
and their row counts, never their content.

- **It found a fault the day it was written:** loading a finished batch
  again set its run to running and back to done, with a new time. For a
  moment a later batch waiting for it would have been refused. A finished
  run is now only read.
- **On the real export:** passes with no column left out of the
  fingerprint: a second load writes nothing at all.

## D77 — A load survives as many stopped workers as it has attempts (2026-11-29)

Follows D70. BullMQ takes a job over from a stopped worker once and then
fails it. The limit is now the number of attempts. When the queue gives a
load up, for whatever reason, the run is recorded as failed with a reason
for the finance lead; before, it stayed "running" for ever.

- **Also:** the connection pool is never smaller than two (`DB_POOL_MAX`,
  default 10), because a load holds one connection for the tenant's lock
  while its stages use another; `REDIS_URL` is read in full (`rediss://`
  for TLS, a database number, percent-encoded credentials).
- **Tested** with two workers in a row that take the load and stop; the
  test fails without the fix.

## D78 — Findings looked at and left as they are (2026-11-29)

From the same reading of every file. Each was checked against the code
and its tests.

- **A correction that returns to an earlier content is a repeat, and two
  corrections in one file apply in file order.** Both are tested and
  meant: the second export repeats rows of replaced versions, which must
  not replace the current one again.
- **Starting one load twice at the same moment** queues it once; both
  callers are told it was queued. Harmless, and closing it needs a lock
  for a message.
- **A bank charge in a foreign currency is booked without the
  exchange-rate decision.** There is no invoice whose booked amount it
  could differ from; a test now says so.
- **Dividing by zero in a part payment's share** needs an invoice with
  nothing open, which the matching rule refuses before.
- **A CSV file whose first line is empty is refused as having no header.**
  That is what it is.
- **A tenant's name is set when it is created and not changed by a later
  start; the log masks every field called `name`.** Both are intended; the
  second is the safety net of D31 and is documented where
  the list is defined.
- **Two files of one export with identical bytes count as one.** A file
  is known by its content; that is the rule that makes a repeated export
  harmless.
- **Left for later increments, noted there:** a merged partner is read by
  no report yet (B10); the interface's fixed company name and unchecked
  response (U1); a path segment that could carry a customer's value in
  the request log (A1).

- **Read at the end (D100):** closed later: the merged partner in D83, the checked response in D90. Still open: the request log writes the path as sent, so an invoice number in the address of a lineage call reaches the log. It is an id, not a name or an account number. Listed under "Left out".

## D79 — A stage decides row by row and writes in a few statements (2026-11-29)

Measured first, on the real export in a database of its own: the first
export took 19.0 seconds and 18,867 statements. No single statement was
slow; the time was the round trips, about half a millisecond each, for one
INSERT or UPDATE per row. The stages now collect what they decide and
write it at the end of a file or a stage, a chunk of 500 rows per
statement, inside the same transaction as before.

| First export | Before | After |
| --- | --- | --- |
| Statements | 18,867 | 1,031 |
| Whole load | 19.0 s | 2.7 s |
| Invoices (`resolve`) | 5.4 s | 0.4 s |
| Posting (`post`) | 4.7 s | 0.8 s |
| Bank (`match`) | 7.5 s | 0.8 s |

- **Nothing about the rules changed:** the 322 database tests passed
  before the first measurement after the change, and `verify` gives the
  same books.
- **Ids are made by the application** for invoices, versions and journal
  entries, so that a row can name another before either is written.
- **Kept true by a test:** loading 60 invoices takes exactly as many
  statements as loading 5.
- **Not done:** holds and findings are still written one by one (a few
  hundred statements on the real export); streaming the files and `COPY`
  for landing, which only matter for files much larger than these.
- **Rejected:** more connections or parallel stages. The time was not
  spent waiting for the database to work, but talking to it.

## D80 — After a stage, the database is told what the tables now hold (2026-11-29)

Each stage ends with `ANALYZE` on the tables it filled.

- **Evidence:** the statement that finds the invoices to post, run as the
  application role right after the first load, took 754 ms with nested
  loops and 1.6 million index probes, because the planner still took the
  journal for empty. With statistics it took under 2 ms with hash joins.
  Run as the owner it was fast either way: the difference only shows
  under row-level security, where each table carries the tenant filter.
- **Why it is not left to the database:** autovacuum analyses a table
  about a minute after it changed. The next stage runs within a second.
- **Measured effect after D79:** the first load 3.0 s to 2.7 s. Small
  here; the point is that a plan no longer depends on timing.

## D81 — Every setting is listed in `.env.example`, and a test keeps the list true (2026-11-29)

At the owner's request. The file names every environment variable the
code and Docker Compose read, with its default and a line on what it
does. Nothing in it is needed to run the system. Compose now passes the
worker's settings through, so a `.env` beside it takes effect.

- **Kept true by a test:** a setting the code reads and the file does not
  name fails `env-example.spec.ts`, and so does one the file names that
  nobody reads, or a default that differs from Compose's.
- **No secret is in it:** the only credentials are those of the local
  database, which are in `docker-compose.yml` already.
- **Not added:** a library that loads `.env` into the application.
  Compose reads it by itself; on the host the shell does.

## D82 — The results are generated, and hold no row of the export (2026-11-29)

`npm run results` loads the export into a database of its own, runs every
check of `verify`, reads the reports and writes `docs/results.md`. The
file is never edited by hand.

- **Reason:** the brief asks for results that are easy to check. A file
  written by a person can drift from the system; this one cannot, and
  `git diff` after running the command shows any change.
- **Tied to its input:** it lists the fingerprint of each export file, so
  the numbers belong to exactly those files.
- **Deterministic:** no time of generation, no id. The same export gives
  the same file, which a test shows.
- **What is in it:** counts, totals, account numbers and names of the
  chart, rule and reason names. **What is not:** any partner, invoice
  number, IBAN or text of a row. The repository is public and the export
  is not in it; a test fails if a name or number of the test export
  appears in the output.
- **State shown:** both exports loaded and no decision answered, because
  the decisions are the finance lead's and not ours to make for the
  record.

## D83 — Open items are read from the journal, as of a stated day (2026-11-29)

An open item is the balance of the journal lines on 1200 or 3300 that
name one invoice, or, without an invoice, one partner. The report groups
them by age (not due, 1 to 30, 31 to 60, 61 to 90, over 90 days).

- **Reason:** nothing is stored twice, so the open items cannot disagree
  with the two accounts. A test adds them up against the trial balance.
- **The day is a parameter.** Without one it is the day of the last bank
  transaction, the last day the books know anything about. Today's date
  would make the same books give a different report every day.
- **A credit is shown as a negative open amount** of the partner
  (overpaid, or paid without an invoice), not netted against their
  invoices: that is the finance lead's call.
- **A partner listed twice appears as the one that is kept**, once the
  finance lead has said which.
- **An invoice that waits is not an open item.** It is not in the books
  yet; it is counted under "waiting" with its reason.
- **Cost at this size** (`EXPLAIN ANALYZE` on the loaded first export):
  open items 15 ms, a page of an account's lines 7 ms, one invoice's path
  under 1 ms. An account's lines are sorted before the page is cut, which
  is fine for hundreds of lines and would become keyset paging for
  hundreds of thousands.

## D84 — One shape for every error, and nothing of the system in it (2026-11-29)

Every answer that is not a success is `{ error: { code, message, details? } }`.
The codes are `validation_error` (400), `unauthorized` (401), `forbidden`
(403), `not_found` (404), `conflict` (409), `unavailable` (503) and
`internal_error` (500). A filter turns whatever is thrown into that shape.

- **Reason:** the interface decides by the code and shows the message; a
  person can read the message; nobody has to parse a framework's page.
- **A fault of the system says nothing about itself.** Anything that is
  not thrown on purpose becomes `internal_error` with a fixed sentence,
  and the log gets the error's name only. A test renames a table and
  checks that no word of the statement reaches the caller.
- **A validation error names the field and what was expected**, never
  what was sent.
- **Added to the planned codes:** `unauthorized`, for a call that names no
  role, and `unavailable`, for the database, the queue or the export
  folder being out of reach.

## D85 — Input is checked with zod at the controller; answers are described by classes (2026-11-29)

Each route parses its parameters, query and body with a zod schema before
anything uses them; what the schema does not name is dropped. The shape
of an answer is a class with a Swagger decorator per field.

- **Reason for two tools:** zod checks what arrives, at run time, and
  gives the reason per field. Swagger describes what goes out, from the
  same code that sends it (D74). Neither does the other's job well.
- **Dependency:** `zod`, named in the working agreement from the start.
- **Found by a test:** a date of the wrong shape reached a conversion
  that throws, and the API answered 500. A well-formed date that does not
  exist (30 February) and text that is no date now each get one message.
- **The answer to a decision is checked twice:** its shape by zod, its
  meaning (is this an expense account of the chart?) by the decision
  rules, which answer with the same error shape.

## D86 — The role comes in a header, and the server enforces it (2026-11-29)

`x-role: finance_lead` or `x-role: tax_advisor`. A guard refuses a call
without a known role (401) and a role that may not call the route (403).
Liveness, readiness and the documentation ask for no role.

- **What each may do:** the tax advisor reads the trial balance, the open
  items and the lineage. Loads, quality and decisions are the finance
  lead's, reading included.
- **This is not authentication,** and the README says so under "Left
  out": anyone who can reach the port can name any role. The boundary is
  enforced on the server all the same, so that sign-in can be put in front
  of it without touching a route.
- **Masking of bank account numbers** for the tax advisor has nothing to
  act on yet: no route returns one.
- **Who answered a decision** is recorded as the role, since there are no
  users.

## D87 — Concurrent requests are settled by the database and the queue (2026-11-29)

No lock in the application. Two answers to one decision at the same
moment: the decision row is locked, one is applied, the other sees the
result (the same answer is refused with `conflict`; a different one is
applied after it, and both stay in the history). Two starts of one load:
one job, because the job's id is the tenant and the batch.

- **Tested through HTTP** with both requests sent at once.
- **Readiness** (`/api/ready`) asks the database and the queue, each with
  two seconds to answer, and names what is down. Liveness does not depend
  on either.

## D88 — The interface keeps server state in the query cache and the rest in the address (2026-11-29)

No store and no router. What the API said lives in TanStack Query only;
who is looking (and, later, which view) lives in the search parameters,
read with one small hook. The role is sent with every call in `x-role`.

- **Reason:** a reload or a pasted link shows the same thing, and there is
  no second copy of server data to go stale.
- **A load in progress is watched by asking again** every second and a
  half, and only while something is queued or running.
- **Whenever the state of the loads changes, every other panel is asked
  again.** Found in the browser, not by a test: after a load finished, the
  figures below still showed the numbers of before. A test now holds it.
- **The tax advisor's overview makes no call at all:** the server would
  refuse the loads and the quality summary, so the screen says what that
  role can read instead of showing an error.
- **Rejected:** `react-router-dom` for one screen; it returns when there
  are views to route between (U2).

- **Read at the end (D100):** the "no router" part is replaced by D91; the view is the path, and the search parameters hold who is looking and the page.

## D89 — The interface is built with Mantine (2026-11-29)

At the owner's request, after a first version in plain HTML and CSS.
Mantine 8 with its PostCSS preset; one theme in `theme.ts`; Tabler icons.

- **Reason:** tables, badges, alerts and a responsive grid come tested
  and accessible instead of hand-written, and one theme keeps the
  screens consistent.
- **Conventions:** the theme is the one place for colours and sizes; an
  `ErrorState` (a failure, with Retry) is a different component from
  `NoDataFound` (a legitimately empty result), so the two can never be
  mistaken for each other; every data panel goes through one wrapper that
  renders loading, error and data.
- **Behaviour was pinned first:** the 38 tests of the plain version passed
  before the change and pass after it, with only the queries for the role
  switch and the stage list adapted.
- **Cost:** the stylesheet grows from 3 kB to 199 kB (29 kB compressed)
  and the script from 266 kB to 361 kB (111 kB compressed). Served from
  the application itself; nothing comes from another host.

## D90 — React Query is organised by a key factory, options per resource and checked answers (2026-11-29)

At the owner's request. Three conventions:

- **One factory for query keys** (`queries/queryKeys.ts`). A key is never
  an array written in a component, so an invalidation cannot miss a query
  whose key was spelt differently. Keys are hierarchical and carry the
  role: what one role may see is never served to the other from the cache.
- **Query options per resource** (`queries/*.options.ts`): the key, the
  fetch, and how often to ask again live together; a screen only says
  `useQuery(loadsOptions(role))`.
- **Every answer is checked with zod** (`schemas/`) before a screen sees
  it, and the types are inferred from the schema. Before, an answer was
  cast to its type, which was one of the findings of the documentation
  pass: an API changed apart from the page would have shown wrong numbers
  with confidence. Now it shows "the system answered in a way this page
  does not understand".
- **A malformed answer stops the panel; it is not dropped quietly.** Some
  interfaces skip a bad record and carry on, so the screen never goes
  blank. Here a wrong number in the books is worse than no number, so the
  panel says so and offers Retry.
- **Dependency:** `zod` in the frontend too; it is already the backend's.
- **Pagination, routing, notifications and modals** are taken up with the
  first screen that needs each (U2, U3), not before: none of U1's lists
  can grow.

- **Read at the end (D100):** taken up later: routing in D91, pagination in D92, notifications and the dialog in D94.

## D91 — The interface has addresses, and the server answers them (2026-11-29)

`react-router-dom` now that there are views: `/` (overview), `/books`,
`/books/accounts/:number`, `/open-items`, `/invoices/:invoiceNo`. The
server answers any GET that is not the API and not a file with the
interface's own page.

- **Reason:** a tax advisor is sent a link to an account or an invoice;
  a reload must show the same thing. Without the fallback a reload of
  `/books` was a 404.
- **What the fallback never does:** answer `/api/…` (an unknown API
  address stays a JSON 404), answer anything but GET, or hide a missing
  script (a path with an extension still gets its 404).
- **The role travels with every link** inside the interface, so following
  a number never changes who is looking. It replaces D88's "no router".

## D92 — One pager for every list that can grow, with its state in the address (2026-11-29)

`TablePagination` and the `usePaging` hook: the page and its length are
the search parameters `page` and `size`; the lengths offered are 10, 25,
50 and 100, and anything else falls back to 25; the pager says "x to y of
N"; every control has a label; a phone shows fewer page numbers.

- **Reason:** account 1200 has 2,217 lines on the real export. A link to
  "page 3 of account 1200" must mean the same rows tomorrow.
- **The ceiling is enforced twice:** the interface offers at most 100 and
  the API refuses more.
- **While another page is on its way the present one stays on screen**,
  so the table does not jump.
- **Used by** an account's lines and the open items; nothing else in the
  interface can grow.

- **Read at the end (D100):** since D94 the queue of questions uses the same pager.

## D93 — Open items are paged by the server, with the totals of everything (2026-11-29)

`GET /api/books/open-items` takes `side`, `limit` and `offset`. With
`side`, `items` is one page of that side and empty for the other; totals,
ages and the new `count` per side are always those of everything. Without
`side` the answer is as before.

- **Reason:** the screen shows one side at a time (489 items on one, 49 on
  the other) and needs the totals of both for the table by age. One call
  gives both.
- **Cost, accepted:** the server still reads all open items to cut a page,
  because the totals need them anyway. At this size that is 15 ms (D83).

## D94 — An answer is previewed on the screen before it is given (2026-11-29)

The screen of one question shows its evidence, what the system proposes
(or that it proposes nothing, and why), every answer given so far, and a
control that fits the kind of question. "See what it would do" asks the
server for the preview (D63) and shows it in a dialog: what is booked or
reversed and each account's balance before and after. Only "Give this
answer" in that dialog changes anything.

- **Reason:** the finance lead decides about hundreds of bookings with one
  click. They see the consequence first, from the same code that will
  apply it, not an estimate.
- **The proposal is filled in, never applied.** A question with a
  proposal opens with it chosen; it still takes the preview and the click.
- **A changed answer is said to be one:** the form says that the present
  bookings are reversed and booked again, and the same answer cannot be
  sent twice.
- **After an answer every other view is asked again:** the books, the open
  items and the queue all change with it.
- **The evidence and the answers are free-form on the wire** (they depend
  on the kind of question), so the page reads them field by field and
  leaves out what is missing or of another type instead of guessing.
- **The queue is paged by the server** (`limit`, `offset`, with `total`
  and the number still open): 33 of the 47 questions on the real export
  are single payments, and that number grows with the data.
- **Dependency:** `@mantine/notifications`, for the confirmation after an
  answer. The dialog is Mantine's own `Modal`.
- **The tax advisor's view of this screen makes no call** and says whose
  part it is.

- **Read at the end (D100):** the addresses are `/decisions` and `/decisions/:id`.

## D95 — The one command loads the first export; a later one is started by a person (2026-11-29)

With `AUTO_LOAD=true`, which Compose sets, the application queues the load
of the first export when it starts, if that load was never started and is
not in the queue.

- **Reason:** the reviewer and the customer run one command and find books,
  not an empty screen with a button.
- **Only the first export.** A later export is new data arriving at a
  company that already has books. The finance lead starts it and watches
  what it changes; that is also where the system shows that loading twice
  changes nothing.
- **A load that failed is not started again by a restart.** Its run exists,
  so the rule "never started" does not hold; the overview shows the reason
  and the button to try again. A restart that silently retried would hide
  a failure.
- **Off by default in the code.** Tests and development start the
  application without loading anything; only Compose turns it on.
- **Queued, not run in the application:** the same job, the same worker,
  the same retries and lock as a load started by hand (D70).
- **If the queue cannot be reached at that moment** the application logs
  it and starts; the load can be started from the overview.

## D96 — Without the export the application does not start (2026-11-29)

When it is to load by itself, the application first looks at the export
folder. If the folder is missing, holds none of the export's files or
lacks some of them, it prints one sentence that names the folder, the
missing files and what to do, and exits with code 1.

- **Reason:** the alternative is a running system with empty books and a
  failed load somewhere in a log. The person who forgot to put the folder
  there should read that in the terminal, in words.
- **Checked before anything is started or written,** so nothing is half
  done.
- **Compose stops with it:** the worker starts only once the application
  is healthy (`/api/ready`: schema current, queue reachable), so a refusal
  ends the whole `docker compose up` with a non-zero code instead of
  leaving a worker waiting.
- **Docker creates an empty `export/` when the folder is not there** (it
  is mounted). That case reads "holds none of the export's files", which
  is why it has its own sentence.
- **Only names of files are checked here.** What is inside them is the
  pipeline's business, row by row, with its own findings.

## D97 — Mutation testing of the pure rules: 97.73 percent, every survivor named (2026-11-29)

Stryker changes the code of `backend/src/core/` one small step at a time
(a `<` into `<=`, a text into another, a condition into `true`) and runs
the tests. A change no test notices is a survivor. `npm run mutation`
runs it in about a minute and fails under 90 percent.

- **Reason:** coverage of 100 percent says every line ran, not that a
  test would notice if the line were wrong. For parsing, money, matching
  and posting rules that difference is the point.
- **Only the pure rules,** with their own tests and no database: 2,026
  changes are judged in a minute. The pipeline and the API are tested
  against PostgreSQL, where one change would cost seconds.
- **Result:** first run 92.05 percent (161 survivors). After 81 more
  tests (715 to 796) 97.73 percent: 1,962 killed, 17 stopped by time-out (counted
  as noticed), 46 survivors, none without a test, 1 that ends in an error.
- **What the 115 killed survivors were:** gaps in the tests, not errors in
  the rules. Lists never checked entry by entry (the EU countries, the
  columns each file must have), the field a finding names, patterns never
  given text before or after the value, and amounts of exactly zero.
- **No rule was changed and no test was removed** to reach the number.

The 46 that remain cannot be noticed by any test, because the changed code
behaves the same. By reason:

| Reason the change makes no difference | Where | Count |
| --- | --- | --- |
| A check for "no value" in front of a pattern or list test. Without it the pattern is asked about nothing and refuses it too. The check is there for the compiler and the reader. | `validate/account.ts:35,43`; `validate/bank-transaction.ts:70`; `validate/fx-rate.ts:37`; `validate/invoice.ts:89,91,98,116`; `validate/partner.ts:80,113,196`; `ageing.ts:28` | 12 |
| The empty text used for a missing value is replaced by other text. Both are refused by the parser or the list that reads it next. | `validate/bank-transaction.ts:54,58,62`; `validate/fx-rate.ts:32,40`; `validate/invoice.ts:69,106,110,132,137`; `matching/payment.ts:135`; `matching/reference.ts:31`; `decisions/kinds.ts:140` | 13 |
| A type check on an answer, in front of a list of texts that would refuse anything else anyway. | `decisions/kinds.ts:209,225`; `matching/payment.ts:113`; `files/bank-json.ts:75` | 4 |
| A second condition that is always true or false together with the first, after an earlier return. | `posting/payment.ts:117` (3 changes), `171`; `posting/invoice.ts:257`; `matching/reference.ts:43` | 6 |
| A loop that runs one step past the end and finds nothing there; a start value always replaced before it is read; a count that is always zero because the text has already been accepted as JSON. | `files/bank-json.ts:94,127,130,134` | 4 |
| The later exports are sorted a second time; the file names were already read in order. | `files/export-files.ts:127` (2 changes) | 2 |
| Zero treated as negative: the result is zero either way. | `money.ts:160` | 1 |
| Stryker's own placeholder text put into an empty list or an empty name. It would differ only for a partner or an answer with exactly that text. | `decisions/kinds.ts:115,246`; `posting/rates.ts:33` | 3 |
| Two rates of one currency for the same day would be ordered differently. The table allows one rate per currency and day, and the lookup is only ever given the table's rows. | `posting/rates.ts:38` | 1 |

- **Not removed in this increment:** the checks and the second sort that
  the table shows to be without effect. Taking them out changes rules
  that are otherwise finished, for a number; each is one line that says
  what the code means.
- **Dependencies:** `@stryker-mutator/core` and
  `@stryker-mutator/vitest-runner`, for development only. Both were named
  in the working agreement from the start.
- **The report** (`backend/reports/mutation/`) is generated and not
  committed.

## D98 — The browser smoke test is cut (2026-11-29)

One automated test that drives a browser through the whole system was
planned as the last quality increment and named first on the cut line. It
is not built.

- **Reason:** time, and it would repeat what is covered. The API is tested
  through HTTP against real PostgreSQL and Redis; every screen has tests
  for its states and actions; and every screen was tried by hand in a
  browser at three widths in the increment that built it.
- **What is lost:** nothing proves by machine that the built interface
  and the API still fit together after a change. The rehearsal from a
  fresh clone does it once, by hand.
- **Nothing else on the cut line was cut.**

## D99 — The transcript is handed in without what the tools read and returned (2026-11-29)

The session in which the system was built is in `docs/agent-log/`: every
message I typed, every answer of the agent in words, and one line per
tool call with its stated purpose. The inputs and outputs of the tools are
not in it.

- **Reason:** the outputs are where the customer's data is. The agent
  read the export to profile it (D09), so command output holds names,
  e-mail addresses and bank account numbers. Removing them value by value
  from 22 megabytes of output cannot be shown to be complete; leaving the
  output out can.
- **Then scrubbed:** lines that concern work outside this project are
  left out; paths, e-mail addresses and account names are replaced by a
  word in angle brackets.
- **Then checked:** the transcript and every other document were searched
  for each of the 770 distinct names, contact persons, e-mail addresses,
  bank account numbers and VAT ids of the export. The search found one
  hit, in this log: an invalid VAT id quoted as an example in an earlier
  decision. It is replaced by a description.
- **What a reader loses:** the diffs and the command output. The diffs
  are the pull requests, one per increment; the output of the gates is
  quoted in each pull request.
- **The agent's reasoning between messages is not in it either.** It is
  not part of what the agent said to me, and I did not review it.

## D100 — The decision log was read through at the end, and corrected by adding (2026-11-29)

Before the hand-in, a reader with no part in writing this log compared
every decision with the code and with the generated results, and reported
where the log no longer held. It found 45 places.

- **How they were corrected:** by a last line on the decision, "Read at
  the end", that says what is true now. Nothing above such a line was
  changed, so the log still shows what was believed when each decision
  was made. 31 decisions carry such a line.
- **What the places were:** a decision replaced later without saying so
  (7); a number from profiling or from the first export where the
  finished system gives another (7); a name that changed (4); "later" for
  something since built, or a promise not kept (11); two places that said
  opposite things (5); and wording only someone who was there would
  understand.
- **One was not about the log but about the code.** D38 says a message
  about a bad file never repeats text of the file. For a bank file that is
  not JSON it did: the parser's own message was passed on, and it quotes
  about ten characters around the error. It is now the fixed sentence "it
  is not valid JSON", with a test.
- **Two promises were not kept and are now listed under "Left out":** the
  list of notes for the tax advisor (D21), and an invoice number in the
  address of a call reaching the request log (D78).
- **Not changed:** who "I" is. In the early decisions "my first proposal"
  is the agent's (D03, D04); from the reader's side, "I" everywhere else
  is the developer. "The owner" in the later decisions is also the
  developer, and "the working agreement" is `CLAUDE.md`. The increment
  ids (P1, A1, B9, B10, U1 to U3) are those of `plan.md`.

## D101 — The browser smoke test is built after all; replaces D98 (2026-11-29)

D98 cut the one test that drives a browser through the whole system. With
every other increment done and the rehearsal passed, it is built:
`npm run smoke`.

- **What it does:** starts the built application and the built worker as
  two processes, on a database of their own on the Compose PostgreSQL and
  with keys of their own in its Redis, reading a small invented export.
  A headless Chromium then walks as the finance lead: the export loads by
  itself and one invoice waits; the books balance; a figure is followed
  to `invoices.csv:3` and that line of the file is read and compared; the
  open items equal the balances; an answer is previewed, given, and books
  the invoice that waited; books, open items and overview show it; the
  tax advisor reads the books and is not shown the questions. Any error
  in the browser's console, any answer of 400 or above, and any error in
  the two processes' logs fails it.
- **Why not through Docker:** the walk needs a known, invented export and
  a clean database each time, and Compose mounts `export/` and keeps its
  volume. Two processes from the same build give that in about ten
  seconds and leave a running installation alone. What it does not cover
  is the image and the Compose file; those are covered by the rehearsal,
  by hand.
- **Why Playwright:** it waits for what a person would see (roles and
  names, not selectors), and brings its own browser.
- **The export:** the small books of the other tests plus one supplier
  invoice whose description names no account. Without it no question of
  the small books books anything when answered, and the walk could not
  show an answer changing the books. Every figure asserted can be worked
  out by hand from that file.
- **Not part of `npm run test`:** it needs a build and a browser that is
  downloaded on first use (about 100 MB). It is its own command.
- **Rejected:** driving the real export. Its values would then be in the
  test's assertions, and the customer's data stays out of the repository.

## D102 — The customer document is shortened to two pages; D17 holds for what it promises (2026-11-29)

The brief asks for one to two pages. The document as written before the
build had 1,177 words and printed on three pages (A4, 11 point). It now
has 853 and prints on two.

- **How:** by cutting what was said twice and by saying things in fewer
  words. One paragraph of background, three questions whose answers the
  press release already gives, and the step for the second export (now
  one sentence in the press release) were removed or folded in.
- **Not changed:** what the document promises. D17 said the document is
  not edited to match the build, and that still holds: the five promises
  the build does not keep as written (README, "Left out") are all still
  in it, worded as before.
- **Rejected:** leaving it at three pages. It was the one hand-in that did
  not meet the brief's own measure.

