# Customer document

Written on 2026-11-29, before the build, as a press release and FAQ, and
shortened to two pages at the end without changing what it promises
(D102). Where the build differs, this document is not edited to match:
the differences are listed in the [README](../README.md) under "Left out".

## Press release

**Nordlicht Werkzeuge moves its books in an afternoon, and can explain
every number in them**

*Berlin.* With the ingestion engine, the finance lead of Nordlicht Werkzeuge GmbH, a
tool wholesaler with about 100 customers and 60 suppliers, puts the export
of the old system in a folder and starts one command. They watch the load
move through its stages. When it finishes they see their books: every
invoice and every payment posted against their own chart of accounts, who
still owes them money and whom they still owe.

They also see how good the result is. Every row of the export ends in one
of four states: loaded, a duplicate of another row, replaced by a later
version, or rejected with a reason in plain language. The four counts add
up to the number of rows in the file, for every file.

The engine does not guess. Where the data does not settle a question, it
asks: two versions of one invoice with different amounts, a payment lower
than the invoice, a transfer with no invoice number, one customer listed
twice. Each question comes with the evidence, a proposal, and the bookings
the answer would create, shown before anything is booked.

A month later the second export arrives and is loaded the same way.
Loading a file twice changes nothing. Rows that did not change are left
alone; a corrected invoice is booked as a reversal and a new entry, so the
old figure stays visible and nothing is overwritten; decisions made the
first time still hold, and a summary shows what changed.

## Who uses it

**The finance lead.** They know their business and their books; they are
not a developer. They do three things: start a load, read the result, and
make the decisions that are theirs.

**The tax advisor** reads. They see the books, the open items and the path
from any number to its source, but cannot decide or change anything, and
see bank account numbers masked.

## What the finance lead sees and does

1. **Start.** One command. A status view shows each stage as waiting,
   running, done or failed.
2. **Overview.** Per file: rows loaded, duplicates, replaced, rejected.
   Per kind of problem: how many and which rows.
3. **Books.** Balances per account and the open items per customer and
   supplier; any total opens into the bookings behind it.
4. **Decisions.** A queue of the questions only they can answer, each with
   what the system found, what it proposes, and the effect on the books.
   Deciding books the effect at once.

## Questions the finance lead will ask

**Where did this number come from?**
Click it. A balance is a sum of bookings; each booking names its rule and
its source row with file name and line number.

**What happened to the rows that did not load?**
They are listed with the reason, never dropped.

**The same invoice is in the export twice. Which one counts?**
If the two rows say the same thing, one is a duplicate. If they differ,
both are kept as versions and the system shows which one the bank payment
supports. If that does not settle it, it is your decision.

**A customer paid less than the invoice. What does the system do?**
It is not assumed to be a discount: the payment is booked, the rest stays
open, and you decide whether it remains owed. One transfer that names two
invoices and matches their sum is booked against both.

**What if I decide wrongly?**
Decide again. The first decision's bookings are reversed and the new ones
added; both remain visible.

**What if the load fails halfway?**
The status view says at which stage and why. Nothing is half-booked, and
starting again continues from the failed stage.

**Does an AI decide what gets booked, and where does our data go?**
No model runs in this version: bookings and matches come from written
rules that you and your tax advisor can read. The data goes nowhere: the
system runs on one machine and contacts no outside service.

## Questions the tax advisor will ask

**Which exchange rate was used for a US dollar invoice?**
The rate of the invoice date from the customer's own rate file, or the
previous business day's. It is shown on the booking.

**Does the bank account agree with the books?**
The sum of all bank transactions, the sum booked and the sum that waits
agree to the cent, and a check that anyone can run proves it.

## What it does not do in this version

It serves one customer and this export format. It has no sign-in. It does
not produce the files a tax advisor's software imports. It adds no account
to the customer's chart: where one is missing, the finance lead is asked.
