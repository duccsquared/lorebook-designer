import { z } from 'zod'
import { createEntry, createLorebook } from './factory'
import { buildChildIndex, expandContent, hasPlaceholder } from './hierarchy'
import { normalizeLorebook } from './integrity'
import { templateSchema } from './schema'
import { ST_FIELDS, ST_KEYS, type Field } from './stFields'
import type { Entry, Lorebook, StSettings } from './types'
import { clone, deepEqual, hashString, isRecord, newId } from './util'

/**
 * Where this app keeps what SillyTavern has no place for (tree position, summaries,
 * tags, links, templates). SillyTavern keeps unknown entry fields when it saves, so
 * this survives an edit there; the sample files show it doing so for other fields.
 */
export const APP_DATA_KEY = 'lorebookDesigner'

const entryAppDataSchema = z.looseObject({
  v: z.literal(1),
  parentUid: z.number().nullable(),
  sortIndex: z.number(),
  summary: z.string(),
  summarySourceHash: z.string().nullable(),
  tags: z.array(z.string()),
  links: z.array(z.number()),
  templateId: z.string().nullable(),
  /** The content as written here, with {{children}} unexpanded */
  template: z.string().optional(),
  /** Hash of the expanded content that was exported; tells whether it was edited since */
  expandedHash: z.string().optional(),
})
type EntryAppData = z.infer<typeof entryAppDataSchema>

const bookAppDataSchema = z.looseObject({
  v: z.literal(1),
  templates: z.array(templateSchema),
})

export class ImportError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ImportError'
  }
}

export interface ImportResult {
  book: Lorebook
  warnings: string[]
}

const stringArray = z.array(z.string())

/** SillyTavern keys that map onto this app's own entry properties */
const CORE_KEYS = ['uid', 'comment', 'content', 'key', 'keysecondary', 'constant', 'disable'] as const
const MODELLED_KEYS = new Set<string>([...CORE_KEYS, ...ST_KEYS])

/**
 * Read one field. A missing or unusable value falls back to the default and is noted
 * in `absent`; an unusable value is also kept as it was in `extra`, so nothing is lost.
 */
function readField<T>(
  raw: Record<string, unknown>,
  key: string,
  field: Field<T>,
  absent: string[],
  extra: Record<string, unknown>,
): T {
  if (key in raw) {
    const parsed = field.schema.safeParse(raw[key])
    if (parsed.success) return parsed.data
    extra[key] = raw[key]
  }
  absent.push(key)
  return clone(field.default)
}

const STRING_FIELD: Field<string> = { schema: z.string(), default: '' }
const STRINGS_FIELD: Field<string[]> = { schema: stringArray, default: [] }
const BOOLEAN_FIELD: Field<boolean> = { schema: z.boolean(), default: false }

function validUid(value: unknown): number | null {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : null
}

interface PendingEntry {
  entry: Entry
  app: EntryAppData | null
  displayKey: number
}

/**
 * Turn a SillyTavern World Info file (already parsed from JSON) into a lorebook.
 * Nothing in the file is dropped: fields this app does not model are kept and written
 * back on export.
 */
export function importSillyTavern(json: unknown, options: { name?: string; now?: string } = {}): ImportResult {
  if (!isRecord(json)) throw new ImportError('The file is not a JSON object.')
  const rawEntries = json.entries
  let pairs: [string, unknown][]
  if (Array.isArray(rawEntries)) pairs = rawEntries.map((entry, index) => [String(index), entry])
  else if (isRecord(rawEntries)) pairs = Object.entries(rawEntries)
  else throw new ImportError('This does not look like a SillyTavern lorebook: it has no "entries".')

  const warnings: string[] = []

  // Work out a unique uid for every entry
  const usedUids = new Set<number>()
  const uids: (number | null)[] = pairs.map(([key, raw]) => {
    if (!isRecord(raw)) return null
    const uid = validUid(raw.uid) ?? validUid(Array.isArray(rawEntries) ? raw.id : Number(key)) ?? validUid(Number(key))
    if (uid === null || usedUids.has(uid)) return null
    usedUids.add(uid)
    return uid
  })
  let nextUid = Math.max(-1, ...usedUids) + 1

  const pending: PendingEntry[] = []
  pairs.forEach(([key, raw], position) => {
    if (!isRecord(raw)) {
      warnings.push(`Skipped entry "${key}" because it is not an object.`)
      return
    }
    let uid = uids[position] ?? null
    if (uid === null) {
      uid = nextUid++
      warnings.push(`Entry "${key}" had a missing or repeated uid and was given uid ${uid}.`)
    }

    const absent: string[] = []
    const extra: Record<string, unknown> = {}
    let app: EntryAppData | null = null
    for (const [field, value] of Object.entries(raw)) {
      if (field === APP_DATA_KEY) {
        const parsed = entryAppDataSchema.safeParse(value)
        if (parsed.success) app = parsed.data
        else extra[field] = value
      } else if (!MODELLED_KEYS.has(field)) {
        extra[field] = value
      }
    }

    const st: Record<string, unknown> = {}
    for (const field of ST_KEYS) st[field] = readField(raw, field, ST_FIELDS[field] as Field<unknown>, absent, extra)
    const disable = readField(raw, 'disable', BOOLEAN_FIELD, absent, extra)

    const entry = createEntry({
      id: newId(),
      uid,
      title: readField(raw, 'comment', STRING_FIELD, absent, extra),
      content: readField(raw, 'content', STRING_FIELD, absent, extra),
      keys: readField(raw, 'key', STRINGS_FIELD, absent, extra),
      secondaryKeys: readField(raw, 'keysecondary', STRINGS_FIELD, absent, extra),
      constant: readField(raw, 'constant', BOOLEAN_FIELD, absent, extra),
      enabled: !disable,
      st: st as unknown as StSettings,
    })
    entry.extra = extra
    entry.stAbsent = absent
    const displayIndex = (st as unknown as StSettings).displayIndex
    pending.push({ entry, app, displayKey: displayIndex ?? uid })
  })

  // Default order: SillyTavern's display order, then uid
  pending.sort((a, b) => a.displayKey - b.displayKey || a.entry.uid - b.entry.uid)

  const book = createLorebook(options.now ? { now: options.now } : {})
  const byUid = new Map<number, PendingEntry>()
  pending.forEach((item, position) => {
    item.entry.sortIndex = position
    byUid.set(item.entry.uid, item)
    book.entries[item.entry.id] = item.entry
  })
  book.nextUid = nextUid

  // Restore what an earlier export from this app stored
  for (const item of pending) {
    const { entry, app } = item
    if (!app) continue
    const parent = app.parentUid === null ? undefined : byUid.get(app.parentUid)
    entry.parentId = parent ? parent.entry.id : null
    entry.sortIndex = app.sortIndex
    entry.summary = app.summary
    entry.summarySourceHash = app.summarySourceHash
    entry.tags = app.tags
    entry.templateId = app.templateId
    entry.links = app.links.flatMap((uid) => {
      const target = byUid.get(uid)
      return target ? [target.entry.id] : []
    })
    // If the text was changed in SillyTavern since the export, that change wins
    if (app.template !== undefined && app.expandedHash === hashString(entry.content)) entry.content = app.template
  }

  // Top-level fields
  const topLevel: Record<string, unknown> = { ...json }
  delete topLevel.entries
  if (typeof json.name === 'string' && json.name.trim()) {
    book.name = json.name
    delete topLevel.name
  } else {
    book.name = options.name?.trim() || 'Imported lorebook'
  }
  if (typeof json.description === 'string') {
    book.description = json.description
    delete topLevel.description
  }
  if (typeof json.scan_depth === 'number') {
    book.scanSettings.scanDepth = json.scan_depth
    delete topLevel.scan_depth
  }
  if (typeof json.token_budget === 'number') {
    book.scanSettings.tokenBudget = json.token_budget
    delete topLevel.token_budget
  }
  if (typeof json.recursive_scanning === 'boolean') {
    book.scanSettings.recursive = json.recursive_scanning
    delete topLevel.recursive_scanning
  }
  if (APP_DATA_KEY in json) {
    const parsed = bookAppDataSchema.safeParse(json[APP_DATA_KEY])
    if (parsed.success) {
      book.templates = parsed.data.templates
      delete topLevel[APP_DATA_KEY]
    } else {
      warnings.push('Ignored this app\u2019s own data in the file because it was damaged.')
    }
  }
  book.stFile.topLevel = topLevel

  const normalized = normalizeLorebook(book)
  return { book: normalized.book, warnings: [...warnings, ...normalized.warnings] }
}

export interface ExportOptions {
  /** Store tree position, summaries, tags and links in the file so a later import can restore them */
  embedAppData?: boolean
}

function emit(out: Record<string, unknown>, key: string, value: unknown, fallback: unknown, absent: Set<string>): void {
  if (value === undefined) return
  if (absent.has(key) && deepEqual(value, fallback)) return
  out[key] = clone(value)
}

function hasAppData(entry: Entry): boolean {
  return (
    entry.parentId !== null ||
    entry.summary !== '' ||
    entry.summarySourceHash !== null ||
    entry.tags.length > 0 ||
    entry.links.length > 0 ||
    entry.templateId !== null ||
    hasPlaceholder(entry.content)
  )
}

/**
 * Turn a lorebook into a SillyTavern World Info object (ready for JSON.stringify).
 * The tree is flattened and {{children}} is filled in from child summaries.
 */
export function exportSillyTavern(book: Lorebook, options: ExportOptions = {}): Record<string, unknown> {
  const embed = options.embedAppData ?? true
  const index = buildChildIndex(book)
  const entries: Record<string, unknown> = {}

  for (const entry of Object.values(book.entries).sort((a, b) => a.uid - b.uid)) {
    const out: Record<string, unknown> = clone(entry.extra)
    const absent = new Set(entry.stAbsent)
    const expanded = expandContent(book, entry, index)

    out.uid = entry.uid
    emit(out, 'comment', entry.title, '', absent)
    emit(out, 'content', expanded, '', absent)
    emit(out, 'key', entry.keys, [], absent)
    emit(out, 'keysecondary', entry.secondaryKeys, [], absent)
    emit(out, 'constant', entry.constant, false, absent)
    emit(out, 'disable', !entry.enabled, false, absent)
    for (const key of ST_KEYS) emit(out, key, entry.st[key], ST_FIELDS[key].default, absent)

    if (embed && hasAppData(entry)) {
      const parent = entry.parentId === null ? null : book.entries[entry.parentId]
      const app: EntryAppData = {
        v: 1,
        parentUid: parent ? parent.uid : null,
        sortIndex: entry.sortIndex,
        summary: entry.summary,
        summarySourceHash: entry.summarySourceHash,
        tags: [...entry.tags],
        links: entry.links.flatMap((id) => {
          const target = book.entries[id]
          return target ? [target.uid] : []
        }),
        templateId: entry.templateId,
      }
      if (hasPlaceholder(entry.content)) {
        app.template = entry.content
        app.expandedHash = hashString(expanded)
      }
      out[APP_DATA_KEY] = app
    }
    entries[String(entry.uid)] = out
  }

  const result: Record<string, unknown> = clone(book.stFile.topLevel)
  result.name = book.name
  result.description = book.description
  if (book.scanSettings.scanDepth !== undefined) result.scan_depth = book.scanSettings.scanDepth
  if (book.scanSettings.tokenBudget !== undefined) result.token_budget = book.scanSettings.tokenBudget
  if (book.scanSettings.recursive !== undefined) result.recursive_scanning = book.scanSettings.recursive
  if (embed && book.templates.length > 0) result[APP_DATA_KEY] = { v: 1, templates: clone(book.templates) }
  result.entries = entries
  return result
}
