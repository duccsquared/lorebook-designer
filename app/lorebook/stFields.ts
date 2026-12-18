import { z } from 'zod'
import type { StSettings } from './types'
import { clone, isRecord } from './util'

export interface Field<T> {
  schema: z.ZodType<T>
  default: T
}

const characterFilterSchema = z.looseObject({
  isExclude: z.boolean(),
  names: z.array(z.string()),
  tags: z.array(z.string()),
})

const bool = z.boolean()
const num = z.number()
const str = z.string()
const nullableNum = z.number().nullable()
const nullableBool = z.boolean().nullable()

/**
 * Every SillyTavern per-entry setting this app models: how to check a value
 * read from a file, and the value SillyTavern gives a new entry.
 */
export const ST_FIELDS: { [K in keyof StSettings]-?: Field<StSettings[K]> } = {
  selective: { schema: bool, default: true },
  selectiveLogic: { schema: num, default: 0 },
  order: { schema: num, default: 100 },
  position: { schema: num, default: 0 },
  depth: { schema: num, default: 4 },
  role: { schema: nullableNum, default: 0 },
  probability: { schema: nullableNum, default: 100 },
  useProbability: { schema: bool, default: true },
  vectorized: { schema: bool, default: false },
  addMemo: { schema: bool, default: false },
  ignoreBudget: { schema: bool, default: false },
  excludeRecursion: { schema: bool, default: false },
  preventRecursion: { schema: bool, default: false },
  delayUntilRecursion: { schema: z.union([num, bool]), default: 0 },
  matchPersonaDescription: { schema: bool, default: false },
  matchCharacterDescription: { schema: bool, default: false },
  matchCharacterPersonality: { schema: bool, default: false },
  matchCharacterDepthPrompt: { schema: bool, default: false },
  matchScenario: { schema: bool, default: false },
  matchCreatorNotes: { schema: bool, default: false },
  outletName: { schema: str, default: '' },
  group: { schema: str, default: '' },
  groupOverride: { schema: bool, default: false },
  groupWeight: { schema: num, default: 100 },
  scanDepth: { schema: nullableNum, default: null },
  caseSensitive: { schema: nullableBool, default: null },
  matchWholeWords: { schema: nullableBool, default: null },
  useGroupScoring: { schema: nullableBool, default: null },
  automationId: { schema: str, default: '' },
  sticky: { schema: nullableNum, default: null },
  cooldown: { schema: nullableNum, default: null },
  delay: { schema: nullableNum, default: null },
  triggers: { schema: z.array(str), default: [] },
  characterFilter: { schema: characterFilterSchema.optional(), default: undefined },
  displayIndex: { schema: num.optional(), default: undefined },
}

export const ST_KEYS = Object.keys(ST_FIELDS) as (keyof StSettings)[]

export function defaultSt(): StSettings {
  const settings: Record<string, unknown> = {}
  for (const key of ST_KEYS) settings[key] = clone(ST_FIELDS[key].default)
  return settings as unknown as StSettings
}

/** Fill in missing or unusable settings with their defaults, keeping valid values */
export function coerceSt(raw: unknown): StSettings {
  const source = isRecord(raw) ? raw : {}
  const settings: Record<string, unknown> = {}
  for (const key of ST_KEYS) {
    const field = ST_FIELDS[key] as Field<unknown>
    const result = key in source ? field.schema.safeParse(source[key]) : undefined
    settings[key] = result?.success ? result.data : clone(field.default)
  }
  return settings as unknown as StSettings
}
