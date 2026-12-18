import { defaultSt } from './stFields'
import { FORMAT_ID, FORMAT_VERSION, type Entry, type Lorebook, type StSettings } from './types'
import { newId } from './util'

export interface EntryInit {
  id?: string
  uid: number
  parentId?: string | null
  sortIndex?: number
  title?: string
  content?: string
  summary?: string
  summarySourceHash?: string | null
  keys?: string[]
  secondaryKeys?: string[]
  enabled?: boolean
  constant?: boolean
  tags?: string[]
  links?: string[]
  templateId?: string | null
  st?: Partial<StSettings>
}

export function createEntry(init: EntryInit): Entry {
  return {
    id: init.id ?? newId(),
    uid: init.uid,
    parentId: init.parentId ?? null,
    sortIndex: init.sortIndex ?? 0,
    title: init.title ?? '',
    content: init.content ?? '',
    summary: init.summary ?? '',
    summarySourceHash: init.summarySourceHash ?? null,
    keys: [...(init.keys ?? [])],
    secondaryKeys: [...(init.secondaryKeys ?? [])],
    enabled: init.enabled ?? true,
    constant: init.constant ?? false,
    tags: [...(init.tags ?? [])],
    links: [...(init.links ?? [])],
    templateId: init.templateId ?? null,
    st: { ...defaultSt(), ...init.st },
    extra: {},
    stAbsent: [],
  }
}

export interface LorebookInit {
  id?: string
  name?: string
  description?: string
  now?: string
}

export function createLorebook(init: LorebookInit = {}): Lorebook {
  const now = init.now ?? new Date().toISOString()
  return {
    format: FORMAT_ID,
    version: FORMAT_VERSION,
    id: init.id ?? newId(),
    name: init.name ?? 'Untitled lorebook',
    description: init.description ?? '',
    createdAt: now,
    updatedAt: now,
    scanSettings: {},
    entries: {},
    nextUid: 1,
    templates: [],
    stFile: { topLevel: {} },
  }
}
