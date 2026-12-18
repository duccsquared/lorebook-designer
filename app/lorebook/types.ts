export const FORMAT_ID = 'lorebook-designer'
export const FORMAT_VERSION = 1

/** SillyTavern's per-entry character filter. Unknown keys are kept. */
export interface CharacterFilter {
  isExclude: boolean
  names: string[]
  tags: string[]
  [key: string]: unknown
}

/**
 * SillyTavern's own per-entry settings, under SillyTavern's field names.
 * Values keep the types SillyTavern writes (for example `role` and `sticky` can be null).
 */
export interface StSettings {
  selective: boolean
  /** 0 = AND ANY, 1 = NOT ALL, 2 = NOT ANY, 3 = AND ALL */
  selectiveLogic: number
  order: number
  /** 0-7: before/after character, author's note top/bottom, at depth, example messages top/bottom, outlet */
  position: number
  depth: number
  role: number | null
  probability: number | null
  useProbability: boolean
  vectorized: boolean
  addMemo: boolean
  ignoreBudget: boolean
  excludeRecursion: boolean
  preventRecursion: boolean
  delayUntilRecursion: number | boolean
  matchPersonaDescription: boolean
  matchCharacterDescription: boolean
  matchCharacterPersonality: boolean
  matchCharacterDepthPrompt: boolean
  matchScenario: boolean
  matchCreatorNotes: boolean
  outletName: string
  group: string
  groupOverride: boolean
  groupWeight: number
  scanDepth: number | null
  caseSensitive: boolean | null
  matchWholeWords: boolean | null
  useGroupScoring: boolean | null
  automationId: string
  sticky: number | null
  cooldown: number | null
  delay: number | null
  triggers: string[]
  /** Created by SillyTavern on demand, so often absent */
  characterFilter?: CharacterFilter
  displayIndex?: number
}

export interface Entry {
  id: string
  /** SillyTavern's number for the entry. Assigned once and never reused. */
  uid: number
  parentId: string | null
  /** Position among siblings (0, 1, 2, ...) */
  sortIndex: number
  /** SillyTavern calls this "comment" */
  title: string
  /** May contain {{children}} */
  content: string
  summary: string
  /** Hash of the expanded content when the summary was last confirmed up to date */
  summarySourceHash: string | null
  keys: string[]
  secondaryKeys: string[]
  enabled: boolean
  constant: boolean
  tags: string[]
  /** Ids of related entries */
  links: string[]
  templateId: string | null
  st: StSettings
  /** SillyTavern entry fields this app does not model, kept verbatim */
  extra: Record<string, unknown>
  /**
   * SillyTavern fields that were missing (or unusable) in the imported file.
   * They stay missing on export until the value is changed from its default.
   */
  stAbsent: string[]
}

export interface ScanSettings {
  scanDepth?: number
  tokenBudget?: number
  recursive?: boolean
}

export interface Template {
  id: string
  name: string
  description: string
  content: string
  keys: string[]
  st: Partial<StSettings>
}

export interface Lorebook {
  format: typeof FORMAT_ID
  version: number
  id: string
  name: string
  description: string
  createdAt: string
  updatedAt: string
  scanSettings: ScanSettings
  entries: Record<string, Entry>
  /** Next SillyTavern uid to hand out */
  nextUid: number
  templates: Template[]
  /** Top-level fields of an imported SillyTavern file that this app does not model, kept verbatim */
  stFile: { topLevel: Record<string, unknown> }
}
