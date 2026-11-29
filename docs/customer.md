# Customer document

Written on 2026-11-29, before the build, as a press release and FAQ. It
describes what the finished first version does for its user. Where the
build ends up differing, this document is not edited to match: the
difference is recorded in [decisions.md](decisions.md) and under "Left out"
in [plan.md](../plan.md).

## Press release

**Nordlicht Werkzeuge moves its books in an afternoon, and can explain
every number in them**

*Berlin.* When a company changes its accounting system, years of invoices,
payments, customers and suppliers have to arrive in the new books on the
right accounts and agree with the bank. Until now that has been slow manual
work that the company only sees when it is finished.

With the ingestion engine, the finance lead of Nordlicht Werkzeuge GmbH, a
tool wholesaler with about 100 customers and 60 suppliers, puts the export
of the old system in a folder and starts one command. They watch the load
move through its stages. When it finishes they see their books: every
outgoing and incoming invoice and every payment posted against their own
chart of accounts, who still owes them money and whom they still owe.

They also see how good the result is. Every row of the export ends in one
of four states: loaded, a duplicate of another row, replaced by a later
version, or rejected with a reason in plain language. The four counts add
up to the number of rows in the file, for every file.

The engine does not guess. Where the data does not settle a question, it
asks: two versions of one invoice with different amounts, a payment that is
lower than the invoice, a transfer with no invoice number, one customer
listed twice. Each question comes with the evidence, a proposal, and the
bookings that the answer would create, shown before anything is booked.

A month later the second export arrives. The finance lead loads it the same
way. Rows that did not change are recognised and left alone; corrected
invoices are booked as a reversal and a new entry, so the old figure stays
visible; decisions made the first time still hold.

When the tax advisor asks where a figure comes from, the finance lead
clicks it: the total opens into its bookings, each booking shows the rule
that produced it and the row it came from, down to the file and line. No
figure rests on a model's judgement.

## Who uses it

**The finance lead** of the customer. They know their business and their
books; they are not a developer. During onboarding they have one goal: get
the books into the new system and be able to stand behind every number.
They do three things: start a load, read the result, and make the decisions
that are theirs.

**The tax advisor** reads. They see the books, the open items and the path
from any number to its source, but cannot decide or change anything, and
see bank account numbers masked.

## What the finance lead sees and does

1. **Start.** One command. A status view shows each stage (files received,
   rows read, partners, invoices, bookings, bank matching) as waiting,
   running, done or failed.
2. **Overview.** Per file: rows loaded, duplicates, replaced, rejected.
   Per kind of problem: how many and which rows.
3. **Books.** Balances per account; the list of open items per customer and
   per supplier; any total opens into the bookings behind it.
4. **Decisions.** A queue of the questions only they can answer. Each one
   shows what the system found, what it proposes, and the effect on the
   books. Deciding books the effect at once and the totals change in front
   of them.
5. **The second export.** The same steps, plus a summary of what changed
   since the first: new invoices, corrected invoices, nothing else.

## Questions the finance lead will ask

**Where did this number come from?**
Click it. A balance is a sum of bookings; each booking names its rule (for
example "outgoing invoice, 19 percent VAT") and its source row with file
name and line number.

**What happened to the rows that did not load?**
They are listed with the reason, never dropped. A rejected row can be fixed
at the source and arrives with the next export.

**The same invoice is in the export twice. Which one counts?**
If the two rows say the same thing, one is marked as a duplicate. If they
differ, both are kept as versions and the system shows which one the bank
payment supports. If that does not settle it, it is your decision.

**A customer paid two invoices with one transfer, or paid less than the
invoice. What does the system do?**
One transfer that names two invoices and matches their sum is booked
against both. A payment that is lower than the invoice is not assumed to be
a discount: the payment is booked, the rest stays open, and you decide
whether it remains owed.

**What if I decide wrongly?**
Decide again. The first decision's bookings are reversed and the new ones
are added; both remain visible with their date.

**We received the export again. Will everything be doubled?**
No. A file that was already loaded is recognised, and so is every row in
it. Loading the same export twice changes nothing.

**What if the load fails halfway?**
The status view says that it failed, at which stage, and why. Nothing is
half-booked: each step is complete or not there. Starting again continues
from the failed stage.

**Does an AI decide what gets booked?**
No. Bookings and matches come from written rules that you and your tax
advisor can read. This version uses no AI model at all while it runs.

**Where does our data go?**
Nowhere. The system runs on one machine, contacts no outside service, and
is reachable only from that machine.

## Questions the tax advisor will ask

**Can I see what was booked before a correction?**
Yes. Nothing is overwritten. A correction is a reversal plus a new booking,
each linked to what caused it.

**Which exchange rate was used for a US dollar invoice?**
The reference rate of the invoice date from the customer's own rate file;
if there is none for that day, the previous business day's. The rate used
is shown on the booking.

**Does the bank account agree with the books?**
The overview shows the sum of all bank transactions next to the sum that is
booked and the sum that still waits for a decision. The three agree to the
cent, and a check that anyone can run proves it.

## What it does not do in this version

It serves one customer and this export format. It has no sign-in: it relies
on running on a machine only its users can reach. It does not produce the
files a tax advisor's own software imports. It adds no account to the
customer's chart: where the chart has none for something the data needs,
such as exchange-rate differences, that is put to the finance lead as a
decision.
