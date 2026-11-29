# Agent log

How AI agents were used to build this, written as the work happens.

## Setup

- **Agent:** Claude Code, one main session, on my machine.
- **Context it is given:** [CLAUDE.md](../CLAUDE.md) (the rules: one
  increment at a time, gates before review, no export data anywhere, every
  decision logged, guards never loosened) and [plan.md](../plan.md) (the
  increments in order, the baseline from profiling, the cut line). Both
  were adapted from the files I use in a university course on building
  coding agents and in my day job.
- **How the work is split:** one increment of the plan is one pull request.
  The agent implements and runs the gates; I review the diff and the gate
  output and merge. The agent never merges.
- **How I check it:** the gates (typecheck, lint, tests, coverage
  thresholds, later the reconciliation check on the real export), the seven
  review lenses in CLAUDE.md section 6, and reading the diff.
- **Transcripts:** exported into `docs/agent-log/` at the end, after a
  scrub for export rows.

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
