import { describe, expect, it } from 'vitest';
import {
  LANGUAGES,
  type NotificationMessageInput,
  getLocalizedText,
  isLanguage,
  localizedExtrasSchema,
  notificationMessage,
  updatePreferencesSchema,
} from '../src/i18n.js';
import { meSchema } from '../src/schemas/auth.js';

describe('languages', () => {
  it('knows exactly English, Sinhala and Tamil', () => {
    expect(LANGUAGES).toEqual(['en', 'si', 'ta']);
    expect(isLanguage('si')).toBe(true);
    expect(isLanguage('fr')).toBe(false);
    expect(isLanguage(undefined)).toBe(false);
  });

  it('accepts only a known language as a preference', () => {
    expect(updatePreferencesSchema.safeParse({ preferredLanguage: 'ta' }).success).toBe(true);
    expect(updatePreferencesSchema.safeParse({ preferredLanguage: 'TA' }).success).toBe(false);
    expect(updatePreferencesSchema.safeParse({ preferredLanguage: 'ta', extra: 1 }).success).toBe(false);
  });

  it('includes the preferred language in the signed-in profile', () => {
    expect(meSchema.shape.preferredLanguage.safeParse('si').success).toBe(true);
  });
});

describe('getLocalizedText', () => {
  const extras = { si: 'කිරි තේ', ta: '' };

  it('uses the base text for English and the translation otherwise', () => {
    expect(getLocalizedText('Milk Tea', extras, 'en')).toBe('Milk Tea');
    expect(getLocalizedText('Milk Tea', extras, 'si')).toBe('කිරි තේ');
  });

  it('falls back to English when a translation is blank or missing', () => {
    expect(getLocalizedText('Milk Tea', extras, 'ta')).toBe('Milk Tea');
    expect(getLocalizedText('Milk Tea', undefined, 'si')).toBe('Milk Tea');
    expect(getLocalizedText('Milk Tea', null, 'ta')).toBe('Milk Tea');
  });

  it('falls back to any filled translation when the base is empty', () => {
    expect(getLocalizedText('', { ta: 'பால் தேநீர்' }, 'si')).toBe('பால் தேநீர்');
  });
});

describe('localizedExtrasSchema', () => {
  const schema = localizedExtrasSchema(10);

  it('accepts Sinhala and Tamil only, each within the limit', () => {
    expect(schema.safeParse({ si: 'තේ', ta: 'தேநீர்' }).success).toBe(true);
    expect(schema.safeParse({}).success).toBe(true);
    expect(schema.safeParse({ fr: 'thé' }).success).toBe(false);
    expect(schema.safeParse({ si: 'x'.repeat(11) }).success).toBe(false);
    expect(schema.safeParse({ si: { $ne: '' } }).success).toBe(false);
  });
});

describe('notificationMessage', () => {
  const created: NotificationMessageInput = { kind: 'REQUEST_CREATED', requestNo: 1001, requester: 'Nimal', department: 'Design', items: '2× Milk Tea' };

  it('keeps the original English wording', () => {
    expect(notificationMessage('en', created)).toEqual({ title: 'New request #1001', body: 'Nimal (Design): 2× Milk Tea' });
    expect(notificationMessage('en', { kind: 'REQUEST_STATUS', status: 'READY', requestNo: 7, actor: 'Kamal', items: 'Milk Tea' }).title).toBe(
      'Your tea is ready (#7)',
    );
    expect(notificationMessage('en', { kind: 'REQUEST_STATUS', status: 'REJECTED', requestNo: 7, actor: 'Kamal', items: '', reason: 'No milk' })).toEqual({
      title: 'Request #7 was rejected',
      body: 'Reason: No milk',
    });
  });

  it('writes every message in every language, never blank', () => {
    const inputs: NotificationMessageInput[] = [
      created,
      { kind: 'ACCOUNT_REGISTERED', fullName: 'Nimal' },
      ...(['ACCEPTED', 'PREPARING', 'READY', 'DELIVERED', 'REJECTED'] as const).map(
        (status): NotificationMessageInput => ({ kind: 'REQUEST_STATUS', status, requestNo: 5, actor: 'Kamal', items: 'Milk Tea', reason: 'No milk' }),
      ),
    ];
    for (const lang of LANGUAGES) {
      for (const m of inputs) {
        const out = notificationMessage(lang, m);
        expect(out.title.trim()).not.toBe('');
        if (lang !== 'en') expect(out.title).not.toBe(notificationMessage('en', m).title);
      }
    }
  });
});
