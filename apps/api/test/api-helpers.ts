import { randomBytes } from 'node:crypto';
import type { Express } from 'express';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { loadEnv } from '../src/config/env.js';
import { createDeps } from '../src/deps.js';
import type { AppDeps } from '../src/http/context.js';
import { silentLogger, type Logger } from '../src/lib/logger.js';
import { CASE_INSENSITIVE, Department, Role, User } from '../src/models/index.js';

export const ORIGIN = 'http://localhost:3000';
export const PASSWORD = 'a-Strong-test-passw0rd';

export function makeDeps(overrides: Record<string, string> = {}, logger: Logger = silentLogger): AppDeps {
  const env = loadEnv({
    NODE_ENV: 'test',
    MONGODB_URI: 'mongodb://unused-in-app/',
    APP_ORIGIN: ORIGIN,
    PASSWORD_PEPPER: randomBytes(32).toString('base64'),
    ...overrides,
  });
  return createDeps(env, logger);
}

export function makeApp(deps: AppDeps = makeDeps()): Express {
  return createApp(deps);
}

let seq = 0;
export interface TestUser {
  id: string;
  email: string;
  password: string;
}

/** Creates a user directly in the database with roles looked up by name. */
export async function createUser(
  deps: AppDeps,
  opts: { roles?: string[]; status?: 'ACTIVE' | 'INACTIVE'; mustChangePassword?: boolean; password?: string; email?: string } = {},
): Promise<TestUser> {
  seq += 1;
  const email = opts.email ?? `user${seq}.${randomBytes(3).toString('hex')}@example.com`;
  const password = opts.password ?? PASSWORD;
  const dept = await Department.findOne({ name: 'Engineering' }).lean();
  const roles = await Role.find({ name: { $in: opts.roles ?? [] } }).collation(CASE_INSENSITIVE).lean();
  if (roles.length !== (opts.roles ?? []).length) throw new Error(`Unknown role in ${opts.roles?.join(', ')}`);
  const user = await User.create({
    employeeId: `T-${seq}-${randomBytes(2).toString('hex')}`,
    fullName: `Test User ${seq}`,
    email,
    passwordHash: await deps.hasher.hash(password),
    departmentId: dept!._id,
    roleIds: roles.map((r) => r._id),
    status: opts.status ?? 'ACTIVE',
    mustChangePassword: opts.mustChangePassword ?? false,
  });
  return { id: String(user._id), email, password };
}

export type Agent = ReturnType<typeof request.agent>;

/** A cookie-keeping client that has signed in. */
export async function signIn(app: Express, user: { email: string; password: string }): Promise<Agent> {
  const agent = request.agent(app);
  const res = await agent.post('/api/auth/login').set('Origin', ORIGIN).send({ email: user.email, password: user.password });
  if (res.status !== 200) throw new Error(`login failed: ${res.status} ${JSON.stringify(res.body)}`);
  return agent;
}

export const send = (agent: Agent, method: 'post' | 'put' | 'patch' | 'delete', url: string, body?: unknown) =>
  agent[method](url).set('Origin', ORIGIN).send(body as object);

export const roleId = async (name: string) => String((await Role.findOne({ name }).lean())!._id);
