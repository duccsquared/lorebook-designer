import { describe, expect, it } from 'vitest'
import { createLorebook } from '~/lorebook/factory'
import { History } from '~/lorebook/history'
import { childrenOf, inTreeOrder } from '~/lorebook/hierarchy'
import { applyOperations, isEmptySnapshot, OperationError, type Operation } from '~/lorebook/operations'
import type { Lorebook } from '~/lorebook/types'

function make(ops: Operation[]): Lorebook {
  return applyOperations(createLorebook({ name: 'Test' }), ops).book
}

const titles = (book: Lorebook, parentId: string | null) => childrenOf(book, parentId).map((e) => e.title)

const sampleOps: Operation[] = [
  { type: 'create', entry: { id: 'a', title: 'A' }, parentId: null },
  { type: 'create', entry: { id: 'b', title: 'B' }, parentId: null },
  { type: 'create', entry: { id: 'a1', title: 'A1' }, parentId: 'a' },
  { type: 'create', entry: { id: 'a2', title: 'A2' }, parentId: 'a' },
  { type: 'create', entry: { id: 'a1x', title: 'A1x', links: ['b'] }, parentId: 'a1' },
]

describe('create', () => {
  it('assigns increasing uids and keeps sibling order', () => {
    const book = make(sampleOps)
    expect(titles(book, null)).toEqual(['A', 'B'])
    expect(titles(book, 'a')).toEqual(['A1', 'A2'])
    expect(Object.values(book.entries).map((e) => e.uid).sort()).toEqual([1, 2, 3, 4, 5])
    expect(book.nextUid).toBe(6)
  })

  it('inserts at an index', () => {
    const { book } = applyOperations(make(sampleOps), [
      { type: 'create', entry: { id: 'mid', title: 'Mid' }, parentId: 'a', index: 1 },
    ])
    expect(titles(book, 'a')).toEqual(['A1', 'Mid', 'A2'])
    expect(childrenOf(book, 'a').map((e) => e.sortIndex)).toEqual([0, 1, 2])
  })

  it('lets later operations refer to an entry created earlier in the same list', () => {
    const { book } = applyOperations(createLorebook(), [
      { type: 'create', entry: { id: 'parent', title: 'P' }, parentId: null },
      { type: 'create', entry: { title: 'Child' }, parentId: 'parent' },
    ])
    expect(titles(book, 'parent')).toEqual(['Child'])
  })

  it('rejects a repeated id or a missing parent', () => {
    const book = make(sampleOps)
    expect(() => applyOperations(book, [{ type: 'create', entry: { id: 'a', title: 'X' }, parentId: null }])).toThrow(OperationError)
    expect(() => applyOperations(book, [{ type: 'create', entry: { title: 'X' }, parentId: 'nope' }])).toThrow(OperationError)
  })
})

describe('update', () => {
  it('changes only the given fields and merges ST settings', () => {
    const book = make(sampleOps)
    const { book: next } = applyOperations(book, [
      { type: 'update', id: 'a', patch: { title: 'Alpha', keys: ['alpha'], st: { order: 5 } } },
    ])
    const entry = next.entries.a
    expect(entry?.title).toBe('Alpha')
    expect(entry?.keys).toEqual(['alpha'])
    expect(entry?.st.order).toBe(5)
    expect(entry?.st.position).toBe(book.entries.a?.st.position)
    expect(next.entries.b).toBe(book.entries.b) // untouched entries are shared, not copied
  })

  it('does not record a change when nothing changes', () => {
    const book = make(sampleOps)
    const result = applyOperations(book, [{ type: 'update', id: 'a', patch: { title: 'A' } }])
    expect(isEmptySnapshot(result.undo)).toBe(true)
    expect(result.book).toBe(book)
  })

  it('refuses links to missing entries or to itself', () => {
    const book = make(sampleOps)
    expect(() => applyOperations(book, [{ type: 'update', id: 'a', patch: { links: ['zzz'] } }])).toThrow(OperationError)
    expect(() => applyOperations(book, [{ type: 'update', id: 'a', patch: { links: ['a'] } }])).toThrow(OperationError)
  })
})

describe('move', () => {
  it('moves an entry with its children and closes the gap', () => {
    const { book } = applyOperations(make(sampleOps), [{ type: 'move', id: 'a1', parentId: 'b' }])
    expect(titles(book, 'a')).toEqual(['A2'])
    expect(titles(book, 'b')).toEqual(['A1'])
    expect(titles(book, 'a1')).toEqual(['A1x'])
    expect(childrenOf(book, 'a').map((e) => e.sortIndex)).toEqual([0])
  })

  it('reorders within the same parent', () => {
    const { book } = applyOperations(make(sampleOps), [{ type: 'move', id: 'a2', parentId: 'a', index: 0 }])
    expect(titles(book, 'a')).toEqual(['A2', 'A1'])
  })

  it('refuses to move an entry into its own subtree', () => {
    const book = make(sampleOps)
    expect(() => applyOperations(book, [{ type: 'move', id: 'a', parentId: 'a1x' }])).toThrow(/cannot be moved into itself/)
    expect(() => applyOperations(book, [{ type: 'move', id: 'a', parentId: 'a' }])).toThrow(OperationError)
  })

  it('applies nothing when a later operation in the list fails', () => {
    const book = make(sampleOps)
    expect(() =>
      applyOperations(book, [
        { type: 'update', id: 'a', patch: { title: 'Changed' } },
        { type: 'move', id: 'a', parentId: 'a1' },
      ]),
    ).toThrow(OperationError)
    expect(book.entries.a?.title).toBe('A')
  })
})

describe('delete', () => {
  it('promotes children into the deleted entry\u2019s place', () => {
    const { book } = applyOperations(make(sampleOps), [{ type: 'delete', id: 'a', children: 'promote' }])
    expect(titles(book, null)).toEqual(['A1', 'A2', 'B'])
    expect(book.entries.a).toBeUndefined()
    expect(titles(book, 'a1')).toEqual(['A1x']) // grandchildren stay with their parent
  })

  it('removes a whole subtree when asked', () => {
    const { book } = applyOperations(make(sampleOps), [{ type: 'delete', id: 'a', children: 'cascade' }])
    expect(titles(book, null)).toEqual(['B'])
    expect(Object.keys(book.entries)).toEqual(['b'])
  })

  it('removes links that pointed at deleted entries', () => {
    const { book } = applyOperations(make(sampleOps), [{ type: 'delete', id: 'b', children: 'promote' }])
    expect(book.entries.a1x?.links).toEqual([])
  })

  it('never reuses a uid', () => {
    const { book } = applyOperations(make(sampleOps), [
      { type: 'delete', id: 'a1x', children: 'promote' },
      { type: 'create', entry: { id: 'n', title: 'N' }, parentId: null },
    ])
    expect(book.entries.n?.uid).toBe(6)
  })
})

describe('updateBook', () => {
  it('changes the name, settings and templates', () => {
    const { book, undo } = applyOperations(createLorebook({ name: 'Old' }), [
      { type: 'updateBook', patch: { name: 'New', scanSettings: { scanDepth: 3 } } },
    ])
    expect(book.name).toBe('New')
    expect(book.scanSettings).toEqual({ scanDepth: 3 })
    expect(undo.meta?.name).toBe('Old')
  })
})

describe('undo and redo', () => {
  it('walks back and forth through several kinds of change', () => {
    const history = new History()
    let book = make(sampleOps)
    const states = [book]

    const run = (label: string, ops: Operation[]) => {
      const result = applyOperations(book, ops)
      history.record(label, result.undo)
      book = result.book
      states.push(book)
    }
    run('Rename', [{ type: 'update', id: 'a', patch: { title: 'Alpha' } }])
    run('Move', [{ type: 'move', id: 'a1', parentId: 'b' }])
    run('Delete', [{ type: 'delete', id: 'a', children: 'cascade' }])
    run('Settings', [{ type: 'updateBook', patch: { name: 'Renamed' } }])

    for (let i = states.length - 2; i >= 0; i--) {
      const undone = history.undo(book)
      expect(undone).not.toBeNull()
      book = (undone as { book: Lorebook }).book
      expect(book.entries).toEqual((states[i] as Lorebook).entries)
      expect(book.name).toBe((states[i] as Lorebook).name)
    }
    expect(history.canUndo).toBe(false)

    for (let i = 1; i < states.length; i++) {
      book = (history.redo(book) as { book: Lorebook }).book
      expect(book.entries).toEqual((states[i] as Lorebook).entries)
    }
    expect(history.canRedo).toBe(false)
  })

  it('undoing a creation removes the entry', () => {
    const history = new History()
    const start = make(sampleOps)
    const result = applyOperations(start, [{ type: 'create', entry: { id: 'z', title: 'Z' }, parentId: null }])
    history.record('Create', result.undo)
    const undone = history.undo(result.book)
    expect(undone?.book.entries.z).toBeUndefined()
    expect(undone?.label).toBe('Create')
  })

  it('drops the redo list when a new change is made', () => {
    const history = new History()
    const start = make(sampleOps)
    const first = applyOperations(start, [{ type: 'update', id: 'a', patch: { title: '1' } }])
    history.record('One', first.undo)
    const undone = history.undo(first.book)
    expect(history.canRedo).toBe(true)
    const second = applyOperations((undone as { book: Lorebook }).book, [{ type: 'update', id: 'a', patch: { title: '2' } }])
    history.record('Two', second.undo)
    expect(history.canRedo).toBe(false)
  })

  it('merges quick successive edits with the same key into one step', () => {
    const history = new History()
    let book = make(sampleOps)
    const original = book
    for (const [index, text] of ['H', 'He', 'Hel', 'Hell', 'Hello'].entries()) {
      const result = applyOperations(book, [{ type: 'update', id: 'a', patch: { content: text } }])
      history.record('Edit content', result.undo, { coalesceKey: 'content:a', at: 1000 + index * 100 })
      book = result.book
    }
    const undone = history.undo(book)
    expect(undone?.book.entries.a?.content).toBe(original.entries.a?.content)
    expect(history.canUndo).toBe(false)
  })

  it('keeps edits that are far apart as separate steps', () => {
    const history = new History()
    let book = make(sampleOps)
    for (const [index, text] of ['one', 'two'].entries()) {
      const result = applyOperations(book, [{ type: 'update', id: 'a', patch: { content: text } }])
      history.record('Edit content', result.undo, { coalesceKey: 'content:a', at: 1000 + index * 5000 })
      book = result.book
    }
    const undone = history.undo(book)
    expect(undone?.book.entries.a?.content).toBe('one')
    expect(history.canUndo).toBe(true)
  })

  it('forgets the oldest steps beyond its limit', () => {
    const history = new History({ limit: 3 })
    let book = make(sampleOps)
    for (let i = 0; i < 5; i++) {
      const result = applyOperations(book, [{ type: 'update', id: 'a', patch: { content: String(i) } }])
      history.record('Edit', result.undo)
      book = result.book
    }
    let steps = 0
    while (history.canUndo) {
      book = (history.undo(book) as { book: Lorebook }).book
      steps++
    }
    expect(steps).toBe(3)
  })
})

describe('tree order', () => {
  it('lists parents before their children', () => {
    const book = make(sampleOps)
    expect(inTreeOrder(book).map((e) => e.title)).toEqual(['A', 'A1', 'A1x', 'A2', 'B'])
  })
})
