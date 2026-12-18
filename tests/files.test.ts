import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { createLorebook } from '~/lorebook/factory'
import { ImportError, parseLorebookFile, parseNativeLorebook, serializeNative, serializeSillyTavern } from '~/lorebook/files'
import { normalizeLorebook } from '~/lorebook/integrity'
import { applyOperations } from '~/lorebook/operations'
import { importSillyTavern } from '~/lorebook/sillytavern'

const sampleText = (name: string) => readFileSync(new URL(`../sample/${name}`, import.meta.url), 'utf8')

describe.each(['adolion_test.json', 'arcanthea.json'])('native format with %s', (file) => {
  it('saves and loads without changing anything', () => {
    const { book } = importSillyTavern(JSON.parse(sampleText(file)))
    const loaded = parseNativeLorebook(JSON.parse(serializeNative(book)))
    expect(loaded.warnings).toEqual([])
    expect(loaded.book).toEqual(book)
  })

  it('still exports the original SillyTavern file after a trip through the native format', () => {
    const raw = JSON.parse(sampleText(file))
    const { book } = importSillyTavern(raw)
    const loaded = parseNativeLorebook(JSON.parse(serializeNative(book))).book
    expect(JSON.parse(serializeSillyTavern(loaded))).toEqual(raw)
  })
})

describe('parseLorebookFile', () => {
  it('recognises both formats', () => {
    const st = parseLorebookFile(sampleText('adolion_test.json'), 'adolion_test.json')
    expect(st.kind).toBe('sillytavern')
    const native = parseLorebookFile(serializeNative(st.book), 'x.lorebook.json')
    expect(native.kind).toBe('native')
    expect(native.book.id).toBe(st.book.id)
  })

  it('names a SillyTavern file without a name after the file', () => {
    const parsed = parseLorebookFile('{"entries":{}}', 'My World.lorebook.json')
    expect(parsed.book.name).toBe('My World')
  })

  it('explains what is wrong with a bad file', () => {
    expect(() => parseLorebookFile('not json')).toThrow(/not valid JSON/)
    expect(() => parseLorebookFile('{"hello":1}')).toThrow(ImportError)
    expect(() => parseLorebookFile('{"format":"lorebook-designer","version":1}')).toThrow(/not a valid lorebook/)
  })

  it('refuses a file from a newer version', () => {
    const book = JSON.parse(serializeNative(createLorebook()))
    book.version = 99
    expect(() => parseNativeLorebook(book)).toThrow(/newer version/)
  })
})

describe('normalizeLorebook', () => {
  it('repairs missing parents, loops and dangling links', () => {
    const { book } = applyOperations(createLorebook(), [
      { type: 'create', entry: { id: 'a', title: 'A' }, parentId: null },
      { type: 'create', entry: { id: 'b', title: 'B' }, parentId: 'a' },
      { type: 'create', entry: { id: 'c', title: 'C' }, parentId: null },
    ])
    const damaged = structuredClone(book)
    damaged.entries.a!.parentId = 'b' // loop: a under b under a
    damaged.entries.c!.parentId = 'ghost'
    damaged.entries.c!.links = ['ghost', 'a']
    const { book: fixed, warnings } = normalizeLorebook(damaged)
    expect(warnings.length).toBe(3)
    expect(fixed.entries.c?.parentId).toBeNull()
    expect(fixed.entries.c?.links).toEqual(['a'])
    const parents = [fixed.entries.a?.parentId, fixed.entries.b?.parentId]
    expect(parents.filter((p) => p === null)).toHaveLength(1)
  })

  it('gives repeated uids a new number and keeps nextUid ahead', () => {
    const { book } = applyOperations(createLorebook(), [
      { type: 'create', entry: { id: 'a', title: 'A' }, parentId: null },
      { type: 'create', entry: { id: 'b', title: 'B' }, parentId: null },
    ])
    const damaged = structuredClone(book)
    damaged.entries.b!.uid = damaged.entries.a!.uid
    damaged.nextUid = 1
    const { book: fixed } = normalizeLorebook(damaged)
    const uids = Object.values(fixed.entries).map((e) => e.uid)
    expect(new Set(uids).size).toBe(2)
    expect(fixed.nextUid).toBeGreaterThan(Math.max(...uids))
  })
})
