# Decision log

The significant decisions in the order they were made, each with its reason
and the alternative that was rejected. A decision is added in the same
change that acts on it. Nothing here is rewritten later: a decision that is
reversed gets a new entry that names the one it replaces.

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
  NestJS is the one I have run in earlier projects, so I can defend it line
  by line; its modules give each concern (imports, books, decisions,
  reports) a visible boundary.
- **Rejected:** Fastify alone. Less framework to explain, but less familiar
  to me, and structure would have to be invented.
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

## D21 — What is not derivable is booked as exported and noted (2026-11-29)

260 outgoing invoices carry 7 percent VAT, and 11 zero-rated invoices go to
a customer without a valid VAT id. Both are booked exactly as the old
system had them and listed for the tax advisor.

- **Reason:** the migration's job is to carry the books over faithfully and
  to make what is questionable visible. Changing a tax rate is not a
  decision a migration tool may take.
- **Rejected:** "fixing" the rate or refusing the rows.
