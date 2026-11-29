# Agent log

How AI agents were used to build this, written as the work happens.

## Setup

- **Agent:** Claude Code, one main session, on my machine.
- **Context it is given:** [CLAUDE.md](../CLAUDE.md) (the rules: one
  increment at a time, gates before review, no export data anywhere, every
  decision logged, guards never loosened) and [plan.md](../plan.md) (the
  increments in order, the baseline from profiling, the cut line).
- **How the work is split:** one increment of the plan is one pull request.
  The agent implements and runs the gates; I review the diff and the gate
  output and merge. The agent never merges.
- **How I check it:** the gates (typecheck, lint, tests, coverage
  thresholds, later the reconciliation check on the real export), the seven
  review lenses in CLAUDE.md section 6, and reading the diff.
- **Transcripts:** the session is in [agent-log/](agent-log/README.md),
  one file per increment: what I typed, what the agent answered, and one
  line per tool call. What the tools read and returned is left out, and
  the rest was searched for every value of the export (entry 33).

## Entries

Each entry: what happened, how it was caught, what changed.

### 1. Planning before any code (2026-11-29)

I asked for a plan before implementation. The agent read the brief,
profiled the six export files with throwaway scripts, and wrote the
findings with counts into plan.md section 1 (duplicates, corrected rows,
mixed date formats, reference formats in the bank file, accounts missing
from the chart). It also listed eight questions the data raises instead of
assuming answers, for example which row of an `open`/`corrected` pair is
the valid one.

Caught by the profiling itself: 160 of 161 IBANs fail the checksum, so a
validation that rejects on checksum would have rejected the whole partner
file. It became a rule in CLAUDE.md before any validator existed.

### 2. The agent proposed Python, then no ORM; I overruled both (2026-11-29)

The agent's first recommendation was Python with SQLite (smallest to
finish). I pointed it to the job description; the stack became TypeScript,
Node.js, React and PostgreSQL. It then planned plain SQL with a hand-made
migration runner and Fastify. I required an ORM and chose NestJS and
Sequelize, keeping hand-written migrations.

Lesson for directing it: the agent optimised for "smallest thing that
works"; the audience and the role were context it did not weigh until told.
They are now the tie-breaker rule in CLAUDE.md section 2.

### 3. A hand-written scaffold instead of the official one (2026-11-29)

Asked for a bootstrap, the agent wrote the NestJS project by hand with
Jest. The tests failed: NestJS 12 is ESM-only and Jest could not load it.
The agent then tried to pin NestJS 11.

Two things were wrong, caught in different ways:

- The pin never happened. The install command failed with a dependency
  conflict, but it was piped through `tail`, so the command chain continued
  as if it had succeeded. This is the exact mistake CLAUDE.md warns about
  ("never pipe a guard through `tail` before `&&`"). It was caught only
  because the same command printed the installed version at the end, and it
  still said 12.
- The approach was wrong. I told the agent to use the official generators.
  It discarded its scaffold and ran `nest new` and `npm create vite`, which
  produce a working ESM setup with Vitest. Decision D04.

Changed: the scaffold; the rule in CLAUDE.md that both applications follow
their generator's conventions; the agent now runs gates without pipes and
prints each exit code.

### 4. Instructions inside generated files were treated as data (2026-11-29)

`nest new` writes a `backend/AGENTS.md` addressed to coding agents. Part of
it describes a hosted telemetry service and gives a command to connect the
agent to it. The agent did not follow it, reported it to me, and removed
that section together with the generator's deploy script, because the
system must make no outbound request. Decision D13. The NestJS notes in the
same file (ESM imports, Vitest, validation with Zod) were kept: they are
correct and useful context.

### 5. Checks before the first push (2026-11-29)

Before pushing, the agent checked who would push and where, and reported
two things I had not asked about: the new repository is public, and the
GitHub command-line login on this machine is a different account from the
one that owns it (so pull requests cannot be opened from the command line
until that is fixed). Nothing was pushed until I had seen both.

### 6. Two wrong statements in the first profiling pass (2026-11-29)

The baseline the agent wrote into `plan.md` said that the 38 bank
transactions without a counterparty account were the 38 US dollar payments,
and that 547 invoices had no payment. Both were wrong.

- The first was an inference, not a measurement: two different findings
  each had the count 38 and the agent wrote them down as the same rows.
  They are the 30 bank fees and the 8 refunds.
- The second came from a first matching pattern that did not yet read
  references without a hyphen or with two invoice numbers. The figure is
  452.

Caught in increment D2, whose job was to re-derive every number with a
file and line before any code depends on it; the second script cross-
tabulated the two properties instead of comparing totals. Both are
corrected in `plan.md` and listed in `docs/data-findings.md` section 8.
New rule in `CLAUDE.md`: equal counts are not proof that two findings are
the same rows.

The same increment also overturned three assumptions in the plan, in the
other direction: underpayments turned out to be exact halves (a rule, not
55 decisions), overpayments are exactly 10.00 each, and no unreferenced
payment has the amount of any open invoice (so the planned "candidate by
amount" matching would never have found anything). The matching tiers in
`plan.md` were revised before any of them was built.

### 7. I changed my mind about who merges (2026-11-29)

I first told the agent to merge pull requests itself, then took it back:
the agent opens them, I merge. Its merge attempt on the first pull request
had already failed harmlessly because I was merging it on GitHub at the
same moment. The rule in `CLAUDE.md` is back to "never merge".

### 8. A count in the findings was one too high (2026-11-29)

The findings said five invoices were "reduced after they were paid" and
listed five decisions. Writing the design, the agent worked through what
each of the five would do to the books and found that one of them had only
been half paid: after the reduction less remains open, and nobody has to
decide anything. Four decisions, not five. Corrected in
`docs/data-findings.md` in the same pull request as the design.

How it was caught: by having to say, case by case, which entries would be
booked. A count in a table did not force that; a posting rule did.

### 9. The first database increment: five things the tests caught (2026-11-29)

Before building on it, the agent proved the riskiest assumption with a
throwaway test: that Sequelize 6 (CommonJS, decorators) works inside
NestJS 12 (ESM only) under Vitest. It does. Then, in B1:

- **Defaults that were not there.** The migration first used Sequelize's
  `DataTypes.UUIDV4` and `DataTypes.NOW`. Reading back the created schema
  showed no default on any id or timestamp column: Sequelize fills those in
  from JavaScript and writes nothing into the table definition. Caught
  because the agent queried `information_schema` instead of trusting the
  call. Now real database defaults, with a test that inserts by SQL.
- **"No tenant" is not always NULL.** The policy compared the tenant column
  with `current_setting(...)::uuid`, on the assumption that an unset
  setting is NULL. On a connection that carried a tenant in an earlier
  transaction PostgreSQL returns an empty string, and the cast raised an
  error. It failed closed, but for the wrong reason and with a confusing
  message. Caught by the isolation test that runs on a single pooled
  connection. I had already approved the migration when this was found;
  the policy now uses `NULLIF(..., '')`, and a second test covers writing.
- **Rejections nobody was waiting for.** Three tests created two failing
  promises side by side and awaited them one after the other. All tests
  passed, yet the test command exited 1: Vitest reports a rejection that
  is not yet awaited as an unhandled error. Caught because the gate's exit
  code was read, not the "passed" line.
- **A table renamed behind my back.** The connection's snake_case naming
  rule also renamed Sequelize's own `SequelizeMeta` table. Caught by the
  migration test's list of tables; the name is now given explicitly.
- **A branch that could not be covered.** Coverage fell to 75 percent of
  branches on two lines: a check for an impossible case, and a branch the
  compiler generates for decorator metadata. The agent did not add an
  ignore comment (the rules forbid loosening a guard). It removed the
  impossible check and injected the connection by token with a type-only
  import, which generates no branch.

Rules added to `CLAUDE.md` from this: read back the schema a migration
creates; never hold two rejecting promises side by side in a test.

### 10. Logging: one bug, and one thing checked instead of remembered (2026-11-29)

I asked for logging while the database increment was in progress. The
agent did not fold it into that pull request; it put it into the plan as
its own increment, placed before the pipeline so that every later
increment logs its own events, and added the rule about row content to
`CLAUDE.md` first.

- **Checked instead of remembered.** The agent's knowledge of NestJS is
  older than version 12. It read the installed logger's type definitions
  before writing anything and found that this version already supports
  structured fields at the top level of a JSON line and masking of named
  keys. Its first plan had been to write both by hand.
- **The bug.** The request log first used Express's `request.path`. A test
  for an unknown address expected `/api/unknown` in the log and got
  `/unknown`: Express shortens that property while a request passes
  through mounted routers, so the logged path depended on how far the
  request had travelled. Caught by the test that goes through the real
  application over HTTP; the unit test with a hand-made request object
  passed, because it contained the same wrong assumption. The path is now
  taken from the address as the client sent it, with the query string cut
  off, and the unit test's fake request has the two properties differ.

### 11. Parsing: a probed library, dead code, and a report made too early (2026-11-29)

- **Probed before relied on.** Before using the CSV library's line numbers
  the agent fed it a small file with a value spanning two lines. The
  library reported the following rows one line too high. The agent counts
  lines itself from each record's original text, and the test with a
  multi-line value pins it.
- **Dead code found by the coverage gate.** The agent wrote a function to
  strip the byte order mark from UTF-8 text, with a test. The test passed
  and branch coverage showed 98.78 percent: the branch that strips the mark
  never ran, because the platform's decoder already removes it. A passing
  test had been hiding a function that did nothing. The function is
  removed; the test stays and now documents the decoder's behaviour.
- **A report made too early.** The agent ran the fix, the documentation
  edits and the gates as one command, and announced the increment as
  complete in the same step, before reading the output. The first edit had
  failed on a text mismatch, so none of the edits had been applied and
  coverage was still at 98.78 percent. It read the output next, said so,
  and redid the step. Nothing had been committed. The lesson is the one
  already in the rules, applied to itself: read a command's result before
  reporting it.
- **Checked against the real export, without exposing it.** A throwaway
  script ran the built functions over all six files and printed counts
  only: every value in every date, amount, rate and percentage column is
  accepted, no row has the wrong number of fields, the Windows-1252 file is
  detected, and the count of rows where net plus VAT differs from gross is
  28, the same number the Python profiling found. Two independent
  implementations agree on it.

### 12. Landing: four corrections before review (2026-11-29)

- **An ignore comment, written and removed.** The agent's first version of
  the bank file walker ended with an unreachable line marked to be ignored
  by coverage. That is the suppression the rules forbid. It restructured
  the loop so that the line does not exist. A second unreachable-looking
  branch (the walk and the parser disagreeing on the number of
  transactions) was kept, because an input does reach it: a statement in
  which the list appears twice. There is now a test for exactly that.
- **An error message that would have leaked a row.** The message for a
  missing column first listed the columns that were found. Reviewing its
  own code against the privacy rule, the agent saw that for a file without
  a header those "columns" are the first row of data. The message now
  names only what is expected, and a test lands a headerless file and
  checks that nothing of its row comes back.
- **The database was right and the test was wrong.** Two tests started the
  second export while the first run was still unfinished and failed on the
  unique index from the first migration. The agent did not relax anything:
  the tests now finish the first run, and a new test asserts that starting
  the second one early is refused.
- **A wrong expectation in a fixture.** One test expected two rows from a
  delta file the agent had written with one. Found by the failing test and
  fixed in the fixture, with a comment saying what the file contains.

Checked on the real export, counts only: 3,514 rows land in about 0.2
seconds, a second landing writes nothing, and the number of rows that share
their text with another row is 72, which is the 24 identical pairs of the
first export plus the 48 unchanged rows of the second, as the findings
said. The bank lines in the findings were off by one against what the
system stores (they pointed at the `id` line, not the opening brace) and
are corrected.

### 13. Master data: a design gap, and scripts that failed twice (2026-11-29)

- **A gap in the design, found by building on it.** The second stage has to
  read values by column name, but landing stored only each row's original
  line; the header was not in the database. The agent stopped, added
  migration 003 (the split values beside the text) and changed the merged
  landing code to fill it. This migration was written after I had approved
  migration 002 and was flagged to me as not yet reviewed.
- **Edit scripts that failed, twice.** The agent applied several edits with
  one script that matches exact text. Twice the script stopped on its first
  mismatch, because the formatter had re-wrapped the lines since they were
  written, and the remaining edits were silently not applied. Both times it
  was caught because each step prints its own exit code and the agent read
  them before going on (the lesson of entry 11). It then rewrote the
  affected file whole and used shorter anchors for the rest.
- **Code simplified before review.** The first version typed the three
  loaders with a conditional type that inferred the record type from the
  validator. It worked and nobody could have explained it in a walkthrough.
  It is now three named types. A non-null assertion on the model's
  connection was replaced by passing the connection in.
- **Checked on the real export, counts only.** 420 rows of master data, all
  loaded, none rejected; a second run changes nothing. The findings match
  what profiling predicted, row for row: one partner without a country on
  line 19, one implausible VAT id on line 44, one missing on line 60, one
  probable duplicate on line 162 pointing at K00004, and 160 checksum
  notes.

### 14. Invoices: predictions written down first, then checked (2026-11-29)

- **The numbers were promised before the code existed.** When I asked the
  agent to start this increment it listed what the real export had to
  produce, from the findings: 1,690 invoices with 30 duplicates and 12
  corrections from the first export, then 80 new invoices, 60 duplicates
  and 5 corrections from the second. The first run of the finished stage
  gave exactly these, plus 1,770 invoices in total, 40 credit notes, 55 in
  dollars, 260 at 7 percent and 187 zero-rated, and gross totals equal to
  the cent to those of the Python profiling. Two implementations written
  separately agree, which is the strongest check available without a
  reference system.
- **A security detail checked, not assumed.** The agent knew that a view
  bypasses row-level security by default, created the view with
  `security_invoker`, and then proved it: it read the option back from the
  catalogue and queried the view as a second tenant.
- **The migration was tried before it was shown.** Before asking for
  review the agent applied migration 004 to a scratch database and made
  ten attempts to break its rules (update a version, replace one twice,
  write for another tenant, and so on). All ten were refused for the
  intended reason. The same attempts are now permanent tests.
- **A test that failed because the system was right, again.** A test for
  "the later export repeats a row" wrote a second file with exactly the
  first file's bytes. Landing recognised the content and read nothing, so
  there was no row to be a duplicate. The test was changed, with a comment,
  and nothing in the system.
- **Rounding, kept in one place.** Checking the VAT needed rounding, which
  until now lived only in currency conversion. The agent did not write a
  second rounding; it extracted the one function and put both callers on
  it, so the rule "a half goes away from zero" exists once.

### 15. The journal: an isolation gap found by trying to break it (2026-11-29)

- **A gap in tenant isolation, in merged code.** Before showing me the
  journal migration the agent tried its rules as a second tenant. Booking
  an entry "for another tenant" was allowed: the entry carried the second
  tenant's id, so row-level security accepted it, while its foreign keys
  pointed at the first tenant's invoice and accounts. The same was true of
  every table merged so far. The agent stopped, wrote a migration that adds
  the tenant to all 13 existing references, applied the same to the journal
  tables, and tried all 21 references again: each refused. It then made the
  attempt list a permanent test, with one more that compares the list to
  the database catalogue, so a future table cannot repeat the mistake.
  I had approved four migrations with this gap in them. Reading them did
  not find it; attacking them did.
- **I redirected the agent twice during this increment.** Migration names:
  I asked for timestamps. The agent renamed the two unmerged migrations and
  did not rename the four merged ones, because the name is what an existing
  database has recorded; it asked me instead. Comments: I asked for fewer.
  The agent had been writing a paragraph above most functions, following
  its own earlier rule that reasoning belongs in comments. The rule in
  `CLAUDE.md` is now the opposite: a comment only where the code cannot
  say why.
- **An ambiguous instruction, asked about before acting.** I wrote "remove
  unnecessary commits" and meant comments. One reading would have rewritten
  pushed history, which the rules forbid. The agent asked which I meant and
  changed nothing until I answered.
- **Scope cut to keep the pull request reviewable.** `npm run verify` was
  planned for this increment. The agent moved it to its own increment and
  said so in the plan, since this one already carried an unplanned
  migration.
- **Checked on the real export, counts only.** 1,610 of 1,770 invoices
  booked and 160 held (136 without an expense account, 24 with the cent);
  total debits equal total credits; the second export produced 5 reversals
  and 85 bookings; a second run of either booked nothing.

### 16. Trimming comments, with proof that nothing else changed (2026-11-29)

I asked for fewer comments. The agent first listed every comment block in
every file with a small script, then decided block by block: delete what
restates the code, shorten what explains why. Source and migration
comments went from about 770 lines to about 330; test comments were left,
since they mostly say where an expected value comes from.

Because the change touched 55 files, including four merged migrations, it
had to be provably comment-only. Two checks: a filter over the diff that
drops comment and blank lines leaves nothing, and the gates give the same
test counts and the same 1,127 covered statements as before.

While rereading its own comments the agent found two in a merged migration
that had become false (a hash described as "after normalisation", an
encoding named "latin1") and corrected them: a small example of why a
comment that restates the code is a liability.

### 17. Verify: a test that would have read the real export (2026-11-29)

- **A test reached for the customer's data.** One test of the command
  checked the default export folder by running the command with no folder
  given, which made the test load the real `export/` folder. It was caught
  because that test took over five seconds and timed out; on a machine
  without the folder it would simply have failed. Either way it broke the
  rule that tests use synthetic data only. The default is now a small
  function tested on its own, and no test touches `export/`.
- **Two expected numbers were wrong, in the test.** The agent wrote "9
  loaded" and "10 rows" from memory of an earlier fixture; this test's
  chart of accounts has eight accounts, not two. It recounted by hand
  (8 accounts, 2 partners, 1 rate, 4 invoice versions) before changing the
  expectation, instead of pasting the number the code printed.
- **No new coverage exclusion.** The command needs an entry point that is
  only run as a process. Rather than adding a file to the coverage
  exclusions (changing a guard), the agent let the existing entry point,
  `main.ts`, dispatch on its first argument. One branch that only a bug
  could reach (the message for "a second run changed something") was made
  a small pure function so that both outcomes are tested.
- **On the real export:** all 9 checks pass, from `npm run verify` and
  from the Docker image alike.

### 18. Renaming merged migrations: asked twice, then done carefully (2026-11-29)

I asked for timestamp names on migrations. The agent renamed the two that
were not merged yet and left the four merged ones, explaining that the
name is what a database records as applied, and asked whether I wanted
them renamed anyway. It raised the question three times in its summaries
without acting. When I told it to go ahead, it:

- set the half-finished bank increment aside untouched and did the rename
  as its own change from `main`, so that the pull request contains nothing
  else;
- took each new name from the time the file was first committed, not an
  invented one;
- did not delete the local database to make the problem go away, but
  updated its record of applied migrations with one statement and then
  started the application to confirm it applied nothing again;
- left the decision log and this log as they were where they mention the
  old names: they record what was true when written.

The earlier decision (D55) said the four would not be renamed. It is not
edited; D58 replaces that part and says why the rename was safe now and
will not be later.

### 19. The bank: predictions checked, a rule lapsed, a test that guards (2026-11-29)

- **Predicted, then measured.** Before building, the agent wrote down what
  the findings implied: 1,202 exact matches, 19 payments over two invoices,
  55 half payments, 18 overpayments, 30 bank charges. The stage booked
  1,036, 19, 54, 16 and 30. The agent did not accept "close": it
  reconciled the difference to zero. 38 dollar payments wait (35 exact, 1
  half, 2 over), and 136 payments wait because their invoice waits. With
  those, every predicted transaction is accounted for.
- **The comment rule lapsed, and I caught it.** Two increments after I
  asked for fewer comments, I asked whether the rule was being followed.
  The agent checked instead of answering from memory: it listed every
  comment in the files of this and the previous increment and reported
  that about a third still restated the code or ran too long, including a
  ten-line legend. It trimmed them (92 comment lines to 50). A rule in
  CLAUDE.md does not enforce itself; this one has no gate, so it needs me
  to look.
- **A test did its job on its author.** The test that compares the
  database catalogue with the list of cross-tenant attempts failed as soon
  as the bank migration added five references the agent had not written
  attempts for. That test exists because of the isolation gap found in the
  journal increment; it turned the same mistake into a red test.
- **Edits by exact text kept failing after formatting.** Three times in
  this increment a scripted edit stopped because the formatter had
  re-wrapped the lines it was looking for. Each time it stopped loudly and
  was noticed at once, but it cost three rounds. The agent now writes such
  edits as patterns that tolerate whitespace.
- **Hand-calculated expectations held.** The new verify expectations (5
  entries, 4,855.00; 18 rows loaded; 2,594.00) were worked out on paper
  from the fixture before the tests ran, and all passed first time.

### 20. Decisions, first half (B8a, 2026-11-29)

- **I said "follow the requirements" and the agent picked the wrong
  document.** It read that as the customer document, found that its own
  migration (which I had approved) made an answer final while the customer
  document promises that a decision can be changed, and reworked it. What
  I meant was the job description's list of core experience. Both led to
  real changes: answers are now a history and can be replaced (D64), and
  the plan moved background work to a queue (D66). The agent should have
  asked which requirements; one question would have been cheaper than a
  guess that happened to be useful.
- **A migration changed after I approved it.** The change is the one
  above: the trigger that refused a second answer is gone,
  `decision_answer` is new. The agent flagged it for a second look
  instead of letting the earlier approval cover it.
- **Tried on the real export before any test was written.** Six decisions
  raised, as predicted from the data findings (5 descriptions, 1 for the
  cent). After all six: no invoice waits, 71 payments wait (38 in dollars,
  33 without an invoice number), which is exactly what B8b is for.
- **Nine older tests failed, and each was read before it was changed.**
  Seven failed because the behaviour changed on purpose (a sixth stage, a
  thirteenth check, a mapping must name its decision, a booking key with a
  counter). Reading the new check for the eighth found a real fault: it
  accepted another tenant's decision as covering this tenant's invoices.
  Fixed, with a test that fails without the fix.
- **Coverage fell to 99.66 percent and the gate still exited 0.** The
  agent noticed from the numbers, not from the exit code, and removed the
  two branches (one unreachable fallback, one compiler artefact) without
  an ignore comment. The coverage gate's floor is 90 percent, so it would not have
  caught this; raising a floor is my decision, not the agent's.
- **Two of the agent's own new tests contained leftovers** (an unused
  helper, a statement whose error was swallowed). It removed them before
  running, unprompted, after rereading what it had just written.

### 21. Decisions, second half (B8b, 2026-11-29)

- **No migration was needed, and the agent checked before saying so.**
  The plan's design named a table per kind of answer. Reading the schema
  showed the decision row already holds every answer, the journal line
  already holds an original amount and rate, and `merged_into_id` already
  exists. Five kinds of decision were added without a schema change.
- **Predicted, then measured.** From the data findings: 47 decisions (5,
  1, 1, 33, 1, 4, 1, 1), a partner proposed for 15 of the 33, 38 dollar
  payments. The trial on the real export gave exactly these. After every
  decision that has a proposal or a default, nothing waits but the 18
  payments nobody can place without the finance lead.
- **A fault the agent found in its own design before any test ran.** The
  first version of "move the exchange-rate difference to another account"
  selected payments by "has a line on the old account". If that account
  were 6855, every bank charge would have been reversed too. It now
  selects the difference line itself, and a test books a charge on the
  same account and shows it untouched.
- **A scripted edit corrupted a test file.** A replacement written with
  placeholder bytes put control characters into one line of
  `bank.e2e-spec.ts`. The formatter refused the file, which is how it was
  noticed; the agent restored the line from the diff against Git and
  checked the file for further such bytes.
- **Hand-calculated expectations held.** The 26 database tests for the new
  kinds were written with every amount worked out on paper (1,487.50
  dollars at 1.25 and at 1.19) and passed on the first complete run. The
  one failure before that was the fixture, not the code.
- **That fixture failure is a finding, left for its own increment.** A
  bank statement written on a single line makes landing fail with a
  database error, because a row is identified by its line. The real export
  is not affected. It is noted in `plan.md` under B9 (failures a person can
  read), not fixed here.
- **Not verified:** the EUR amounts of dollar payments against what the
  bank actually credited. The export does not contain it (D67).

### 22. Background jobs on a queue (B9, 2026-11-29)

- **Three things the agent believed about the library were out of date,
  and each was settled by reading the installed code.** BullMQ no longer
  ships its Redis client; under ES modules it cannot load one itself
  (D73); and the check for stopped workers is shared between all workers
  of a queue, at the interval of whichever looked last. The third cost the
  most: a test in which a second worker takes a load over timed out, and
  the cause was the test's own first worker, which had the default
  interval of 30 seconds. The agent wrote a probe outside the application,
  watched it fail the same way, and read the worker's source before
  changing anything.
- **A design dropped before it ran.** The first way to keep two processes
  from migrating at once was a lock around the migrations. Listing the
  tests that create a database showed one with a pool of a single
  connection, on which that lock would have waited for itself for ever.
  The agent replaced the design (D71) instead of enlarging the test's pool.
- **A count copied from a log instead of counted.** One expectation said
  17 raw rows; the fixture has 10 (the 17 was lines including headers,
  from another test's output). The test failed, the agent counted the
  fixture by hand, and corrected the expectation with the count in a
  comment. The rule "work it out before running" was broken once here.
- **Tried for real, not only in tests.** In Compose, on the real export,
  the worker was killed with `docker compose kill` during the fifth stage.
  The outcome is in D70. Counts only were printed.
- **The takeover test was run three times in a row** before it was called
  stable, because it depends on timers.
- **Not covered:** Redis itself being unreachable while a load runs. The
  worker logs the error and BullMQ reconnects; no test stops Redis.

### 23. Documentation in code, and Swagger (R3, 2026-11-29)

- **I reversed my own rule.** In the morning I asked for fewer comments;
  in the afternoon I asked for better documentation. The agent did not
  pick one and ignore the other: it wrote one rule that keeps what the
  first was about (nothing that restates the code) and adds what the
  second is about (a reader must learn what a file, a function and a
  number are for), and told me that this was its reading (D74).
- **Four agents documented 89 files in parallel; a script, not trust,
  showed they changed nothing else.** Each was given one set of
  directories, the rule, and the order to change comments only. A script
  compares every file with its committed version after removing comments
  and whitespace: 94 files differ, code changed in 2, and those two are
  the Swagger setup written by hand.
- **Read, not only checked.** A script cannot tell whether a comment is
  true. The agent read samples from each set against the code, checked
  eight of the seventeen decision numbers the comments cite against the
  decision log, and recalculated the three numeric examples in
  `money.ts`. All held. That is a sample, not a proof: most of the new
  comments were read by one agent only.
- **The documenting agents corrected the main agent.** One comment said
  the tenant lock belongs to a database session; the code takes a
  transaction-level lock. One said a field holds "the partner" where it
  holds the partner's type. One said a line's amount is "always above
  zero", which nothing guarantees. All three were the main agent's own
  earlier comments.
- **Reading every file to describe it found things tests had not.** About
  forty observations came back; the ones that matter are in `plan.md`
  under F1. None was fixed here: this change is comments and Swagger, and
  a fix found while documenting belongs in its own increment with its own
  test.
- **The usage limit stopped three of the four agents half way.** One had
  written its files, two had only read. They were resumed, not restarted,
  and the state on disk was checked first.
- **The test for the rule was shown to fail.** With the response type
  removed from the one route, the test named the route; then the file was
  restored.

### 24. Findings from the documentation pass (F1, 2026-11-29)

- **A stronger check paid for itself within minutes.** Making the
  second-run check compare content instead of counts turned an existing,
  green test red: a finished run was being rewritten every time it was
  run again. Nobody had reported that; the check found it (D76).
- **Each fix was shown to matter.** For the parsing fixes the new tests
  were run against the old code first (five failed, as they should). For
  the queue fix the one line that records a given-up load was taken out
  and the new test timed out. The agent's first attempt at the "old code"
  run silently did nothing, because a list of file names was passed as
  one word; it noticed from "no stash entries", checked that no file had
  changed, and did it again properly.
- **A fix opened a gap, found by the coverage number.** Refusing a
  repeated `transactions` list made the old "walk and parser disagree"
  check unreachable, and left a new case uncovered: a key written with an
  escape, which the parser reads and the walk does not. The dead check
  was removed and the new case refused, with a test.
- **Not everything reported was a fault.** Of about forty observations,
  the ones in D78 were checked and left: two are tested behaviour that
  the reporting agent, reading one file, could not know was meant.
- **Predicted and measured.** The reworked check was expected to change
  nothing on the real export, and it did not: 367 waiting items, all
  accounted for, and the six decision kinds raise the same 47 questions.
- **Not done:** `runStage` loses the stage's own error if recording the
  failure fails as well. Not reproduced, so not changed.

### 25. Performance, and a list of settings (P1, 2026-11-29)

- **Measured before anything was changed.** A script loads the real
  export into a database of its own, times each stage and counts the
  statements by their shape (the SQL without any value). The answer was
  not what the plan assumed ("the stages are slow"): 18,867 statements,
  none of them slow.
- **The first EXPLAIN pointed the wrong way, and the agent did not stop
  there.** Run as the owner, the one statement that had taken 900 ms took
  3 ms. The application does not run as the owner. Run again as the
  application role with the tenant set, it took 754 ms, and the plan
  showed why (D80). An EXPLAIN that does not reproduce how the
  application runs a statement explains nothing.
- **One thing is not explained.** After the writes were batched, that
  statement was fast even without fresh statistics. The agent does not
  know why and did not make up a reason; the statistics refresh is kept
  because the slow plan was seen and measured, not because the last
  measurement needed it.
- **Behaviour first, then speed.** After the rewrite of four stages all
  322 database tests passed before any timing was taken. Three scripted
  edits failed loudly on the way (an anchor text that the documentation
  pass had since turned into a doc block; a type; a leftover argument)
  and were fixed one at a time.
- **The settings file was asked for in the same message.** It went into
  this pull request as a commit of its own, with a test that fails when
  the file and the code disagree.
- **Not measured:** an export ten or a hundred times this size. The
  statement count no longer grows with the rows, which a test shows; the
  memory a stage needs still does, since a whole file is decided before
  it is written.

### 26. Reports and the results file (B10, 2026-11-29)

- **Hand-calculated first.** The test export of the reports has three
  invoices and one payment; every expected number (seven account
  balances, the totals, three open items with their days overdue, twelve
  journal lines) was worked out before the tests ran. All 24 passed on the
  first run. The agent then checked the real results the same way where
  it could: the five age groups add up to the balance of account 1200 to
  the cent.
- **A choice about customer data, made by the agent and stated.** The
  results file could have listed the largest debtors or traced one real
  invoice as an example. It lists neither: the repository is public
  (D82). I can overrule this for the walkthrough, where the data is on my
  machine anyway.
- **An order that only looked stable.** The lines of an account were
  first ordered by the time of booking. Since the stages write a whole
  stage at once, every booking of a stage has the same time, and the
  order would have depended on random ids. Caught while writing the test
  expectation, before it could fail one run in several; the order is now
  by date and then by invoice or transaction number.
- **A sentence the agent had to take back.** The first draft of the
  results file said the path of a number "is shown by the interface",
  which does not exist yet. Reworded to what is true today.
- **Not built here:** the interface and the API for these reports (A1,
  U2); they call the same functions.

### 27. The API (A1, 2026-11-29)

- **The tests found a 500 the agent had written.** A date of the wrong
  shape was checked by a pattern and then, regardless, handed to a
  conversion that throws. Three of the 66 first tests failed on it. The
  first fix made the API answer 400 with two messages for one field; the
  test wanted one, and the agent fixed the schema, not the expectation.
- **A test the agent wrote badly, and replaced.** One test for "which
  partners can be named" updated a row, swallowed the error and then
  asserted that nothing existed. It passed and proved nothing. The agent
  saw it on rereading the file before the first run was even analysed,
  and wrote a real one.
- **An existing test turned out to be flaky.** A verify test listed all
  scratch databases before and after. Since the reports increment other
  test files create such databases at the same moment. It failed once in
  a full run. It now names its own database and looks for that one;
  `verifyExport` takes the name as an optional argument for that.
- **Coverage fell on compiler-generated branches, as before.** A field
  typed by a class makes the compiler emit a check that only ever goes
  one way. The agent typed such fields by the report's interface and kept
  the class in the Swagger decorator. No ignore comment; the three lines
  that were really untested got tests.
- **The test database and the running application share one Redis.** The
  agent noticed before writing the first API test that a load queued by a
  test would be picked up by the worker of the Compose stack, against the
  wrong database. Every API test therefore uses its own key prefix.
- **Checked in the running stack, not only in tests:** the trial balance
  of the loaded first export through HTTP as the tax advisor, a refusal
  for the same role on decisions, and the list of loads.
- **Promise kept:** before pushing, the commit is checked out clean and
  typechecked, after the hidden folder of the previous increment.

### 28. The overview, and a change of component library (U1, 2026-11-29)

- **The browser found what the tests could not.** With the stack running
  on the real export, the agent started the second export's load from the
  screen. The load ran and the stages filled in, but the figures in the
  panel below did not move. The cause was an invalidation that ran when
  the load was queued, not when it finished. No test had been written for
  it because nobody had thought of it. Fixed, and now a test.
- **Then three layout faults, each seen in a screenshot:** status badges
  cut to "D…", an export's name wrapped over three lines, and on a phone
  the counts of a stage out of sight inside a scrolling table. The stages
  became a list that wraps. Checked at phone, tablet and desktop width;
  the page never scrolls sideways.
- **I changed the brief half way.** The first version was plain HTML and
  CSS with 38 passing tests. I then asked for Mantine. The agent kept the
  tests as the definition of the behaviour, rewrote the components, and
  the same 38 tests passed with small changes to how they find the role
  switch.
- **A sloppy test line, removed.** One expectation was built with a
  `.replace` on a misspelt string to make it pass. The agent rewrote it as
  the plain expected text when it adapted the tests.
- **Not done:** the hard-coded company name of the first status screen is
  gone, but nothing shows whose books these are; there is no route for it
  yet.
- **A second instruction while the work ran: organise React Query
  properly.** The agent added a key factory, option files per resource and
  answers checked with zod (D90), and scheduled pagination for the screen
  that has a list to page. It did not add a pagination component nothing
  uses.
- **Where it chose strictness.** A malformed answer could be skipped so
  that the screen carries on; for books the agent chose to stop and say
  so, and wrote down why.
- **A guard stopped one command, and the agent did not work around it.**
  Its shell was in another repository of mine, whose hook refused the
  command. Nothing had been written anywhere; the agent confirmed both
  repositories were clean, went back, and did the step again in smaller
  pieces.

### 29. Books, open items and the path of a number (U2, 2026-11-29)

- **Server first, because the screens needed two things from it.** A
  reload of `/books` would have been a 404, and the open items came as
  one list of several hundred. Both were changed and tested on the server
  before a screen was written.
- **Looked at with the real data before any screen test was written.**
  Account 1200 showed "11 to 20 of 2,217" on its second page; the open
  items showed the same totals as the results file (5,237,740.67 and
  682,464.57); an invoice was followed to `invoices.csv` and its line.
  The agent printed counts and shapes from the page, not rows.
- **The tests then pinned what was seen**, 45 of them, against a fake API
  with hand-calculated amounts: the trial balance, the path from an
  account to its lines to an invoice, both sides of the open items, the
  day ages are counted to, a replaced version with its reversed booking,
  and paging in the address.
- **Two branches nobody had exercised**, shown by coverage: the pager's
  layout on a phone, and an age group missing from an answer. Both got a
  test, not an exclusion.
- **One phone fault seen in a screenshot:** the table by age was wider
  than the screen and hid its last column. It scrolls inside its panel
  now at a narrower minimum; the page itself never scrolls sideways.
- **Not built:** a search for an invoice by partner or amount. The box on
  the books page takes an exact invoice number only.

### 30. The questions screen (U3, 2026-11-29)

- **Tried on the real data first, then pinned by tests.** In the running
  stack the queue showed 47 questions on two pages. For one supplier
  description the preview said 29 invoices and 24 payments would be
  booked and showed four accounts before and after; Cancel left all 47
  open, which the agent checked through the API, not by looking.
- **One answer was really given, on my local database, and the agent told
  me.** To see what no test sees (the dialog closing, the notification,
  the question turning into "answered" with its history, the queue going
  to 46) it answered the one question that books nothing: the overpayments
  are kept as credit. It chose that one on purpose and said so before I
  could find it changed.
- **Ten new tests failed, and none of them for the screen.** A
  notification from one test was still on the page in the next, and some
  assertions read the recorded requests before the request had gone out.
  The agent fixed the tests' set-up and timing; it did not touch the
  screen to make them pass.
- **Four branches were unreachable or untested**, shown by coverage. Two
  were code that could not run (an error that is always of one type; an
  answer that is never empty where it was checked): the code was
  simplified. Two were real cases (a partner taken out again; evidence
  without a list): they got tests.
- **A change to the API's answer, made knowingly.** The list of questions
  became an object with a total instead of a bare list, so that it can be
  paged. The API tests were updated with it; nothing else read that list.

### 31. One command (O1, 2026-11-29)

- **The refusal was written as a function with tests, not into the start
  script.** `main.ts` is the one file outside coverage, so the agent put
  the check in `exportProblem` (six tests: complete, missing folder, empty
  folder, some files missing, only a README, a later export without the
  first) and left two lines in `main.ts` to call it.
- **Tried on a second stack, not on mine.** My Compose database holds both
  exports and an answer from the last increment. The agent started the
  same Compose file under another project name and other ports, with its
  own volumes, and removed it afterwards. It did not delete my data to
  get a clean start, and said so.
- **What it saw there:** with an empty folder, `docker compose up` ended
  with code 1, the sentence in the application's log, and the worker never
  started. With the export, ten seconds after `up` the first export was
  loaded (1,690 invoices of the first export, 1,530 booked; 1,362 bank
  transactions, 1,155 booked), the interface answered, and the later
  export waited as "not started". After a restart of the application the
  log said that nothing was queued.
- **A branch that could not run was removed instead of covered.** The
  first draft asked whether the folder's batches include the first export.
  They always do when the folder can be read; the check became "can the
  folder be read".
- **The worker's start order changed with it.** It now waits for the
  application to be healthy. The gate inside the worker that waits for
  the schema stays: Compose's order is a convenience, the gate is the
  guarantee.
- **The README's status line was stale** (it still said the pipeline was
  not built). The agent found it while rewriting "Run it" and corrected
  it.

### 32. Mutation testing (Q1, 2026-11-29)

- **The first run was already over the gate, and the agent did not stop
  there.** 92.05 percent against a gate of 90. The plan says survivors
  are killed or named, so it listed all 161 by file and kind before
  doing anything.
- **Three agents in parallel, one per group of files, with narrow
  rights.** Each could edit only the test files of its group. Source,
  settings, thresholds and existing tests were off limits, as were
  comments that tell Stryker to look away. Each had to report what it
  believed could not be killed instead of changing the code.
- **I did not take their numbers.** The agent ran Stryker again over
  everything itself (97.73 percent, 46 survivors, the sum of the three
  reports) and looked at every line the three had removed: seven, all of
  them a test rewritten with more rows or a stricter comparison.
- **One report was not a gap in the tests.** Two rates for the same
  currency and day would be ordered by chance. The agent checked where
  the rates come from: the table has a unique rule on currency and day
  and nothing else feeds the lookup. It is named in D97 with that reason,
  not hidden among the others.
- **Two survivors can only be killed by using Stryker's placeholder as
  test data.** The agent that found them said so and left them; they are
  named as what they are.
- **What it did not do:** remove the checks that turned out to have no
  effect. That would have raised the score by changing finished rules.
  They are listed, and whether to take them out is my decision.
- **Something seen in passing:** while Stryker runs, a full test run
  started at the same moment can pick up Stryker's working copy and
  report failures that are not there. One of the agents saw it once. Run
  one after the other.

### 33. The documents, and what the final read found (Z1, 2026-11-29)

- **The transcript was the part that could have gone wrong.** The session
  file is 22 megabytes and most of it is tool output: files read, commands
  run, and in the first hours the export itself. The agent proposed not to
  scrub that but to leave it out, and to keep what was said (D99). I get
  to decide that at review; it built it that way so that I could look.
- **The scrub was checked by a second script, not by reading.** It reads
  the export, collects 770 distinct names, addresses, account numbers and
  VAT ids, and searches every document for each. It prints kinds and
  counts, never a value.
- **That check found something in a file the agent had written days
  before:** an invalid VAT id from the export, quoted as an example in a
  decision. The agent replaced it with a description and told me.
- **The design document claimed something that was never built.** It said
  the tax advisor sees account numbers masked to four characters. No view
  of the tax advisor shows an account number, so there is nothing to
  mask. The agent found it by looking for the masking code, which exists
  only in the logger, and wrote the section as built.
- **A second reader went through the decision log.** A separate agent,
  with no part in writing it and no right to change it, compared all 97
  decisions with the code and the generated results and reported what no
  longer holds. It found 45 places: decisions replaced later without
  saying so, numbers from profiling where the finished system gives
  others, "later" for things since built. They are corrected by a line
  added to each decision, not by rewriting it (D100).
- **One of its findings was in the code.** A decision said that a message
  about a bad file never repeats the file's text. The reader ran the
  parser on a made-up string and showed that the message for a broken
  bank file quotes about ten characters of it. That message is shown to
  the finance lead and stored with the run. It is now a fixed sentence,
  with a test.
- **Two promises in the log were never built.** They are now under "Left
  out" instead of standing as if done.
- **The customer document was not edited.** It says of itself that it is
  left as written; the five places where the build differs are listed in
  the README under "Left out".

### 34. The rehearsal (Z2, 2026-11-29)

- **A fresh clone, not the working folder.** The agent cloned `main` from
  GitHub into a new folder and ran everything there, under its own
  Compose project and ports, because my stack was running on the default
  ones and holds answers I had given. It removed the clone and its copy
  of the export afterwards.
- **It found a defect none of the 29 pull requests had shown.** One test
  failed in the clone and passed everywhere else. The agent did not run
  it again until it passed: it read the assertion, saw that the test
  asked one database server about a database created on another, and
  that this only shows when the tests are pointed away from the default
  server. It corrected the test and ran the whole database suite against
  both servers.
- **Two alarms during the walkthrough were the agent's own.** A check of
  the roles answered 200 where 403 was expected, and a script could not
  find a line of a file. Both were mistakes in its checking commands (a
  shell that does not split words; line endings). It said so, corrected
  the commands, and the system's answers were the expected ones. I note
  it because a wrong check that reports a problem is caught, and a wrong
  check that reports success is not.
- **The path of a number was checked against the files, not against the
  screen.** The screen says an invoice was read from line 1263 of the
  invoice file. The agent opened that line and compared number and
  amount, and did the same for the bank transaction.
- **Not covered by the rehearsal:** the frontend tests did not run in the
  clone, because the test run stops at the first failing suite. They run
  in the clean checkout of every commit, this one included.

### 35. The browser smoke test (Q2, 2026-11-29)

- **Cut, then asked for.** The plan had cut it (D98). After the rehearsal
  was merged I asked for it; the agent built it rather than pointing at
  the cut.
- **It looked before it asserted.** It first wrote only the part that
  starts the system, and a throwaway test that printed what each page
  shows to a screen reader. The real test was written from that output,
  which is why it finds things by role and name and passed on its first
  run.
- **A first run that passes proves little, and the agent treated it so.**
  It changed one expected total by one unit, saw the walk fail at exactly
  that step, and put it back. It also counted the databases and Redis
  keys left behind: none.
- **The small books could not show the main thing.** No question in the
  existing invented export books anything when answered. The agent
  noticed this from the preview ("Nothing is booked") instead of
  asserting that text, and added one invoice that waits for an account.
- **A suppression was avoided, not added.** Playwright's way to share a
  started system between tests needs a construct the linter rejects. The
  first draft carried a comment that switches the rule off for that
  line; the agent replaced the construct with start and stop hooks, so
  no rule is switched off anywhere.
- **Not covered:** the Docker image and the Compose file. The walk runs
  the same build as two processes; the image was started in the
  rehearsal.

### 36. The last check against the brief (2026-11-29)

- **I asked the agent whether the assignment is complete.** It read the
  brief again instead of its own plan, ran every gate on `main`, and ran
  the one command from a fresh clone, without and with the export.
- **It found the one hand-in that missed the brief's measure:** the
  customer document was to be one to two pages and had 1,177 words. It
  had said "one to two pages" in the plan since the first day; nobody
  had counted.
- **Shortening it ran into an earlier decision** that the document is not
  edited after the build starts. The agent named the conflict, cut only
  repetition, kept every promise the build does not keep as written, and
  recorded it (D102).
- **Pages were counted, not estimated.** The first shortened version
  still printed on three pages; the agent rendered it and cut again.

