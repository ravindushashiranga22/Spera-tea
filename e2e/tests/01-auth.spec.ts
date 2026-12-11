import { expect, test } from '@playwright/test';
import { account, formAlert, signIn } from './helpers';

test.describe('sign-in', () => {
  test('1. an employee signs in and lands on their dashboard', async ({ page }) => {
    await signIn(page, 'employee');
    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.locator('[data-slot="card-title"]', { hasText: 'Order tea' })).toBeVisible();
    // The session cookie is HttpOnly: page scripts cannot read it.
    expect(await page.evaluate(() => document.cookie)).not.toContain('tea_sid');
  });

  test('2. a wrong password is refused with a generic message', async ({ page }) => {
    await page.goto('/login');
    await page.getByLabel('Email').fill(account('employee').email);
    await page.getByLabel('Password', { exact: true }).fill('Definitely-not-the-password-1!');
    await page.getByRole('button', { name: 'Sign in' }).click();
    const alert = formAlert(page);
    await expect(alert).toBeVisible();
    // Same wording for an unknown email, so accounts cannot be discovered.
    const text = await alert.textContent();
    await page.getByLabel('Email').fill('nobody@e2e.test');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(alert).toHaveText(text ?? '');
    await expect(page).toHaveURL(/\/login/);
  });

  test('protected pages send signed-out visitors to sign in', async ({ page }) => {
    await page.goto('/admin/employees');
    await expect(page).toHaveURL(/\/login\?next=%2Fadmin%2Femployees/);
  });

  test('signing out ends the session on the server', async ({ page }) => {
    await signIn(page, 'colleague');
    const cookie = (await page.context().cookies()).find((c) => c.name === 'tea_sid');
    expect(cookie?.httpOnly).toBe(true);
    await page.getByRole('button', { name: /account|Dilini/i }).first().click();
    await page.getByRole('menuitem', { name: /Sign out/i }).click();
    await expect(page).toHaveURL(/\/login/);
    // Replaying the old cookie no longer works.
    const replay = await page.request.get('/api/auth/me', { headers: { Cookie: `tea_sid=${cookie?.value}` } });
    expect(replay.status()).toBe(401);
  });
});
