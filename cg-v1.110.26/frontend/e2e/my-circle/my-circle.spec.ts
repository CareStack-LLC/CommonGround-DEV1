/**
 * My Circle through the real UI, both sides (local stack only):
 *
 *   parent A invites a contact for Maya only → parent B approves on the same
 *   page → the contact opens the invite link, sets a password, confirms 18+ →
 *   their dashboard shows Maya (not Leo) → they message Maya → Maya replies
 *   (API, as the child) → the contact sees the reply → parent A sees the
 *   conversation from the Messages tab → parent A removes the contact and the
 *   contact's next message is refused.
 *
 * Needs the KidSpace seed (backend/scripts/dev/seed_local_kidspace.py writes
 * e2e/kidspace/.seed.json) and a backend with ARIA3_ENABLED=true
 * ARIA3_TEST_STUB=true EMAIL_ENABLED=false:
 *
 *   E2E_BASE_URL=http://localhost:3504 E2E_API_URL=http://localhost:8504 \
 *     pnpm exec playwright test e2e/my-circle --workers=1
 */
import { expect, test, type Browser, type Page } from '@playwright/test';
import { API, childLogin, seed, signInParent, stamp } from '../kidspace/helpers';

test.describe.configure({ mode: 'serial' });

async function parentPage(browser: Browser, which: number): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await signInParent(page, seed(), which);
  await page.goto(`/family-files/${seed().family_file_id}/my-circle?tab=contacts`);
  await expect(page.getByRole('heading', { name: /Circle/i }).first()).toBeVisible({ timeout: 60_000 });
  return page;
}

function contactCard(page: Page, name: string) {
  return page.locator('div.rounded-2xl').filter({ has: page.getByRole('heading', { name }) }).first();
}

test('parent invite → co-parent approval → contact accepts → chat → removal', async ({ browser }) => {
  test.setTimeout(240_000);
  const s = seed();
  const run = Date.now().toString(36);
  const name = `Nana ${run}`;
  const email = `nana.${run}@example.test`;
  const password = `Nana-${run}-pass`;

  // ---- Parent A invites, for Maya only --------------------------------------
  const alex = await parentPage(browser, 0);
  await alex.getByRole('button', { name: /Invite a contact/ }).first().click();
  const dialog = alex.getByRole('dialog');
  await dialog.getByLabel('Contact name *').fill(name);
  await dialog.getByLabel('Email address *').fill(email);
  await dialog.getByLabel('Relationship').selectOption('grandparent');
  await dialog.getByRole('checkbox', { name: 'Leo' }).uncheck();
  await dialog.getByRole('button', { name: 'Send invite' }).click();
  await expect(dialog.getByRole('heading', { name: 'Invite sent' })).toBeVisible();
  const inviteLink = await dialog.getByLabel('Or share this link directly').inputValue();
  expect(inviteLink).toMatch(/\/my-circle\/accept-invite\?token=/);
  await dialog.getByRole('button', { name: 'Done' }).click();
  const aCard = contactCard(alex, name);
  await expect(aCard.getByText('You approved. Waiting for your co-parent to approve.')).toBeVisible();

  // ---- Parent B approves -----------------------------------------------------
  const sam = await parentPage(browser, 1);
  const bCard = contactCard(sam, name);
  await expect(bCard.getByText(/They can't message or call until you approve too/)).toBeVisible();
  await bCard.getByRole('button', { name: `Approve ${name}` }).click();
  await expect(bCard.getByText('You approved this contact.')).toBeVisible();

  // ---- The contact accepts the invite ---------------------------------------
  const contact = await (await browser.newContext()).newPage();
  await contact.goto(new URL(inviteLink).pathname + new URL(inviteLink).search);
  await contact.getByLabel('Create password').fill(password);
  await contact.getByLabel('Confirm password').fill(password);
  await contact.getByLabel('I am 18 or older').check();
  await contact.getByRole('button', { name: 'Create account' }).click();
  await contact.waitForURL('**/my-circle/contact/dashboard', { timeout: 30_000 });
  await expect(contact.getByText('Maya').first()).toBeVisible({ timeout: 30_000 });
  await expect(contact.getByText('Leo')).toHaveCount(0);

  // ---- The contact messages Maya; Maya replies --------------------------------
  await contact.goto(`/my-circle/contact/chat/${s.child.id}`);
  const hello = stamp('Hello Maya from Nana');
  await contact.getByPlaceholder('Type a message…').fill(hello);
  await contact.getByRole('button', { name: 'Send message' }).click();
  await expect(contact.getByText(hello)).toBeVisible({ timeout: 30_000 });

  const child = await childLogin(s, { fresh: true });
  const contactId = (child.contacts as { contact_id: string; display_name: string }[] | undefined)
    ?.find((c) => c.display_name === name)?.contact_id;
  expect(contactId, 'Maya sees the newly approved contact').toBeTruthy();
  const reply = stamp('Hi Nana');
  const sent = await fetch(`${API}/circle-messages/`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: `cg_child=${child.access_token}` },
    body: JSON.stringify({ child_id: s.child.id, recipient_id: contactId, recipient_type: 'circle_contact', content: reply }),
  });
  expect(sent.status, 'Maya replies').toBe(201);
  await contact.reload();
  await expect(contact.getByText(reply)).toBeVisible({ timeout: 30_000 });

  // ---- Parent A sees the conversation ---------------------------------------
  await alex.goto(`/family-files/${s.family_file_id}/my-circle/messages/${s.child.id}/${contactId}`);
  await expect(alex.getByText(hello)).toBeVisible({ timeout: 30_000 });
  await expect(alex.getByText(reply)).toBeVisible();

  // ---- Parent A removes the contact; the contact is cut off -------------------
  await alex.goto(`/family-files/${s.family_file_id}/my-circle?tab=contacts`);
  alex.once('dialog', (d) => d.accept());
  await contactCard(alex, name).getByRole('button', { name: `Remove ${name} from your Circle` }).click();
  await expect(alex.getByRole('heading', { name })).toHaveCount(0);
  const refused = await contact.evaluate(async (api) => {
    const r = await fetch(`${api}/my-circle/circle-users/me/permissions`, { credentials: 'include' });
    return r.status;
  }, API);
  expect([401, 403]).toContain(refused);
});
