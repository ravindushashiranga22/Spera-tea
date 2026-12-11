// Starts a throwaway stack for the end-to-end tests (run by Playwright as its web server):
//   in-memory MongoDB replica set → migrate + seed → bootstrap accounts → API → built web app.
// Every password is random per run and written only to e2e/.auth/creds.json (gitignored); none is printed.
// Requires `npm run build` first. Ports 3000 (web), 4000 (API) and 27217 (database) must be free.
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MongoMemoryReplSet } from 'mongodb-memory-server';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const API_DIST = join(root, 'apps/api/dist');
const WEB = join(root, 'apps/web');
const API = 'http://localhost:4000/api';
const ORIGIN = 'http://localhost:3000';
const READY_PORT = 3999;

for (const f of [join(API_DIST, 'server.js'), join(WEB, '.next/BUILD_ID')]) {
  if (!existsSync(f)) {
    console.error(`[e2e] Missing ${f}. Run "npm run build" first.`);
    process.exit(1);
  }
}

const children = [];
let db;
let stopping = false;
async function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  for (const c of children) {
    if (c.exitCode !== null) continue;
    if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(c.pid), '/T', '/F'], { stdio: 'ignore' });
    else c.kill('SIGTERM');
  }
  // Never let a slow database shutdown keep the process (and the ports) alive.
  await Promise.race([db?.stop().catch(() => {}), new Promise((r) => setTimeout(r, 5000))]);
  process.exit(code);
}
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, () => void stop(0));
process.on('uncaughtException', (err) => {
  console.error('[e2e] stack failed:', err.message);
  void stop(1);
});

db = await MongoMemoryReplSet.create({ replSet: { name: 'rs0', count: 1, storageEngine: 'wiredTiger' }, instanceOpts: [{ port: 27217, launchTimeout: 60_000 }] });

// The API runs from an empty working directory so a developer's apps/api/.env is never read.
const work = join(tmpdir(), `spera-tea-e2e-${process.pid}`);
mkdirSync(work, { recursive: true });
const env = {
  ...process.env,
  NODE_ENV: 'development',
  MONGODB_URI: 'mongodb://127.0.0.1:27217/spera-tea-e2e?replicaSet=rs0&directConnection=true',
  APP_ORIGIN: ORIGIN,
  PORT: '4000',
  PASSWORD_PEPPER: randomBytes(32).toString('base64'),
  LOG_LEVEL: 'warn',
};

// Asynchronous on purpose: a blocking spawnSync would stop this process draining the database's log
// pipe, and the database (and so the child) would stall.
async function runOnce(script, args = []) {
  const r = await new Promise((done) => {
    const c = spawn(process.execPath, [join(API_DIST, script), ...args], { cwd: work, env });
    let stdout = '';
    let stderr = '';
    c.stdout.on('data', (d) => (stdout += d));
    c.stderr.on('data', (d) => (stderr += d));
    c.on('exit', (status) => done({ status, stdout, stderr }));
  });
  // Its log lines go to stdout; they carry no secrets (the admin password is read from it, never echoed).
  if (r.status !== 0) throw new Error(`${script} failed: ${(r.stderr + r.stdout).replace(/password[^\n]*/gi, '[redacted]').slice(-800)}`);
  return r.stdout;
}
await runOnce('db/migrate-cli.js');
await runOnce('seed/cli.js');
const adminOut = await runOnce('scripts/create-admin.js', ['--email', 'admin@e2e.test', '--name', 'Asha Admin', '--employee-id', 'ADM-001']);
const adminTemp = /Temporary password \(shown once\): (\S+)/.exec(adminOut)?.[1];
if (!adminTemp) throw new Error('could not read the bootstrap temporary password');

function start(name, args, cwd, extraEnv = {}) {
  const c = spawn(process.execPath, args, { cwd, env: { ...env, ...extraEnv }, stdio: ['ignore', 'pipe', 'pipe'] });
  c.stdout.on('data', () => {});
  c.stderr.on('data', (d) => process.stderr.write(`[${name}] ${d}`));
  c.on('exit', (code) => !stopping && (console.error(`[e2e] ${name} exited (${code})`), void stop(1)));
  children.push(c);
}
async function waitFor(url, ms = 90_000) {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    try {
      if ((await fetch(url)).ok) return;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`timed out waiting for ${url}`);
}

start('api', [join(API_DIST, 'server.js')], work);
await waitFor(`${API}/health`);
start('web', [join(root, 'node_modules/next/dist/bin/next'), 'start', '-p', '3000'], WEB, { NODE_ENV: 'production' });
await waitFor(`${ORIGIN}/login`);

// ------------------------------------------------------------------ accounts (through the real API)
async function call(cookie, method, path, body) {
  const res = await fetch(API + path, {
    method,
    headers: { Origin: ORIGIN, 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = res.status === 204 ? null : await res.json();
  if (!res.ok) throw new Error(`${method} ${path} → ${res.status} ${json?.error?.code ?? ''}`);
  const sc = res.headers.get('set-cookie');
  return { json, cookie: sc ? sc.split(';')[0] : cookie };
}
const strong = () => `E2e-${randomBytes(12).toString('base64url')}9!`;
async function activate(email, temporary) {
  const { cookie } = await call(null, 'POST', '/auth/login', { email, password: temporary });
  const password = strong();
  const r = await call(cookie, 'POST', '/auth/change-password', { currentPassword: temporary, newPassword: password });
  return { password, cookie: r.cookie };
}

const admin = await activate('admin@e2e.test', adminTemp);
const roles = (await call(admin.cookie, 'GET', '/roles?pageSize=100')).json.items;
const depts = (await call(admin.cookie, 'GET', '/departments')).json;
const roleId = (n) => roles.find((r) => r.name === n).id;
const deptId = (n) => depts.find((d) => d.name === n).id;

const people = {
  employee: ['nimal@e2e.test', 'Nimal Perera', 'SE-101', 'Engineering', 'Software Engineer'],
  colleague: ['dilini@e2e.test', 'Dilini Fernando', 'HR-201', 'Human Resources', 'HR Manager'],
  teaMaker: ['sunil@e2e.test', 'Sunil Silva', 'TM-001', 'Operations', 'Tea Maker / Shop Operator'],
  analyst: ['ruwan@e2e.test', 'Ruwan Jayasinghe', 'BA-301', 'Business Analysis', 'Business Analyst'],
  leaver: ['kamal@e2e.test', 'Kamal Gunawardena', 'QA-401', 'Quality Assurance', 'QA Engineer'],
};
const creds = { admin: { email: 'admin@e2e.test', fullName: 'Asha Admin', password: admin.password } };
for (const [key, [email, fullName, employeeId, d, r]] of Object.entries(people)) {
  const { json } = await call(admin.cookie, 'POST', '/employees', { email, fullName, employeeId, departmentId: deptId(d), roleIds: [roleId(r)] });
  const { password } = await activate(email, json.temporaryPassword);
  creds[key] = { email, fullName, password, id: json.employee.id };
}
mkdirSync(join(root, 'e2e/.auth'), { recursive: true });
writeFileSync(join(root, 'e2e/.auth/creds.json'), JSON.stringify(creds, null, 2));

createServer((_req, res) => res.end('ready')).listen(READY_PORT, '127.0.0.1');
console.log('[e2e] stack ready');
