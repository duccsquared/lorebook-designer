import type { NewEntry } from './operations'
import type { Entry, Lorebook, Template } from './types'
import { newId } from './util'

export const BUILTIN_PREFIX = 'builtin:'

export const BUILTIN_TEMPLATES: Template[] = [
  {
    id: 'builtin:character',
    name: 'Character',
    description: 'A person: look, manner and history.',
    content: [
      'Name: ',
      'Age: ',
      'Role: ',
      'Appearance: ',
      'Personality: ',
      'Background: ',
      'Relationships: ',
    ].join('\n'),
    keys: [],
    st: {},
  },
  {
    id: 'builtin:location',
    name: 'Location',
    description: 'A country, city, building or other place.',
    content: ['Name: ', 'Type: ', 'Description: ', 'Notable features: ', 'Inhabitants: ', 'History: '].join('\n'),
    keys: [],
    st: {},
  },
  {
    id: 'builtin:faction',
    name: 'Faction',
    description: 'An organization, group or people.',
    content: ['Name: ', 'Purpose: ', 'Leaders: ', 'Members: ', 'Base: ', 'Allies and enemies: ', 'History: '].join('\n'),
    keys: [],
    st: {},
  },
  {
    id: 'builtin:item',
    name: 'Item',
    description: 'An object, artifact or piece of technology.',
    content: ['Name: ', 'Type: ', 'Appearance: ', 'Properties: ', 'Origin: ', 'Current owner: '].join('\n'),
    keys: [],
    st: {},
  },
]

export function isBuiltinTemplate(id: string): boolean {
  return id.startsWith(BUILTIN_PREFIX)
}

export const BUILTIN_TEMPLATE_IDS = new Set(BUILTIN_TEMPLATES.map((template) => template.id))

/** Built-in templates first, then the lorebook's own */
export function allTemplates(book: Lorebook): Template[] {
  return [...BUILTIN_TEMPLATES, ...book.templates]
}

export function findTemplate(book: Lorebook, id: string | null): Template | undefined {
  return id === null ? undefined : allTemplates(book).find((template) => template.id === id)
}

/** The fields of a new entry made from a template */
export function newEntryFromTemplate(template: Template): NewEntry {
  return {
    title: `New ${template.name.toLowerCase()}`,
    content: template.content,
    keys: [...template.keys],
    templateId: template.id,
    st: { ...template.st },
  }
}

/** A template that copies an existing entry's text and SillyTavern settings (not its keywords) */
export function templateFromEntry(entry: Entry, name: string, description = ''): Template {
  const { displayIndex: _displayIndex, characterFilter: _characterFilter, ...st } = entry.st
  return {
    id: newId(),
    name: name.trim(),
    description: description.trim(),
    content: entry.content,
    keys: [],
    st,
  }
}
