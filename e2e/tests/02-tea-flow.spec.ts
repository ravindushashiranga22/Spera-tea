import { expect, test, type Page } from '@playwright/test';
import { apiAs, userPage } from './helpers';

/**
 * Scenarios 3–10: one request travels from employee to tea shop and back. Neither browser reloads after
 * the first page load: every change has to arrive over the real-time connection.
 */
test.describe.serial('a tea request, live', () => {
  let employee: Page;
  let maker: Page;
  let colleague: Page;
  let requestNo: string;
  let requestId: string;
  const note = `E2E room 4, less sugar ${Date.now()}`;

  const card = () => maker.locator('article').filter({ hasText: note });
  // The request's own row in "In progress" (the "tea is ready" banner also mentions the number).
  const myRequest = () =>
    employee.locator('div.rounded-xl.border').filter({ has: employee.getByRole('button', { name: new RegExp(`^#${requestNo}\\b`) }) });
  const badge = () => myRequest().locator('[data-slot="badge"]');

  test.beforeAll(async ({ browser }) => {
    employee = await userPage(browser, 'employee');
    maker = await userPage(browser, 'teaMaker');
    colleague = await userPage(browser, 'colleague');
    await expect(maker).toHaveURL(/\/tea-shop$/);
    await expect(maker.getByRole('heading', { name: 'Tea shop' })).toBeVisible();
  });
  test.afterAll(async () => {
    for (const p of [employee, maker, colleague]) await p?.context().close();
  });

  test('3. the employee places a request', async () => {
    await employee.getByRole('button', { name: 'One more Milk Tea' }).click();
    await employee.getByRole('button', { name: 'One more Milk Tea' }).click();
    await employee.getByLabel('Special instructions').fill(note);
    const created = employee.waitForResponse((r) => r.url().endsWith('/api/tea-requests') && r.request().method() === 'POST');
    await employee.getByRole('button', { name: 'Send request' }).click();
    const body = await (await created).json();
    requestNo = String(body.requestNo);
    requestId = body.id;
    await expect(employee.getByText(`Request #${requestNo} sent to the tea shop`)).toBeVisible();
    await expect(badge()).toHaveText('Waiting');
  });

  test('4. the tea maker sees it arrive without reloading', async () => {
    await expect(card()).toBeVisible();
    await expect(card()).toContainText('Nimal Perera');
    await expect(maker.getByRole('button', { name: /^Notifications, \d+ unread$/ })).toBeVisible();
  });

  test('5–6. the tea maker accepts; the employee sees it live', async () => {
    await card().getByRole('button', { name: 'Accept' }).click();
    await expect(card().locator('[data-slot="badge"]')).toHaveText('Accepted');
    await expect(badge()).toHaveText('Accepted');
  });

  test('7–8. preparing, then ready: the employee is told their tea is ready', async () => {
    await card().getByRole('button', { name: 'Start preparing' }).click();
    await expect(badge()).toHaveText('Preparing');
    await card().getByRole('button', { name: 'Mark ready' }).click();
    await expect(badge()).toHaveText('Ready');
    await expect(employee.getByText('Your tea is ready!')).toBeVisible();
    const bell = employee.getByRole('button', { name: /^Notifications, \d+ unread$/ });
    await expect(bell).toBeVisible();
    await bell.click();
    // In the bell's list (a toast with the same words may also be on screen).
    await expect(employee.getByRole("menu").getByText(`Your tea is ready (#${requestNo})`)).toBeVisible();
    await employee.keyboard.press('Escape');
  });

  test('9. the tea maker marks it delivered', async () => {
    await card().getByRole('button', { name: 'Mark delivered' }).click();
    await expect(card()).toHaveCount(0); // leaves the active queue
    await expect(employee.getByText('Recently finished').locator('..').locator('..')).toContainText(`#${requestNo}`);
    const history = await apiAs(employee, 'GET', `/tea-requests/${requestId}`);
    expect(history.status).toBe(200);
    expect(history.body.statusHistory.map((h: { to: string }) => h.to)).toEqual(['PENDING', 'ACCEPTED', 'PREPARING', 'READY', 'DELIVERED']);
  });

  test("10. another employee cannot see or change this employee's request", async () => {
    expect((await apiAs(colleague, 'GET', `/tea-requests/${requestId}`)).status).toBe(404);
    expect((await apiAs(colleague, 'PATCH', `/tea-requests/${requestId}/status`, { status: 'CANCELLED', expectedStatus: 'DELIVERED' })).status).toBe(403);
    expect((await apiAs(colleague, 'GET', '/tea-requests?scope=all')).status).toBe(403);
    const mine = await apiAs(colleague, 'GET', '/tea-requests?scope=mine&pageSize=100');
    expect(mine.status).toBe(200);
    expect(mine.body.items.some((r: { id: string }) => r.id === requestId)).toBe(false);
    // The UI shows the colleague only their own (empty) history.
    await colleague.goto('/requests');
    await expect(colleague.getByText('No requests yet')).toBeVisible();
    await expect(colleague.getByText(`#${requestNo}`)).toHaveCount(0);
  });
});
