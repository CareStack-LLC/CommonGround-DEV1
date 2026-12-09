/**
 * Co-parent messaging through the real UI (local stack only).
 *
 * Needs a backend with ARIA3_ENABLED=true ARIA3_TEST_STUB=true, the local
 * family from backend/scripts/dev/seed_local_family.py (with an agreement, the
 * messages page opens a conversation per agreement), and its two refresh tokens:
 *
 *   E2E_BASE_URL=http://localhost:3401 E2E_API_URL=http://localhost:8401 \
 *   E2E_ALEX_REFRESH=... E2E_SAM_REFRESH=... \
 *   npx playwright test e2e/messaging
 */
import { expect, test, type Browser, type Page } from '@playwright/test';

const API = (process.env.E2E_API_URL || 'http://localhost:8000').replace(/\/$/, '') + '/api/v1';
const TOKENS = { alex: process.env.E2E_ALEX_REFRESH || '', sam: process.env.E2E_SAM_REFRESH || '' };
const stamp = (label: string) => `${label} ${Date.now().toString(36)}`;

async function openMessagesAs(browser: Browser, who: 'alex' | 'sam'): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await page.goto('/');
  const user = await page.evaluate(async ({ apiUrl, token }) => {
    const res = await fetch(`${apiUrl}/auth/refresh`, {
      method: 'POST', credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh_token: token }),
    });
    const d = await res.json();
    localStorage.setItem('user', JSON.stringify(d.user));
    return d.user;
  }, { apiUrl: API, token: TOKENS[who] });
  expect(user, `${who} signed in`).toBeTruthy();
  await page.goto('/messages');
  await ready(page);
  return page;
}

/** The welcome dialog shows on every load of /messages; close it. */
async function ready(page: Page) {
  const start = page.getByRole('button', { name: 'Start messaging' });
  await start.waitFor({ timeout: 30_000 });
  await start.click();
  await expect(start).toHaveCount(0);
}

async function reload(page: Page) {
  await page.reload();
  await ready(page);
}

async function compose(page: Page, text: string) {
  const box = page.getByPlaceholder('Type your message...');
  if (!(await box.isVisible().catch(() => false))) {
    await page.getByRole('button', { name: /Write (a|the first) message/ }).first().click();
  }
  await box.fill(text);
  await page.getByRole('button', { name: 'Send message' }).click();
}

test.describe('co-parent messaging', () => {
  test.skip(!TOKENS.alex || !TOKENS.sam, 'E2E_ALEX_REFRESH / E2E_SAM_REFRESH not set');

  test('send both ways, ARIA hold, edit, send anyway', async ({ browser }) => {
    const alex = await openMessagesAs(browser, 'alex');
    const sam = await openMessagesAs(browser, 'sam');

    // 1. ordinary messages, both directions
    const hello = stamp('Can you take Maya to swim & piano on Friday?');
    await compose(alex, hello);
    await expect(alex.getByText(hello)).toBeVisible();
    await reload(sam);
    await expect(sam.getByText(hello)).toBeVisible();

    const reply = stamp('Yes, I can do Friday.');
    await compose(sam, reply);
    await expect(sam.getByText(reply)).toBeVisible();
    await reload(alex);
    await expect(alex.getByText(reply)).toBeVisible();

    // 2. threat-level message: held, no "Send my original", edit and send
    const threat = stamp('I will kill you if you take the kids again');
    await compose(alex, threat);
    const dialog = alex.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('button', { name: /Send my original/ })).toHaveCount(0);
    await dialog.getByRole('button', { name: /Edit message first|Edit your message/ }).click();
    const calm = stamp("Please don't change the schedule without talking to me first.");
    const editBox = dialog.getByRole('textbox');
    await editBox.fill(calm);
    await dialog.getByRole('button', { name: 'Send edited message' }).click();
    await expect(alex.getByText(calm)).toBeVisible();
    await reload(sam);
    await expect(sam.getByText(calm)).toBeVisible();
    await expect(sam.getByText(threat)).toHaveCount(0);
    await expect(sam.getByText('View original')).toHaveCount(0);

    // 3. ordinary flag (AI offline, patterns decide): "Send my original" is offered
    const insult = stamp('You are a stupid idiot [aria-test:offline]');
    await compose(alex, insult);
    await expect(alex.getByRole('dialog')).toBeVisible();
    await alex.getByRole('dialog').getByRole('button', { name: /Send my original/ }).click();
    await expect(alex.getByText(insult)).toBeVisible();
    await reload(sam);
    await expect(sam.getByText(insult)).toBeVisible();
  });
});
