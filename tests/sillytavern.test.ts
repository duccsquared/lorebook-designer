import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { createEntry, createLorebook } from '~/lorebook/factory'
import { applyOperations, type Operation } from '~/lorebook/operations'
import { APP_DATA_KEY, exportSillyTavern, importSillyTavern } from '~/lorebook/sillytavern'
import type { Entry, Lorebook } from '~/lorebook/types'

const sample = (name: string): Record<string, any> =>
  JSON.parse(readFileSync(new URL(`../sample/${name}`, import.meta.url), 'utf8'))

const byTitle = (book: Lorebook, title: string): Entry => {
  const entry = Object.values(book.entries).find((e) => e.title === title)
  if (!entry) throw new Error(`No entry titled ${title}`)
  return entry
}

describe.each(['adolion_test.json', 'arcanthea.json'])('round trip of %s', (file) => {
  it('exports exactly what was imported', () => {
    const raw = sample(file)
    const { book, warnings } = importSillyTavern(raw)
    expect(warnings).toEqual([])
    expect(exportSillyTavern(book)).toEqual(raw)
  })

  it('survives being saved as JSON text', () => {
    const raw = sample(file)
    const text = JSON.stringify(exportSillyTavern(importSillyTavern(raw).book))
    expect(JSON.parse(text)).toEqual(raw)
  })

  it('does not add app data to untouched entries', () => {
    const exported = exportSillyTavern(importSillyTavern(sample(file)).book)
    const entries = Object.values(exported.entries as Record<string, Record<string, unknown>>)
    expect(entries.some((e) => APP_DATA_KEY in e)).toBe(false)
    expect(APP_DATA_KEY in exported).toBe(false)
  })
})

describe('reading the samples', () => {
  const { book } = importSillyTavern(sample('adolion_test.json'))

  it('reads the top-level settings', () => {
    expect(book.name).toBe('The Fantasy World of Adolion')
    expect(book.scanSettings).toEqual({ scanDepth: 4, tokenBudget: 512, recursive: false })
    expect(Object.keys(book.entries)).toHaveLength(9)
    expect(book.nextUid).toBe(102)
  })

  it("treats SillyTavern's own fields as the truth, not the stale card-style copies", () => {
    const celeste = byTitle(book, 'Celeste')
    expect(celeste.enabled).toBe(false) // disable: true, even though the stale copy says enabled: true
    expect(celeste.extra.enabled).toBe(true) // stale copy kept untouched
    expect(celeste.st.order).toBe(50)
    expect(celeste.extra.insertion_order).toBe(100)

    const fleshwarp = byTitle(book, 'Fleshwarp')
    expect(fleshwarp.keys).toEqual(['Fleshwarp', 'fleshman'])
    expect(fleshwarp.extra.keys).toEqual(['Fleshwarp'])
  })

  it('keeps per-entry settings with their SillyTavern types', () => {
    const princess = byTitle(book, 'Crown Princess Haley Davolan')
    expect(princess.constant).toBe(true)
    expect(princess.secondaryKeys).toEqual(['filter1', 'filter2'])
    expect(princess.st.triggers).toHaveLength(6)
    expect(princess.st.matchWholeWords).toBe(true)
    expect(byTitle(book, 'Bloodsworn').st.delayUntilRecursion).toBe(0)
    expect(byTitle(book, 'Airship').st.delayUntilRecursion).toBe(false)
    expect(byTitle(book, 'Yuna').st.role).toBe(0)
    expect(byTitle(book, 'Adolion').st.role).toBeNull()
  })

  it('remembers fields that were missing so they stay missing', () => {
    // In the Arcanthea sample, only the entry "Slavery" has no characterFilter
    const raw = sample('arcanthea.json')
    const { book: arcanthea } = importSillyTavern(raw)
    const slavery = byTitle(arcanthea, 'Slavery')
    expect(slavery.stAbsent).toContain('characterFilter')
    expect(slavery.st.characterFilter).toBeUndefined()
    const exported = exportSillyTavern(arcanthea).entries as Record<string, Record<string, unknown>>
    expect('characterFilter' in (exported['18'] as object)).toBe(false)
  })

  it('shows the file as a flat list', () => {
    expect(Object.values(book.entries).every((e) => e.parentId === null)).toBe(true)
    const order = Object.values(book.entries)
      .sort((a, b) => a.sortIndex - b.sortIndex)
      .map((e) => e.sortIndex)
    expect(order).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8])
  })
})

describe('editing then exporting', () => {
  it('changes only what was edited', () => {
    const raw = sample('adolion_test.json')
    const { book } = importSillyTavern(raw)
    const airship = byTitle(book, 'Airship')
    const { book: edited } = applyOperations(book, [
      { type: 'update', id: airship.id, patch: { title: 'Airships', keys: ['Airship'], st: { order: 77 } } },
    ])
    const exported = exportSillyTavern(edited) as Record<string, any>

    const expected = structuredClone(raw)
    expected.entries['96'].comment = 'Airships'
    expected.entries['96'].key = ['Airship']
    expected.entries['96'].order = 77
    expect(exported).toEqual(expected)
  })

  it('writes a setting that was missing once it is given a value', () => {
    const { book } = importSillyTavern(sample('arcanthea.json'))
    const slavery = byTitle(book, 'Slavery')
    const characterFilter = { isExclude: true, names: ['Someone'], tags: [] }
    const { book: edited } = applyOperations(book, [
      { type: 'update', id: slavery.id, patch: { st: { characterFilter } } },
    ])
    const exported = exportSillyTavern(edited).entries as Record<string, Record<string, unknown>>
    expect(exported['18']?.characterFilter).toEqual(characterFilter)
  })
})

describe('unusual files', () => {
  it('keeps a value of the wrong type instead of losing it', () => {
    const raw = { entries: { '0': { uid: 0, key: ['a'], content: 'x', probability: 'often', mystery: { a: 1 } } } }
    const { book } = importSillyTavern(raw)
    const entry = Object.values(book.entries)[0] as Entry
    expect(entry.st.probability).toBe(100)
    expect(entry.extra.probability).toBe('often')
    const out = exportSillyTavern(book).entries as Record<string, Record<string, unknown>>
    expect(out['0']).toEqual({ uid: 0, key: ['a'], content: 'x', probability: 'often', mystery: { a: 1 } })
  })

  it('exports a minimal file without inventing fields on its entries', () => {
    const raw = { entries: { '3': { uid: 3, key: ['a'], content: 'x' } } }
    const out = exportSillyTavern(importSillyTavern(raw, { name: 'mine.json' }).book)
    expect(out.entries).toEqual(raw.entries)
    expect(out.name).toBe('mine.json')
  })

  it('accepts entries given as a list and fixes repeated uids', () => {
    const raw = { entries: [{ uid: 5, key: ['a'] }, { uid: 5, key: ['b'] }, { key: ['c'] }] }
    const { book, warnings } = importSillyTavern(raw)
    const uids = Object.values(book.entries).map((e) => e.uid)
    expect(new Set(uids).size).toBe(3)
    expect(warnings.length).toBeGreaterThan(0)
  })

  it('rejects files that are not lorebooks', () => {
    expect(() => importSillyTavern([])).toThrow(/JSON object/)
    expect(() => importSillyTavern({ nothing: true })).toThrow(/no "entries"/)
  })
})

describe('hierarchy in a SillyTavern file', () => {
  function build(): Lorebook {
    const empty = createLorebook({ name: 'World' })
    const ops: Operation[] = [
      { type: 'create', entry: { id: 'country', title: 'Valdor', content: 'A cold country.\n\nCities:\n{{children}}', summary: 'A cold northern country', keys: ['Valdor'] }, parentId: null },
      { type: 'create', entry: { id: 'city1', title: 'Hollowmere', content: 'A port city.', summary: 'Port city on the coast', tags: ['city'], keys: ['Hollowmere'] }, parentId: 'country' },
      { type: 'create', entry: { id: 'city2', title: 'Ashgard', content: 'A fortress city.', summary: 'Mountain fortress', keys: ['Ashgard'], links: ['city1'] }, parentId: 'country' },
      { type: 'create', entry: { id: 'other', title: 'Magic', content: 'Rules of magic.' }, parentId: null },
    ]
    return applyOperations(empty, ops).book
  }

  it('fills {{children}} from child summaries when exporting', () => {
    const exported = exportSillyTavern(build()).entries as Record<string, Record<string, any>>
    const country = Object.values(exported).find((e) => e.comment === 'Valdor')
    expect(country?.content).toBe(
      'A cold country.\n\nCities:\n- Hollowmere: Port city on the coast\n- Ashgard: Mountain fortress',
    )
  })

  it('restores the tree, summaries, tags, links and the unexpanded text on re-import', () => {
    const original = build()
    const text = JSON.stringify(exportSillyTavern(original))
    const { book, warnings } = importSillyTavern(JSON.parse(text))
    expect(warnings).toEqual([])

    const country = byTitle(book, 'Valdor')
    const hollowmere = byTitle(book, 'Hollowmere')
    const ashgard = byTitle(book, 'Ashgard')
    expect(country.parentId).toBeNull()
    expect(hollowmere.parentId).toBe(country.id)
    expect(ashgard.parentId).toBe(country.id)
    expect([hollowmere.sortIndex, ashgard.sortIndex]).toEqual([0, 1])
    expect(country.content).toBe('A cold country.\n\nCities:\n{{children}}')
    expect(hollowmere.summary).toBe('Port city on the coast')
    expect(hollowmere.tags).toEqual(['city'])
    expect(ashgard.links).toEqual([hollowmere.id])
    expect(byTitle(book, 'Magic').parentId).toBeNull()
    expect(exportSillyTavern(book)).toEqual(JSON.parse(text))
  })

  it('keeps edits made to the text in SillyTavern', () => {
    const exported = JSON.parse(JSON.stringify(exportSillyTavern(build())))
    const country = Object.values(exported.entries as Record<string, Record<string, any>>).find((e) => e.comment === 'Valdor')
    if (!country) throw new Error('missing')
    country.content = 'Rewritten in SillyTavern.'
    const { book } = importSillyTavern(exported)
    expect(byTitle(book, 'Valdor').content).toBe('Rewritten in SillyTavern.')
    expect(byTitle(book, 'Hollowmere').parentId).toBe(byTitle(book, 'Valdor').id)
  })

  it('can leave the app data out for a clean file', () => {
    const exported = exportSillyTavern(build(), { embedAppData: false })
    const entries = Object.values(exported.entries as Record<string, Record<string, unknown>>)
    expect(entries.some((e) => APP_DATA_KEY in e)).toBe(false)
  })

  it('puts new entries at the end with the SillyTavern defaults', () => {
    const entry = createEntry({ uid: 1, title: 'New' })
    expect(entry.st.order).toBe(100)
    expect(entry.st.selective).toBe(true)
    expect(entry.enabled).toBe(true)
  })
})
