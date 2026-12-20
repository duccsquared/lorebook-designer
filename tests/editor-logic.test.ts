import { describe, expect, it } from 'vitest'
import { addChildrenPlaceholderPatch, createEntryOperation, duplicateEntryOperation, linkedFrom, pathLabel } from '~/lorebook/commands'
import { createLorebook } from '~/lorebook/factory'
import { normalizeLorebook } from '~/lorebook/integrity'
import { applyOperations, type Operation } from '~/lorebook/operations'
import { NO_FILTERS, allTags, searchEntries } from '~/lorebook/search'
import { markSummaryFreshPatch, summaryEditPatch, summaryStatus, summaryStatuses } from '~/lorebook/summary'
import { BUILTIN_TEMPLATES, allTemplates, findTemplate, newEntryFromTemplate, templateFromEntry } from '~/lorebook/templates'
import { dropToOperation, flattenTree, parentIds, withAncestorsExpanded } from '~/lorebook/tree'
import type { Lorebook } from '~/lorebook/types'

function make(ops: Operation[]): Lorebook {
  return applyOperations(createLorebook({ name: 'Test' }), ops).book
}

// World > (Valdor > (Hollowmere, Ashgard)), Magic
const world = make([
  { type: 'create', entry: { id: 'valdor', title: 'Valdor', content: 'Cold country.\n{{children}}', keys: ['Valdor'], tags: ['country'] }, parentId: null },
  { type: 'create', entry: { id: 'holl', title: 'Hollowmere', content: 'A port city.', summary: 'Port city', keys: ['Hollowmere'], tags: ['city'] }, parentId: 'valdor' },
  { type: 'create', entry: { id: 'ash', title: 'Ashgard', content: 'A fortress.', keys: [], links: ['holl'] }, parentId: 'valdor' },
  { type: 'create', entry: { id: 'magic', title: 'Magic', content: 'Rules of magic.', constant: true, enabled: false }, parentId: null },
])

describe('flattenTree', () => {
  it('shows only the top level when nothing is expanded', () => {
    const rows = flattenTree(world, new Set())
    expect(rows.map((r) => r.entry.id)).toEqual(['valdor', 'magic'])
    expect(rows[0]).toMatchObject({ hasChildren: true, childCount: 2, expanded: false, depth: 0, position: 1, siblingCount: 2 })
  })

  it('lists children under an open parent', () => {
    const rows = flattenTree(world, new Set(['valdor']))
    expect(rows.map((r) => [r.entry.id, r.depth])).toEqual([['valdor', 0], ['holl', 1], ['ash', 1], ['magic', 0]])
  })

  it('opens every parent of a match when filtering', () => {
    const rows = flattenTree(world, new Set(), new Set(['valdor', 'ash']))
    expect(rows.map((r) => r.entry.id)).toEqual(['valdor', 'ash'])
    expect(rows[0]).toMatchObject({ childCount: 1, expanded: true })
  })

  it('finds parents and opens the way to an entry', () => {
    expect([...parentIds(world)]).toEqual(['valdor'])
    expect([...withAncestorsExpanded(world, 'ash', new Set())]).toEqual(['valdor'])
  })
})

describe('dropToOperation', () => {
  it('drops inside an entry at the end', () => {
    expect(dropToOperation(world, 'magic', 'valdor', 'inside')).toEqual({ type: 'move', id: 'magic', parentId: 'valdor' })
  })

  it('drops before and after, allowing for the dragged entry leaving its place', () => {
    expect(dropToOperation(world, 'ash', 'holl', 'before')).toEqual({ type: 'move', id: 'ash', parentId: 'valdor', index: 0 })
    expect(dropToOperation(world, 'holl', 'ash', 'after')).toEqual({ type: 'move', id: 'holl', parentId: 'valdor', index: 1 })
    expect(dropToOperation(world, 'magic', 'holl', 'after')).toEqual({ type: 'move', id: 'magic', parentId: 'valdor', index: 1 })
  })

  it('turns the empty area into "end of the top level"', () => {
    expect(dropToOperation(world, 'holl', null, 'inside')).toEqual({ type: 'move', id: 'holl', parentId: null })
  })

  it('returns nothing for drops that change nothing or are not allowed', () => {
    expect(dropToOperation(world, 'holl', 'ash', 'before')).toBeNull() // already just before it
    expect(dropToOperation(world, 'magic', null, 'inside')).toBeNull() // already last at the top level
    expect(dropToOperation(world, 'valdor', 'ash', 'inside')).toBeNull() // into its own child
    expect(dropToOperation(world, 'valdor', 'holl', 'before')).toBeNull()
    expect(dropToOperation(world, 'valdor', 'valdor', 'inside')).toBeNull()
  })

  it('produces operations that apply cleanly', () => {
    const op = dropToOperation(world, 'ash', 'holl', 'before') as Operation
    const { book } = applyOperations(world, [op])
    expect(flattenTree(book, new Set(['valdor'])).map((r) => r.entry.id)).toEqual(['valdor', 'ash', 'holl', 'magic'])
  })
})

describe('searchEntries', () => {
  it('returns null when nothing is searched', () => {
    expect(searchEntries(world, NO_FILTERS)).toBeNull()
  })

  it('matches every word anywhere in the entry, ignoring case', () => {
    const result = searchEntries(world, { ...NO_FILTERS, query: 'PORT city' })
    expect([...result!.matches]).toEqual(['holl'])
    expect([...result!.visible].sort()).toEqual(['holl', 'valdor'])
  })

  it('searches keywords, tags and summaries', () => {
    expect([...searchEntries(world, { ...NO_FILTERS, query: 'hollowmere' })!.matches]).toEqual(['holl'])
    expect([...searchEntries(world, { ...NO_FILTERS, query: 'country' })!.matches]).toEqual(['valdor'])
  })

  it('applies filters together', () => {
    expect([...searchEntries(world, { ...NO_FILTERS, constant: true })!.matches]).toEqual(['magic'])
    expect([...searchEntries(world, { ...NO_FILTERS, disabled: true })!.matches]).toEqual(['magic'])
    expect([...searchEntries(world, { ...NO_FILTERS, noKeywords: true })!.matches]).toEqual(['ash'])
    expect([...searchEntries(world, { ...NO_FILTERS, tag: 'city' })!.matches]).toEqual(['holl'])
    expect(searchEntries(world, { ...NO_FILTERS, constant: true, query: 'valdor' })!.matches.size).toBe(0)
  })

  it('lists the tags in use', () => {
    expect(allTags(world)).toEqual(['city', 'country'])
  })
})

describe('summaries', () => {
  it('has no status without a summary', () => {
    expect(summaryStatus(world, world.entries.ash!)).toBe('none')
  })

  it('is fresh when written through the editor and stale after the text changes', () => {
    const holl = world.entries.holl!
    const written = applyOperations(world, [{ type: 'update', id: 'holl', patch: summaryEditPatch(world, holl, 'A harbour town') }]).book
    expect(summaryStatus(written, written.entries.holl!)).toBe('fresh')

    const edited = applyOperations(written, [{ type: 'update', id: 'holl', patch: { content: 'A busy port city.' } }]).book
    expect(summaryStatus(edited, edited.entries.holl!)).toBe('stale')

    const confirmed = applyOperations(edited, [
      { type: 'update', id: 'holl', patch: markSummaryFreshPatch(edited, edited.entries.holl!) },
    ]).book
    expect(summaryStatus(confirmed, confirmed.entries.holl!)).toBe('fresh')
  })

  it('treats a summary nobody confirmed as stale', () => {
    expect(summaryStatus(world, world.entries.holl!)).toBe('stale')
  })

  it('makes a parent stale when a child summary it includes changes', () => {
    const valdor = world.entries.valdor!
    const confirmed = applyOperations(world, [
      { type: 'update', id: 'valdor', patch: { summary: 'Northern land', ...markSummaryFreshPatch(world, valdor) } },
    ]).book
    expect(summaryStatus(confirmed, confirmed.entries.valdor!)).toBe('fresh')
    const changed = applyOperations(confirmed, [
      { type: 'update', id: 'holl', patch: { summary: 'A different summary' } },
    ]).book
    expect(summaryStatuses(changed).get('valdor')).toBe('stale')
  })

  it('shows stale summaries through the filter', () => {
    expect([...searchEntries(world, { ...NO_FILTERS, staleSummary: true })!.matches]).toEqual(['holl'])
  })
})

describe('templates', () => {
  it('offers the built-in templates first, then the lorebook\u2019s own', () => {
    const own = templateFromEntry(world.entries.holl!, 'City', 'A port')
    const book = applyOperations(world, [{ type: 'updateBook', patch: { templates: [own] } }]).book
    const names = allTemplates(book).map((t) => t.name)
    expect(names).toEqual([...BUILTIN_TEMPLATES.map((t) => t.name), 'City'])
    expect(findTemplate(book, own.id)).toEqual(own)
  })

  it('makes a new entry from a template', () => {
    const template = BUILTIN_TEMPLATES[0]!
    const { operation, id } = createEntryOperation(null, newEntryFromTemplate(template))
    const { book } = applyOperations(world, [operation])
    const entry = book.entries[id]!
    expect(entry.title).toBe('New character')
    expect(entry.content).toBe(template.content)
    expect(entry.templateId).toBe('builtin:character')
  })

  it('copies text and settings but not keywords into a saved template', () => {
    const source = applyOperations(world, [{ type: 'update', id: 'holl', patch: { st: { order: 42 } } }]).book.entries.holl!
    const template = templateFromEntry(source, '  City  ')
    expect(template.name).toBe('City')
    expect(template.keys).toEqual([])
    expect(template.st.order).toBe(42)
    expect('displayIndex' in template.st).toBe(false)
  })

  it('keeps an entry\u2019s built-in template when a lorebook is loaded', () => {
    const { operation, id } = createEntryOperation(null, newEntryFromTemplate(BUILTIN_TEMPLATES[1]!))
    const book = applyOperations(world, [operation]).book
    expect(normalizeLorebook(book).book.entries[id]!.templateId).toBe('builtin:location')
  })
})

describe('commands', () => {
  it('duplicates an entry right after the original', () => {
    const result = duplicateEntryOperation(world, 'holl')!
    const { book } = applyOperations(world, [result.operation])
    expect(book.entries[result.id]!.title).toBe('Hollowmere (copy)')
    expect(book.entries[result.id]!.keys).toEqual(['Hollowmere'])
    expect(flattenTree(book, new Set(['valdor'])).map((r) => r.entry.id)).toEqual(['valdor', 'holl', result.id, 'ash', 'magic'])
  })

  it('adds {{children}} once', () => {
    const magic = world.entries.magic!
    expect(addChildrenPlaceholderPatch(magic)).toEqual({ content: 'Rules of magic.\n\n{{children}}' })
    expect(addChildrenPlaceholderPatch(world.entries.valdor!)).toBeNull()
    expect(addChildrenPlaceholderPatch({ ...magic, content: '' })).toEqual({ content: '{{children}}' })
  })

  it('describes where an entry sits and what links to it', () => {
    expect(pathLabel(world, world.entries.ash!)).toBe('Valdor \u203a Ashgard')
    expect(linkedFrom(world, 'holl').map((e) => e.id)).toEqual(['ash'])
  })
})
