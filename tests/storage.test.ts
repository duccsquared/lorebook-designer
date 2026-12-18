import 'fake-indexeddb/auto'
import { readFileSync } from 'node:fs'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createLorebook } from '~/lorebook/factory'
import { exportSillyTavern, importSillyTavern } from '~/lorebook/sillytavern'
import { closeDatabase, deleteBook, listBooks, loadBook, markExported, saveBook } from '~/storage/db'
import { safeFilename } from '~/storage/files'
import { useLorebookStore } from '~/stores/lorebook'

const sample = (name: string) => JSON.parse(readFileSync(new URL(`../sample/${name}`, import.meta.url), 'utf8'))

async function clearDatabase() {
  for (const summary of await listBooks()) await deleteBook(summary.id)
}

beforeEach(async () => {
  setActivePinia(createPinia())
  await clearDatabase()
})

afterEach(async () => {
  await closeDatabase()
})

describe('browser storage', () => {
  it('saves a real lorebook and loads it back unchanged', async () => {
    const raw = sample('arcanthea.json')
    const { book } = importSillyTavern(raw)
    await saveBook(book)
    const loaded = await loadBook(book.id)
    expect(loaded).toEqual(book)
    expect(exportSillyTavern(loaded!)).toEqual(raw)
  })

  it('lists lorebooks newest first with their entry counts', async () => {
    await saveBook(createLorebook({ name: 'Old', now: '2026-01-01T00:00:00.000Z' }))
    const { book } = importSillyTavern(sample('adolion_test.json'))
    await saveBook(book)
    const list = await listBooks()
    expect(list.map((b) => b.name)).toEqual(['The Fantasy World of Adolion', 'Old'])
    expect(list[0]?.entryCount).toBe(9)
    expect(list[0]?.exportedAt).toBeNull()
  })

  it('remembers when a lorebook was exported, across later saves', async () => {
    const book = createLorebook({ name: 'Book' })
    await saveBook(book)
    await markExported(book.id, '2026-12-19T10:00:00.000Z')
    await saveBook({ ...book, name: 'Renamed' })
    const [summary] = await listBooks()
    expect(summary?.name).toBe('Renamed')
    expect(summary?.exportedAt).toBe('2026-12-19T10:00:00.000Z')
  })

  it('deletes a lorebook completely', async () => {
    const book = createLorebook()
    await saveBook(book)
    await deleteBook(book.id)
    expect(await loadBook(book.id)).toBeNull()
    expect(await listBooks()).toEqual([])
  })
})

describe('lorebook store', () => {
  it('autosaves changes and keeps undo history', async () => {
    const store = useLorebookStore()
    const book = createLorebook({ name: 'Live' })
    await saveBook(book)
    store.open(book)

    store.apply('Add entry', [{ type: 'create', entry: { id: 'e1', title: 'First' }, parentId: null }])
    expect(store.saveStatus).toBe('unsaved')
    expect(store.canUndo).toBe(true)
    expect(store.undoLabel).toBe('Add entry')

    await store.flush()
    expect(store.saveStatus).toBe('saved')
    expect((await loadBook(book.id))?.entries.e1?.title).toBe('First')

    expect(store.undo()).toBe('Add entry')
    expect(store.book?.entries.e1).toBeUndefined()
    expect(store.canRedo).toBe(true)
    await store.flush()
    expect((await loadBook(book.id))?.entries.e1).toBeUndefined()
  })

  it('saves by itself shortly after a change', async () => {
    const store = useLorebookStore()
    const book = createLorebook({ name: 'Timer' })
    await saveBook(book)
    store.open(book)
    store.apply('Rename', [{ type: 'updateBook', patch: { name: 'Renamed by timer' } }])

    const deadline = Date.now() + 3000
    while (store.saveStatus !== 'saved' && Date.now() < deadline) await new Promise((r) => setTimeout(r, 50))
    expect(store.saveStatus).toBe('saved')
    expect((await loadBook(book.id))?.name).toBe('Renamed by timer')
  })

  it('changes nothing when an operation is invalid', () => {
    const store = useLorebookStore()
    store.open(createLorebook())
    expect(() => store.apply('Bad', [{ type: 'move', id: 'missing', parentId: null }])).toThrow()
    expect(store.canUndo).toBe(false)
    expect(store.saveStatus).toBe('saved')
  })

  it('does not record an edit that changes nothing', () => {
    const store = useLorebookStore()
    store.open(createLorebook({ name: 'Same' }))
    store.apply('No-op', [{ type: 'updateBook', patch: { name: 'Same' } }])
    expect(store.canUndo).toBe(false)
  })
})

describe('safeFilename', () => {
  it('removes characters that are not allowed in file names', () => {
    expect(safeFilename('Who/What: "Why"?')).toBe('WhoWhat Why')
    expect(safeFilename('   ')).toBe('lorebook')
  })
})
