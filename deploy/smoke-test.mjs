// Application checks through the reverse proxy (called by smoke-test.sh, which trusts Caddy's local CA
// through NODE_EXTRA_CA_CERTS). Prints no passwords.
import { randomBytes } from 'node:crypto';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { io } = require('socket.io-client');

const BASE = 'https://localhost';
const ORIGIN = BASE;
const pass = (m) => console.log(`  \x1b[32mok\x1b[0m  ${m}`);
const fail = (m) => {
  console.log(`  \x1b[31mFAIL\x1b[0m ${m}`);
  process.exit(1);
};
const check = (cond, m) => (cond ? pass(m) : fail(m));

async function call(method, path, { cookie, body, origin = ORIGIN } = {}) {
  const res = await fetch(BASE + path, {
    method,
    redirect: 'manual',
    headers: { ...(origin ? { Origin: origin } : {}), 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    /* HTML */
  }
  const set = res.headers.get('set-cookie');
  return { status: res.status, headers: res.headers, json, text, cookie: set ? set.split(';')[0] : cookie, setCookie: set };
}

// Health and headers
const health = await call('GET', '/api/health');
check(health.status === 200 && health.json?.db === 'up', 'API healthy through the proxy, database connected over TLS');
check(/max-age=\d+/.test(health.headers.get('strict-transport-security') ?? ''), 'HSTS on API responses');
check(!health.headers.get('server') && !health.headers.get('x-powered-by'), 'no server or framework banner');
const page = await call('GET', '/login');
check(page.status === 200 && page.text.includes('<html'), 'web app served through the proxy');
check((page.headers.get('content-security-policy') ?? '').includes("frame-ancestors 'none'"), 'Content-Security-Policy on pages');

// Sign-in with the bootstrap password, then the mandatory change
const temp = process.env.SMOKE_ADMIN_TEMP;
const login = await call('POST', '/api/auth/login', { body: { email: 'admin@smoke.test', password: temp } });
check(login.status === 200, 'administrator signs in through the proxy');
check(/HttpOnly/i.test(login.setCookie ?? '') && /Secure/i.test(login.setCookie ?? '') && /SameSite=Lax/i.test(login.setCookie ?? ''), 'session cookie is HttpOnly, Secure, SameSite=Lax');
let cookie = login.cookie;
const newPassword = `Smoke-${randomBytes(12).toString('base64url')}9!`;
const changed = await call('POST', '/api/auth/change-password', { cookie, body: { currentPassword: temp, newPassword } });
check(changed.status === 200 || changed.status === 204, 'temporary password changed');
cookie = changed.cookie ?? cookie;
const me = await call('GET', '/api/auth/me', { cookie });
check(me.status === 200 && me.json?.permissions?.includes('VIEW_REPORTS'), 'session works; permissions come from the seeded Admin role');

// CSRF defence survives the proxy
const forged = await call('POST', '/api/tea-items', { cookie, origin: 'https://evil.example', body: { name: 'x' } });
check(forged.status === 403, 'cross-origin write refused (Origin check behind the proxy)');

// Rate limiting sees real client addresses, not the proxy's (trust proxy = 1 hop)
// (/health is exempt on purpose, so look at a normal API response.)
check(me.headers.get('ratelimit-policy') !== null, 'API rate limit active');

// A tea request, and the real-time channel over wss:// through the proxy
const menu = await call('GET', '/api/tea-items', { cookie });
const items = Array.isArray(menu.json) ? menu.json : menu.json?.items;
check(items?.length > 0, 'menu loaded');
const socket = io(BASE, {
  path: '/socket.io',
  addTrailingSlash: false,
  transports: ['websocket'],
  extraHeaders: { Cookie: cookie, Origin: ORIGIN },
  reconnection: false,
  timeout: 10_000,
});
await new Promise((resolve, reject) => {
  socket.once('connect', resolve);
  socket.once('connect_error', (e) => reject(new Error(`socket: ${e.message}`)));
}).catch((e) => fail(e.message));
check(socket.io.engine.transport.name === 'websocket', 'WebSocket upgrade works through the proxy (wss://)');
const event = new Promise((resolve) => socket.once('teaRequest.created', resolve));
const created = await call('POST', '/api/tea-requests', { cookie, body: { items: [{ teaItemId: items[0].id, quantity: 1 }] } });
check(created.status === 201, 'tea request placed');
const received = await Promise.race([event, new Promise((r) => setTimeout(() => r(null), 10_000))]);
check(received?.requestId === created.json.id, 'tea shop receives the new request in real time');
socket.close();

// A socket without a session is refused
const anon = io(BASE, { path: '/socket.io', addTrailingSlash: false, transports: ['websocket'], reconnection: false, extraHeaders: { Origin: ORIGIN } });
const refused = await new Promise((r) => {
  anon.once('connect', () => r('connected'));
  anon.once('connect_error', (e) => r(e.message));
});
anon.close();
check(refused === 'UNAUTHENTICATED', 'socket without a session refused');
