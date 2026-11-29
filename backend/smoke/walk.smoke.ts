/**
 * The smoke test: one walk through the built system in a real browser, the
 * way the finance lead would take it. It proves what no other test does:
 * that the built interface, the API, the worker, PostgreSQL and Redis fit
 * together. The rules themselves are tested elsewhere; here every figure
 * is one that can be worked out by hand from `books.ts`.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { WAITING_INVOICE } from './books.js';
import { startSystem, type System } from './system.js';

let system: System;

test.beforeAll(async () => {
  system = await startSystem();
});

test.afterAll(async () => {
  // Not there when the system did not start.
  await (system as System | undefined)?.stop();
});

/** The row of the trial balance for one account. */
function account(page: Page, number: string): Locator {
  return page
    .getByRole('table', { name: 'Trial balance' })
    .getByRole('row')
    .filter({ has: page.getByRole('link', { name: number, exact: true }) });
}

/** The last row of the trial balance. */
function total(page: Page, row: string): Locator {
  return page
    .getByRole('table', { name: 'Trial balance' })
    .getByRole('row', { name: row });
}

/** Goes to a view by its button, as a person does: the page is not reloaded. */
async function view(page: Page, name: string): Promise<void> {
  await page
    .getByRole('navigation', { name: 'Views' })
    .getByRole('link', { name, exact: true })
    .click();
}

/** One line of the export's invoice file, counted from 1 as the interface does. */
function invoiceLine(system: System, line: number): string {
  const file = readFileSync(join(system.exportDir, 'invoices.csv'), 'utf8');
  return file.split('\r\n')[line - 1];
}

test('the export is loaded, a figure is followed to its line, and an answer books what waited', async ({
  page,
}) => {
  // Anything the browser or the server complains about fails the walk.
  const complaints: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') {
      complaints.push(`console: ${message.text()}`);
    }
  });
  page.on('pageerror', (error) => complaints.push(`page: ${error.message}`));
  page.on('response', (response) => {
    if (response.status() >= 400) {
      complaints.push(`${response.status()} ${response.url()}`);
    }
  });

  const main = page.getByRole('main');

  await test.step('the export loads by itself, and one invoice waits', async () => {
    await page.goto(system.url);
    const load = page.getByRole('article', { name: 'First export' });
    await expect(load.getByText('3 new questions, 3 open in all')).toBeVisible({
      timeout: 30_000,
    });
    await expect(
      load.getByText('3 booked, 1 waiting, 0 reversed'),
    ).toBeVisible();
    await expect(main.getByText('3 of 4')).toBeVisible();
    await expect(main.getByText('12 of 12')).toBeVisible();
    await expect(
      page
        .getByRole('table', { name: 'Invoices that wait' })
        .getByRole('row', { name: 'No expense account for the description 1' }),
    ).toBeVisible();
  });

  await test.step('the books balance', async () => {
    await view(page, 'Books');
    await expect(account(page, '1200')).toContainText('1,180.00');
    await expect(account(page, '3300')).toContainText('-119.00');
    await expect(account(page, '6310')).toContainText('100.00');
    await expect(total(page, 'Total 3,699.00 3,699.00 0.00')).toBeVisible();
  });

  await test.step('a figure leads to the line of the file it was read from', async () => {
    await account(page, '1200').getByRole('link').click();
    await expect(
      page.getByRole('heading', { name: 'Account 1200 Forderungen' }),
    ).toBeVisible();
    const line = main
      .getByRole('row')
      .filter({ hasText: 'RE-2026-00002' })
      .filter({ hasText: 'invoices.csv:3' });
    await expect(line).toContainText('1,190.00');
    // The file itself says the same on that line.
    expect(invoiceLine(system, 3)).toMatch(/^RE-2026-00002;.*;1\.190,00;/);

    await line.getByRole('link', { name: 'RE-2026-00002' }).click();
    await expect(
      page.getByRole('heading', { name: 'Invoice RE-2026-00002' }),
    ).toBeVisible();
    await expect(main.getByText('invoices.csv:3')).toBeVisible();
    await expect(
      page.getByRole('table', { name: 'Booked on 2026-03-17 by rule OUT-19' }),
    ).toBeVisible();
  });

  await test.step('the open items are the balances of the books', async () => {
    await view(page, 'Open items');
    await expect(
      main.getByRole('row', { name: 'Total 1,180.00 119.00' }),
    ).toBeVisible();
    await expect(
      page.getByRole('table', { name: '2 open items of 2 partners' }),
    ).toBeVisible();
  });

  await test.step('an answer is previewed, given, and books the invoice that waited', async () => {
    await view(page, 'Questions');
    await expect(main.getByText('3 questions are open.')).toBeVisible();
    await main
      .getByRole('link', { name: 'Expense account for a supplier description' })
      .click();
    await expect(
      main.getByRole('row', { name: 'Invoices waiting 1' }),
    ).toBeVisible();

    await page.getByRole('textbox', { name: 'Account' }).click();
    await page.getByRole('option', { name: /6310/ }).click();
    await page.getByRole('button', { name: 'See what it would do' }).click();

    const preview = page.getByRole('dialog', { name: 'What this answer does' });
    await expect(preview.getByRole('listitem')).toHaveText([
      /invoice is booked/,
    ]);
    await expect(
      preview.getByText('Nothing has been changed yet.'),
    ).toBeVisible();
    await preview.getByRole('button', { name: 'Give this answer' }).click();

    const said = page.getByRole('alert');
    await expect(said).toContainText('Answer recorded');
    await expect(said).toContainText('invoice is booked');
    await expect(preview).toBeHidden();
    await expect(main.getByText(/^Answered: /)).toBeVisible();
    await expect(
      page.getByRole('table', {
        name: 'Answers so far; the last one is in force',
      }),
    ).toContainText('finance_lead');
  });

  await test.step('the books, the open items and the overview show the answer', async () => {
    await view(page, 'Books');
    await expect(account(page, '6310')).toContainText('300.00');
    await expect(account(page, '1406')).toContainText('57.00');
    await expect(account(page, '3300')).toContainText('-357.00');
    await expect(total(page, 'Total 3,937.00 3,937.00 0.00')).toBeVisible();

    // The new booking is traced as well: line 5 is the invoice that waited.
    await account(page, '6310').getByRole('link').click();
    await expect(
      main
        .getByRole('row')
        .filter({ hasText: WAITING_INVOICE })
        .filter({ hasText: 'invoices.csv:5' }),
    ).toContainText('200.00');
    expect(invoiceLine(system, 5)).toContain(`${WAITING_INVOICE};`);

    await view(page, 'Open items');
    await expect(
      main.getByRole('row', { name: 'Total 1,180.00 357.00' }),
    ).toBeVisible();

    await view(page, 'Overview');
    await expect(main.getByText('4 of 4')).toBeVisible();
    await expect(main.getByText('15 of 15')).toBeVisible();
    await expect(
      main.getByRole('row', {
        name: 'Expense account for a supplier description 0 1',
      }),
    ).toBeVisible();
  });

  await test.step('the tax advisor reads the books and is not asked the questions', async () => {
    await page
      .getByRole('radiogroup', { name: 'Looking as' })
      .getByText('Tax advisor')
      .click();
    await view(page, 'Questions');
    await expect(
      main.getByText(
        "Answering the questions of the migration is the finance lead's part.",
      ),
    ).toBeVisible();
    await expect(main.getByRole('table')).toHaveCount(0);

    await view(page, 'Books');
    await expect(total(page, 'Total 3,937.00 3,937.00 0.00')).toBeVisible();
  });

  expect(complaints).toEqual([]);
  expect(system.output()).not.toMatch(/\b(ERROR|FATAL)\b/);
});
