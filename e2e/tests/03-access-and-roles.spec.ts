import { expect, test } from '@playwright/test';
import { account, apiAs, formAlert, signIn, userPage } from './helpers';

test('11. an employee cannot reach admin functions, in the UI or through the API', async ({ page }) => {
  await signIn(page, 'employee');
  // No admin links in the navigation…
  await expect(page.getByRole('link', { name: 'Employees' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Reports' })).toHaveCount(0);
  // …typing the address shows "No access" without any data…
  for (const path of ['/admin', '/admin/employees', '/admin/roles', '/admin/reports', '/admin/audit']) {
    await page.goto(path);
    await expect(page.getByText('No access')).toBeVisible();
  }
  // …and the server refuses, whatever the page shows.
  expect((await apiAs(page, 'GET', '/employees')).status).toBe(403);
  expect((await apiAs(page, 'GET', '/reports/summary')).status).toBe(403);
  expect((await apiAs(page, 'GET', '/audit-logs')).status).toBe(403);
  expect((await apiAs(page, 'POST', '/roles', { name: 'Self-made Admin', description: 'x' })).status).toBe(403);
  const me = await apiAs(page, 'GET', '/auth/me');
  expect((await apiAs(page, 'PUT', `/employees/${me.body.id}/roles`, { roleIds: [] })).status).toBe(403);
});

test('requests without the app\'s origin are refused (CSRF defence)', async ({ page }) => {
  await signIn(page, 'employee');
  const res = await page.request.post('/api/tea-requests', {
    headers: { Origin: 'https://evil.example' },
    data: { items: [{ teaItemId: '0'.repeat(24), quantity: 1 }] },
  });
  expect(res.status()).toBe(403);
});

test.describe.serial('dynamic roles', () => {
  const roleName = `Report Reader ${Date.now() % 100000}`;

  test('12–14. the admin creates a role, gives it a privilege and assigns it; it works at once', async ({ page, browser }) => {
    // The analyst starts without report access.
    const analyst = await userPage(browser, 'analyst');
    await analyst.goto('/admin/reports');
    await expect(analyst.getByText('No access')).toBeVisible();
    expect((await apiAs(analyst, 'GET', '/reports/summary')).status).toBe(403);

    // 12. create the role
    await signIn(page, 'admin');
    await page.goto('/admin/roles');
    await page.getByRole('button', { name: 'New role' }).click();
    await page.getByLabel('Name').fill(roleName);
    await page.getByLabel('Description').fill('Created by the end-to-end test.');
    await page.getByRole('button', { name: 'Create role' }).click();
    await expect(page).toHaveURL(/\/admin\/roles\/[a-f0-9]{24}$/);

    // 13. give it a privilege (shown by its plain-English name, never the internal code)
    await page.getByRole('switch', { name: /View reports and dashboards/ }).click();
    await expect(page.getByText('Unsaved changes:')).toBeVisible();
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByText('Privileges saved')).toBeVisible();
    await expect(page.getByText('VIEW_REPORTS')).toHaveCount(0);

    // assign it to the analyst
    await page.goto('/admin/employees');
    await page.getByLabel('Search employees').fill('Ruwan');
    await page.getByRole('button', { name: `Actions for ${account('analyst').fullName}` }).click();
    await page.getByRole('menuitem', { name: 'Change roles' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByText(roleName, { exact: true }).click();
    await dialog.getByRole('button', { name: 'Save roles' }).click();
    await expect(dialog).toBeHidden();

    // 14. the new role works without any code change: the analyst now has reports.
    expect((await apiAs(analyst, 'GET', '/reports/summary')).status).toBe(200);
    await analyst.goto('/admin/reports');
    await expect(analyst.getByRole('heading', { name: 'Reports' })).toBeVisible();
    await expect(analyst.getByText('No access')).toHaveCount(0);
    // …but nothing more than the role grants.
    expect((await apiAs(analyst, 'GET', '/audit-logs')).status).toBe(403);
    await analyst.context().close();
  });

  test('a user cannot grant a permission they do not hold (no privilege escalation)', async ({ page }) => {
    // The tea maker holds no role-management permission at all.
    await signIn(page, 'teaMaker');
    const roles = await apiAs(page, 'GET', '/roles');
    expect(roles.status).toBe(403);
    expect((await apiAs(page, 'PUT', '/settings', { maxOpenRequestsPerUser: 50 })).status).toBe(403);
  });
});

test('15. a deactivated user is signed out and cannot sign in again', async ({ page, browser }) => {
  const leaver = await userPage(browser, 'leaver');
  expect((await apiAs(leaver, 'GET', '/auth/me')).status).toBe(200);

  await signIn(page, 'admin');
  await page.goto('/admin/employees');
  await page.getByLabel('Search employees').fill('Kamal');
  await page.getByRole('button', { name: `Actions for ${account('leaver').fullName}` }).click();
  await page.getByRole('menuitem', { name: 'Deactivate' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Deactivate' }).click();
  await expect(page.getByRole('alertdialog')).toBeHidden();

  // Their open session stops working immediately…
  expect((await apiAs(leaver, 'GET', '/auth/me')).status).toBe(401);
  // …and signing in again is refused, with a clear message.
  await leaver.goto('/login');
  await leaver.getByLabel('Email').fill(account('leaver').email);
  await leaver.getByLabel('Password', { exact: true }).fill(account('leaver').password);
  await leaver.getByRole('button', { name: 'Sign in' }).click();
  await expect(formAlert(leaver)).toContainText('deactivated');
  await expect(leaver).toHaveURL(/\/login/);
  await leaver.context().close();
});

test('the audit log records the role and account changes', async ({ page }) => {
  await signIn(page, 'admin');
  const log = await apiAs(page, 'GET', '/audit-logs?pageSize=100');
  const actions = log.body.items.map((i: { action: string }) => i.action);
  for (const a of ['ROLE_CREATED', 'ROLE_PERMISSIONS_CHANGED', 'EMPLOYEE_ROLES_CHANGED', 'EMPLOYEE_DEACTIVATED', 'LOGIN_BLOCKED_INACTIVE', 'LOGIN_FAILED']) {
    expect(actions).toContain(a);
  }
  expect(JSON.stringify(log.body)).not.toMatch(/password"?\s*:\s*"[^"*]/i);
});
