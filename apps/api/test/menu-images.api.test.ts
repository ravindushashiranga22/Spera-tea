import { LIMITS } from '@spera-tea/shared';
import request from 'supertest';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { silentLogger } from '../src/lib/logger.js';
import { MenuImage } from '../src/models/index.js';
import { seedDatabase } from '../src/seed/seed.js';
import { type TargetLanguage, createTranslator, fromMyMemory } from '../src/services/translate.js';
import { ORIGIN, type Agent, createUser, makeApp, makeDeps, send, signIn } from './api-helpers.js';
import { useTestDatabase } from './helpers.js';

/** Menu pictures and automatic Sinhala/Tamil (docs/menu-images.md). */

useTestDatabase();
const deps = makeDeps();
// A stand-in for the outside service: predictable and counted.
const calls: string[] = [];
deps.translator = {
  async translate(text: string, lang: TargetLanguage) {
    calls.push(`${lang}:${text}`);
    return `${lang.toUpperCase()}(${text})`;
  },
};
const app = makeApp(deps);
let admin: Agent;
let employee: Agent;

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 1)]);
const WEBP = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBP'), Buffer.alloc(32, 2)]);
const upload = (agent: Agent, data: Buffer, type = 'image/png') =>
  agent.post('/api/tea-items/images').set('Origin', ORIGIN).set('Content-Type', type).send(data);

beforeAll(async () => {
  await seedDatabase(silentLogger);
  admin = await signIn(app, await createUser(deps, { roles: ['Admin'] }));
  employee = await signIn(app, await createUser(deps, { roles: ['Software Engineer'] }));
});
beforeEach(() => {
  calls.length = 0;
});

describe('menu pictures', () => {
  it('an admin uploads a picture; any signed-in user can see it; it is stored by id, not by file name', async () => {
    const res = await upload(admin, PNG);
    expect(res.status).toBe(201);
    expect(res.body.imageUrl).toMatch(/^\/api\/menu-images\/[a-f0-9]{24}$/);

    const shown = await employee.get(res.body.imageUrl);
    expect(shown.status).toBe(200);
    expect(shown.headers['content-type']).toBe('image/png');
    expect(shown.headers['cache-control']).toBe('private, max-age=31536000, immutable');
    expect(shown.headers['x-content-type-options']).toBe('nosniff');
    expect(Buffer.compare(shown.body as Buffer, PNG)).toBe(0);

    expect((await request(app).get(res.body.imageUrl)).status).toBe(401);
  });

  it('reads the type from the file itself, not from what the browser claims', async () => {
    const webp = await upload(admin, WEBP, 'image/png');
    expect(webp.status).toBe(201);
    expect((await admin.get(webp.body.imageUrl)).headers['content-type']).toBe('image/webp');

    const notAnImage = await upload(admin, Buffer.from('<svg onload="alert(1)"></svg>'), 'image/png');
    expect(notAnImage.status).toBe(400);
    expect(notAnImage.body.error.details[0].path).toBe('image');
    // Other types are not even read.
    expect((await upload(admin, PNG, 'image/svg+xml')).status).toBe(400);
  });

  it('refuses pictures over the limit and uploads by people who cannot edit the menu', async () => {
    const big = Buffer.concat([PNG, Buffer.alloc(LIMITS.menuImageBytesMax)]);
    expect((await upload(admin, big)).status).toBe(413);
    expect((await upload(employee, PNG)).status).toBe(403);
    expect((await request(app).post('/api/tea-items/images').set('Origin', ORIGIN).set('Content-Type', 'image/png').send(PNG)).status).toBe(401);
  });

  it('only accepts an uploaded picture that exists, and deletes a replaced one', async () => {
    const missing = await send(admin, 'post', '/api/tea-items', { name: 'Ghost Tea', imageUrl: '/api/menu-images/65f0a1b2c3d4e5f6a7b8c9d0' });
    expect(missing.status).toBe(400);

    const first = (await upload(admin, PNG)).body.imageUrl as string;
    const item = await send(admin, 'post', '/api/tea-items', { name: 'Picture Tea', imageUrl: first });
    expect(item.status).toBe(201);
    const second = (await upload(admin, WEBP, 'image/webp')).body.imageUrl as string;
    expect((await send(admin, 'put', `/api/tea-items/${item.body.id}`, { imageUrl: second })).body.imageUrl).toBe(second);
    expect((await admin.get(first)).status).toBe(404);

    // Removing the picture: the menu shows a cup icon, and the upload is cleaned up.
    const removed = await send(admin, 'put', `/api/tea-items/${item.body.id}`, { imageUrl: null });
    expect(removed.status).toBe(200);
    expect(removed.body.imageUrl).toBeUndefined();
    expect((await admin.get(second)).status).toBe(404);
  });

  it('keeps the built-in /images/menu pictures as they are', async () => {
    const res = await send(admin, 'post', '/api/tea-items', { name: 'Old Path Tea', imageUrl: '/images/menu/milk-tea.png' });
    expect(res.body.imageUrl).toBe('/images/menu/milk-tea.png');
    expect(await MenuImage.countDocuments({})).toBeGreaterThan(0);
  });
});

describe('automatic Sinhala and Tamil', () => {
  it('fills both from the English name and description when an item is added', async () => {
    const res = await send(admin, 'post', '/api/tea-items', { name: 'Iced Cocoa', description: 'Cold cocoa.' });
    expect(res.status).toBe(201);
    expect(res.body.nameI18n).toEqual({ si: 'SI(Iced Cocoa)', ta: 'TA(Iced Cocoa)' });
    expect(res.body.descriptionI18n).toEqual({ si: 'SI(Cold cocoa.)', ta: 'TA(Cold cocoa.)' });
  });

  it('keeps translations while the English is unchanged, and makes new ones when it changes', async () => {
    const item = (await send(admin, 'post', '/api/tea-items', { name: 'Rose Tea', description: 'Petals.' })).body;
    calls.length = 0;
    const same = await send(admin, 'put', `/api/tea-items/${item.id}`, { name: 'Rose Tea', description: 'Petals.', isAvailable: false });
    expect(same.body.nameI18n).toEqual(item.nameI18n);
    expect(calls).toEqual([]);

    const renamed = await send(admin, 'put', `/api/tea-items/${item.id}`, { name: 'Rose Milk Tea', description: 'Petals.' });
    expect(renamed.body.nameI18n).toEqual({ si: 'SI(Rose Milk Tea)', ta: 'TA(Rose Milk Tea)' });
    expect(renamed.body.descriptionI18n).toEqual(item.descriptionI18n);
  });

  it('a corrected translation wins; a blank one is filled in', async () => {
    const item = (await send(admin, 'post', '/api/tea-items', { name: 'Mint Tea', nameI18n: { si: 'මින්ට් තේ' } })).body;
    expect(item.nameI18n).toEqual({ si: 'මින්ට් තේ', ta: 'TA(Mint Tea)' });
    const fixed = await send(admin, 'put', `/api/tea-items/${item.id}`, { nameI18n: { si: 'මින්ට් තේ', ta: 'புதினா தேநீர்' } });
    expect(fixed.body.nameI18n).toEqual({ si: 'මින්ට් තේ', ta: 'புதினா தேநீர்' });
  });

  it('saving never fails when translation fails: the English is shown instead', async () => {
    const failing = makeDeps();
    failing.translator = { translate: async () => null };
    const app2 = makeApp(failing);
    const a = await signIn(app2, await createUser(failing, { roles: ['Admin'] }));
    const res = await send(a, 'post', '/api/tea-items', { name: 'Unknown Brew' });
    expect(res.status).toBe(201);
    expect(res.body.nameI18n).toBeUndefined();
  });
});

describe('translator', () => {
  const ok = (text: string, status = 200) =>
    (async () => new Response(JSON.stringify({ responseStatus: status, responseData: { translatedText: text } }), { status: 200 })) as unknown as typeof fetch;

  it('uses the built-in dictionary first, without calling out', async () => {
    let called = false;
    const t = createTranslator('mymemory', silentLogger, { fetch: (async () => { called = true; return new Response('{}'); }) as unknown as typeof fetch });
    expect(await t.translate('Milk Tea', 'si')).toBe('කිරි තේ');
    expect(await t.translate('  black   COFFEE ', 'ta')).toBe('கருப்புக் காபி');
    expect(called).toBe(false);
  });

  it('turns off the outside service with TRANSLATION_SERVICE=off', async () => {
    const t = createTranslator('off', silentLogger, { fetch: ok('x') });
    expect(await t.translate('Iced Cocoa', 'si')).toBeNull();
  });

  it('accepts a real answer and rejects quota notices, echoes and failures', async () => {
    expect(await fromMyMemory('Iced Cocoa', 'ta', { fetch: ok('ஐஸ் கோகோ &amp; பால்') })).toBe('ஐஸ் கோகோ & பால்');
    expect(await fromMyMemory('Iced Cocoa', 'ta', { fetch: ok('MYMEMORY WARNING: YOU USED ALL AVAILABLE FREE TRANSLATIONS') })).toBeNull();
    expect(await fromMyMemory('Iced Cocoa', 'ta', { fetch: ok('Iced Cocoa') })).toBeNull();
    expect(await fromMyMemory('Iced Cocoa', 'ta', { fetch: ok('x', 403) })).toBeNull();
    const t = createTranslator('mymemory', silentLogger, { fetch: (async () => { throw new TypeError('fetch failed'); }) as unknown as typeof fetch });
    expect(await t.translate('Iced Cocoa', 'si')).toBeNull();
  });

  it('never sends long text', async () => {
    let called = false;
    const spy = (async () => { called = true; return new Response('{}'); }) as unknown as typeof fetch;
    expect(await fromMyMemory('a'.repeat(501), 'si', { fetch: spy })).toBeNull();
    expect(called).toBe(false);
  });
});
