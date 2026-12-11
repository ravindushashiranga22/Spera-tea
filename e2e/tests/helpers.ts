import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, type Browser, type Page } from '@playwright/test';

export interface Account {
  email: string;
  fullName: string;
  password: string;
  id?: string;
}
type Who = 'admin' | 'employee' | 'colleague' | 'teaMaker' | 'analyst' | 'leaver';

let cache: Record<Who, Account> | undefined;
/** Throwaway accounts created by stack.mjs for this run. */
export function account(who: Who): Account {
  cache ??= JSON.parse(readFileSync(join(__dirname, '../.auth/creds.json'), 'utf8')) as Record<Who, Account>;
  return cache[who];
}

/** The form's own error message (Next.js adds a separate, empty route-announcer `alert`). */
export const formAlert = (page: Page) => page.locator('p[role="alert"]');

export async function signIn(page: Page, who: Who | Account): Promise<void> {
  const a = typeof who === 'string' ? account(who) : who;
  await page.goto('/login');
  await page.getByLabel('Email').fill(a.email);
  await page.getByLabel('Password', { exact: true }).fill(a.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).not.toHaveURL(/\/login/);
}

/** A separate browser (own cookies and socket) signed in as `who`. */
export async function userPage(browser: Browser, who: Who): Promise<Page> {
  const context = await browser.newContext();
  const page = await context.newPage();
  await signIn(page, who);
  return page;
}

/** Calls the API from the page's own session, exactly as the app does (same origin, its cookie). */
export async function apiAs(page: Page, method: 'GET' | 'POST' | 'PATCH' | 'PUT', path: string, body?: unknown) {
  const res = await page.request.fetch(`/api${path}`, {
    method,
    headers: { Origin: 'http://localhost:3000' },
    ...(body === undefined ? {} : { data: body }),
  });
  return { status: res.status(), body: res.status() === 204 ? null : await res.json().catch(() => null) };
}
