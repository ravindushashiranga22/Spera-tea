import { z } from 'zod';
import { optionalText } from './schemas/common.js';

/** Languages the whole app supports, for every user and role. English is the fallback. */
export const LANGUAGES = ['en', 'si', 'ta'] as const;
export type Language = (typeof LANGUAGES)[number];
export const DEFAULT_LANGUAGE: Language = 'en';
export const languageSchema = z.enum(LANGUAGES);
export const isLanguage = (v: unknown): v is Language => typeof v === 'string' && (LANGUAGES as readonly string[]).includes(v);

/** Name of each language in its own script, for the switcher. */
export const LANGUAGE_NAMES: Record<Language, string> = { en: 'English', si: 'සිංහල', ta: 'தமிழ்' };

/**
 * Translations of an admin-entered text. The base field (e.g. `name`) stays the English / default text, so
 * existing records keep working unchanged; these are optional extras.
 */
export interface LocalizedExtras {
  si?: string | undefined;
  ta?: string | undefined;
}
export const localizedExtrasSchema = (max: number) => z.strictObject({ si: optionalText(max), ta: optionalText(max) });

/**
 * Picks the text for `lang`, falling back to the base (English) text, then to any filled-in translation.
 * Never returns undefined when anything is filled in.
 */
export function getLocalizedText(base: string | undefined | null, extras: LocalizedExtras | undefined | null, lang: Language): string {
  const pick = lang === 'en' ? base : extras?.[lang];
  if (pick && pick.trim()) return pick;
  if (base && base.trim()) return base;
  return extras?.si?.trim() || extras?.ta?.trim() || '';
}

export const updatePreferencesSchema = z.strictObject({ preferredLanguage: languageSchema });
export type UpdatePreferencesInput = z.infer<typeof updatePreferencesSchema>;

// ------------------------------------------------------------------------------------ notifications

type RequestNoteStatus = 'ACCEPTED' | 'PREPARING' | 'READY' | 'DELIVERED' | 'REJECTED';

export type NotificationMessageInput =
  | { kind: 'REQUEST_CREATED'; requestNo: number; requester: string; department: string; items: string; time?: string | undefined }
  | { kind: 'REQUEST_DUE'; requestNo: number; requester: string; items: string; time: string }
  | { kind: 'REQUEST_STATUS'; status: RequestNoteStatus; requestNo: number; actor: string; items: string; reason?: string | undefined }
  | { kind: 'ACCOUNT_REGISTERED'; fullName: string }
  | { kind: 'HABIT_NUDGE'; item: string; time: string };

const M = {
  en: {
    created: (p: { n: number; who: string; dep: string; items: string }) => ({ title: `New request #${p.n}`, body: `${p.who} (${p.dep}): ${p.items}` }),
    createdFor: (n: number, time: string) => `New request #${n} for ${time}`,
    due: (p: { n: number; who: string; items: string; time: string }) => ({ title: `Due at ${p.time}: request #${p.n}`, body: `${p.who}: ${p.items}. Time to prepare it.` }),
    ACCEPTED: (n: number, actor: string, items: string) => ({ title: `Request #${n} accepted`, body: `${actor} accepted your order: ${items}.` }),
    PREPARING: (n: number, items: string) => ({ title: `Request #${n} is being prepared`, body: items }),
    READY: (n: number, items: string) => ({ title: `Your tea is ready (#${n})`, body: `${items} is ready.` }),
    DELIVERED: (n: number) => ({ title: `Request #${n} delivered`, body: 'Enjoy!' }),
    REJECTED: (n: number) => `Request #${n} was rejected`,
    reason: (r: string) => `Reason: ${r}`,
    registered: (name: string) => ({ title: 'New account waiting for approval', body: `${name} signed up. Review it under Employees.` }),
    habit: (item: string, time: string) => ({ title: `Your usual ${item}?`, body: `Looks like your usual ${time} ${item} hasn't been ordered today. Want to place it?` }),
  },
  si: {
    created: (p: { n: number; who: string; dep: string; items: string }) => ({ title: `නව ඉල්ලීමක් #${p.n}`, body: `${p.who} (${p.dep}): ${p.items}` }),
    createdFor: (n: number, time: string) => `${time} සඳහා නව ඉල්ලීමක් #${n}`,
    due: (p: { n: number; who: string; items: string; time: string }) => ({ title: `${p.time} ට නියමිතයි: ඉල්ලීම #${p.n}`, body: `${p.who}: ${p.items}. දැන් සූදානම් කිරීමට කාලයයි.` }),
    ACCEPTED: (n: number, actor: string, items: string) => ({ title: `ඉල්ලීම #${n} පිළිගත්තා`, body: `${actor} ඔබගේ ඇණවුම පිළිගත්තා: ${items}.` }),
    PREPARING: (n: number, items: string) => ({ title: `ඉල්ලීම #${n} සූදානම් කරමින්`, body: items }),
    READY: (n: number, items: string) => ({ title: `ඔබගේ තේ සූදානම් (#${n})`, body: `${items} සූදානම්.` }),
    DELIVERED: (n: number) => ({ title: `ඉල්ලීම #${n} ලබා දුන්නා`, body: 'රසවිඳින්න!' }),
    REJECTED: (n: number) => `ඉල්ලීම #${n} ප්‍රතික්ෂේප කළා`,
    reason: (r: string) => `හේතුව: ${r}`,
    registered: (name: string) => ({ title: 'අනුමැතිය බලාපොරොත්තුවෙන් නව ගිණුමක්', body: `${name} ලියාපදිංචි විය. සේවකයින් යටතේ එය පරීක්ෂා කරන්න.` }),
    habit: (item: string, time: string) => ({ title: `ඔබ සුපුරුදු ${item} ද?`, body: `ඔබ සාමාන්‍යයෙන් ${time} ට ගන්නා ${item} අද තවම ඇණවුම් කර නැති බව පෙනේ. දැන් ඇණවුම් කරන්නද?` }),
  },
  ta: {
    created: (p: { n: number; who: string; dep: string; items: string }) => ({ title: `புதிய கோரிக்கை #${p.n}`, body: `${p.who} (${p.dep}): ${p.items}` }),
    createdFor: (n: number, time: string) => `${time} மணிக்கான புதிய கோரிக்கை #${n}`,
    due: (p: { n: number; who: string; items: string; time: string }) => ({ title: `${p.time} மணிக்கு உரியது: கோரிக்கை #${p.n}`, body: `${p.who}: ${p.items}. தயாரிக்க வேண்டிய நேரம்.` }),
    ACCEPTED: (n: number, actor: string, items: string) => ({ title: `கோரிக்கை #${n} ஏற்கப்பட்டது`, body: `${actor} உங்கள் ஆர்டரை ஏற்றார்: ${items}.` }),
    PREPARING: (n: number, items: string) => ({ title: `கோரிக்கை #${n} தயாராகிறது`, body: items }),
    READY: (n: number, items: string) => ({ title: `உங்கள் தேநீர் தயார் (#${n})`, body: `${items} தயார்.` }),
    DELIVERED: (n: number) => ({ title: `கோரிக்கை #${n} வழங்கப்பட்டது`, body: 'சுவைத்து மகிழுங்கள்!' }),
    REJECTED: (n: number) => `கோரிக்கை #${n} நிராகரிக்கப்பட்டது`,
    reason: (r: string) => `காரணம்: ${r}`,
    registered: (name: string) => ({ title: 'ஒப்புதலுக்காகக் காத்திருக்கும் புதிய கணக்கு', body: `${name} பதிவு செய்துள்ளார். பணியாளர்கள் பகுதியில் சரிபார்க்கவும்.` }),
    habit: (item: string, time: string) => ({ title: `உங்கள் வழக்கமான ${item}?`, body: `நீங்கள் வழக்கமாக ${time} மணிக்கு எடுக்கும் ${item} இன்று இன்னும் ஆர்டர் செய்யப்படவில்லை. இப்போது ஆர்டர் செய்யவா?` }),
  },
} as const;

/** The title and body of a notification, written in the recipient's language. */
export function notificationMessage(lang: Language, m: NotificationMessageInput): { title: string; body?: string } {
  const t = M[lang] ?? M.en;
  switch (m.kind) {
    case 'REQUEST_CREATED': {
      const created = t.created({ n: m.requestNo, who: m.requester, dep: m.department, items: m.items });
      return m.time ? { ...created, title: t.createdFor(m.requestNo, m.time) } : created;
    }
    case 'REQUEST_DUE':
      return t.due({ n: m.requestNo, who: m.requester, items: m.items, time: m.time });
    case 'ACCOUNT_REGISTERED':
      return t.registered(m.fullName);
    case 'HABIT_NUDGE':
      return t.habit(m.item, m.time);
    case 'REQUEST_STATUS':
      switch (m.status) {
        case 'ACCEPTED':
          return t.ACCEPTED(m.requestNo, m.actor, m.items);
        case 'PREPARING':
          return t.PREPARING(m.requestNo, m.items);
        case 'READY':
          return t.READY(m.requestNo, m.items);
        case 'DELIVERED':
          return t.DELIVERED(m.requestNo);
        case 'REJECTED':
          return { title: t.REJECTED(m.requestNo), ...(m.reason ? { body: t.reason(m.reason) } : {}) };
      }
  }
}

/**
 * What a tea maker's phone shows for a new or due order: no name and no drink, because a lock screen can be
 * seen by anyone nearby. The tap opens the order in the app, where the details are (docs/order-seen.md).
 */
const TEASER = {
  en: { tap: 'Tap to view details.', new: 'New order arrived', newFor: (t: string) => `New order for ${t}`, due: (t: string) => `An order is due at ${t}` },
  si: { tap: 'විස්තර බැලීමට ඔබන්න.', new: 'නව ඇණවුමක් ලැබී ඇත', newFor: (t: string) => `${t} සඳහා නව ඇණවුමක් ලැබී ඇත`, due: (t: string) => `ඇණවුමක් ${t} ට නියමිතයි` },
  ta: { tap: 'விவரங்களைப் பார்க்கத் தட்டவும்.', new: 'புதிய ஆர்டர் வந்துள்ளது', newFor: (t: string) => `${t} மணிக்கான புதிய ஆர்டர் வந்துள்ளது`, due: (t: string) => `ஒரு ஆர்டர் ${t} மணிக்கு உரியது` },
} as const;

export function orderTeaserMessage(lang: Language, m: { kind: 'new'; time?: string | undefined } | { kind: 'due'; time: string }): { title: string; body: string } {
  const t = TEASER[lang] ?? TEASER.en;
  const title = m.kind === 'due' ? t.due(m.time) : m.time ? t.newFor(m.time) : t.new;
  return { title, body: t.tap };
}

/** The message sent by "Send a test notification", in the user's language. */
export function pushTestMessage(lang: Language): { title: string; body: string } {
  switch (lang) {
    case 'si':
      return { title: 'දුරකථන දැනුම්දීම් ක්‍රියාත්මකයි', body: 'ඔබගේ තේ ඇණවුම යාවත්කාලීන වූ විට මෙහි දැනුම්දීමක් ලැබේ.' };
    case 'ta':
      return { title: 'தொலைபேசி அறிவிப்புகள் இயக்கத்தில் உள்ளன', body: 'உங்கள் தேநீர் ஆர்டர் புதுப்பிக்கப்படும்போது இங்கே அறிவிப்பு வரும்.' };
    default:
      return { title: 'Phone notifications are on', body: 'You will get an alert here when your tea order changes.' };
  }
}
