import type { Language } from "@spera-tea/shared"
import { common } from "./messages/common"
import { tea } from "./messages/tea"
import { auth } from "./messages/auth"
import { notify } from "./messages/notify"
import { people } from "./messages/people"
import { org } from "./messages/org"
import { access } from "./messages/access"
import { insights } from "./messages/insights"
import { habits } from "./messages/habits"

/**
 * Every namespace module exports `{ en, si, ta }`; `si` and `ta` are typed as the English object, so a
 * missing or extra key fails the type check.
 */
const modules = [common, tea, auth, notify, people, org, access, insights, habits] as const

type Merge<T extends readonly unknown[]> = T extends readonly [infer H, ...infer R] ? (H extends { en: infer E } ? E : never) & Merge<R> : unknown
export type Dictionary = Merge<typeof modules>

const build = (lang: Language) => Object.assign({}, ...modules.map((m) => m[lang])) as Dictionary

export const dictionaries: Record<Language, Dictionary> = { en: build("en"), si: build("si"), ta: build("ta") }
