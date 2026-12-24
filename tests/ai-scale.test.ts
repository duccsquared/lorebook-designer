import { describe, expect, it } from 'vitest'
import { consistencyMessages, mergeFindings, planGroups, verifyFindings, type ConsistencyAnswer } from '~/ai/consistency'
import { estimateCost, formatDollars } from '~/ai/cost'
import { numberEntries, organizeMessages, resolveOrganize, type OrganizeAnswer } from '~/ai/organize'
import { buildOperations, effectiveSelection, staleChanges, type ProposedChange } from '~/ai/review'
import { createLorebook } from '~/lorebook/factory'
import { childrenOf } from '~/lorebook/hierarchy'
import { applyOperations, restoreSnapshot, type NewEntry } from '~/lorebook/operations'
import type { Lorebook } from '~/lorebook/types'

function make(entries: (NewEntry & { id: string; parentId?: string })[]): Lorebook {
  return applyOperations(
    createLorebook({ name: 'World' }),
    entries.map(({ parentId, ...entry }) => ({ type: 'create' as const, entry, parentId: parentId ?? null })),
  ).book
}

// 1 Valdor, 2 Hollowmere, 3 Ashgard, 4 Magic (all top level)
const book = make([
  { id: 'valdor', title: 'Valdor', content: 'A cold country.', summary: 'Cold land' },
  { id: 'holl', title: 'Hollowmere', content: 'A port city in Valdor.' },
  { id: 'ash', title: 'Ashgard', content: 'A fortress in Valdor.' },
  { id: 'magic', title: 'Magic', content: 'Rules.' },
])
let counter = 0
const ids = () => `new${++counter}`
const op = (o: Partial<OrganizeAnswer['operations'][number]>): OrganizeAnswer['operations'][number] => ({
  action: 'move', entry: null, new_ref: null, title: null, summary: null, parent: null, reason: 'because', ...o,
})
const resolve = (operations: OrganizeAnswer['operations'], scope: string | null = null) => {
  counter = 0
  return resolveOrganize(book, numberEntries(book, scope), { operations }, ids)
}

describe('organizer', () => {
  it('numbers entries in tree order and describes them without their full text', () => {
    const numbering = numberEntries(book, null)
    expect(numbering.entries.map((e) => e.id)).toEqual(['valdor', 'holl', 'ash', 'magic'])
    const text = organizeMessages(book, numbering, 'Tidy up')[1]!.content
    expect(text).toContain('1. Valdor - Cold land')
    expect(text).toContain('2. Hollowmere - A port city in Valdor.')
    expect(text).toContain('What to do: Tidy up')
  })

  it('turns a good answer into changes, with new groups before what goes into them', () => {
    const { changes, dropped } = resolve([
      op({ action: 'create', new_ref: 'n1', title: 'Places', summary: 'Where things are', parent: 'root' }),
      op({ entry: '2', parent: 'n1' }),
      op({ entry: '3', parent: '1' }),
      op({ action: 'delete', entry: '4' }),
    ])
    expect(dropped).toEqual([])
    expect(changes.map((c) => [c.id, c.kind, c.dependsOn, c.defaultAccepted])).toEqual([
      ['c1', 'create', [], true],
      ['c2', 'move', ['c1'], true],
      ['c3', 'move', [], true],
      ['c4', 'delete', [], false],
    ])
    expect(changes[1]!.title).toBe('Move "Hollowmere" into "Places"')
    expect(changes[0]!.operations[0]).toMatchObject({ type: 'create', parentId: null, entry: { id: 'new1', enabled: false, content: '' } })
    expect(changes[1]!.operations[0]).toEqual({ type: 'move', id: 'holl', parentId: 'new1' })
  })

  it('drops operations that cannot work, and says why', () => {
    const { changes, dropped } = resolve([
      op({ entry: '9', parent: 'root' }), // no such entry
      op({ entry: '1', parent: '1' }), // into itself
      op({ entry: '2', parent: '7' }), // no such parent
      op({ entry: '2', parent: '1' }), // fine
      op({ entry: '2', parent: '3' }), // already covered
      op({ entry: '3', parent: 'root' }), // already there
      op({ entry: '1', parent: '2' }), // would make a loop
      op({ entry: '3', parent: '4' }), // 4 is being deleted
      op({ action: 'delete', entry: '4' }),
      op({ action: 'create', new_ref: 'n1', title: ' ', parent: 'root' }), // no title
      op({ action: 'create', new_ref: 'n2', title: 'X', parent: 'n9' }), // parent not made yet
    ])
    expect(changes.map((c) => c.id + c.kind)).toEqual(['c1move', 'c2delete'])
    expect(dropped).toHaveLength(9)
    expect(dropped[0]).toContain('no entry 9')
    expect(dropped.join()).toContain('inside itself')
  })

  it('works inside a part of the lorebook, where "root" is that entry', () => {
    const nested = make([
      { id: 'a', title: 'A', content: 'x' },
      { id: 'b', title: 'B', content: 'x', parentId: 'a' },
      { id: 'c', title: 'C', content: 'x', parentId: 'b' },
    ])
    const numbering = numberEntries(nested, 'a')
    expect(numbering.entries.map((e) => e.id)).toEqual(['b', 'c'])
    const { changes } = resolveOrganize(nested, numbering, { operations: [op({ entry: '2', parent: 'root' })] })
    expect(changes[0]!.operations[0]).toEqual({ type: 'move', id: 'c', parentId: 'a' })
    expect(organizeMessages(nested, numbering, 'x')[1]!.content).toContain('inside "A"')
  })
})

describe('reviewing proposals', () => {
  const proposals = () => {
    counter = 0
    return resolve([
      op({ action: 'create', new_ref: 'n1', title: 'Places', summary: 's', parent: 'root' }),
      op({ entry: '2', parent: 'n1' }),
      op({ entry: '3', parent: '1' }),
      op({ action: 'delete', entry: '4' }),
    ]).changes
  }
  const all = (changes: ProposedChange[]) => new Set(changes.map((c) => c.id))

  it('holds back moves into a group that was rejected, and moves of entries edited since', () => {
    const changes = proposals()
    const wanted = all(changes)
    wanted.delete('c1')
    const edited = applyOperations(book, [{ type: 'update', id: 'ash', patch: { content: 'Changed' } }]).book
    const stale = staleChanges(edited, changes)
    expect([...stale]).toEqual(['c3'])

    const { applied, blocked } = effectiveSelection(changes, wanted, stale)
    expect([...applied]).toEqual(['c4'])
    expect(blocked.get('c2')).toBe('Needs "Create the group "Places" in the top level", which is not going ahead')
    expect(blocked.get('c3')).toContain('Out of date')
  })

  it('applies a partly accepted batch as one step, and one undo puts everything back', () => {
    const changes = proposals()
    const wanted = new Set(['c1', 'c2', 'c3']) // the deletion stays unticked
    const { applied } = effectiveSelection(changes, wanted, staleChanges(book, changes))
    const { operations, skipped } = buildOperations(book, changes, applied)
    expect(skipped).toEqual([])
    const result = applyOperations(book, operations)
    expect(childrenOf(result.book, 'new1').map((e) => e.id)).toEqual(['holl'])
    expect(childrenOf(result.book, 'valdor').map((e) => e.id)).toEqual(['ash'])
    expect(result.book.entries.magic).toBeDefined()
    const undone = restoreSnapshot(result.book, result.undo).book
    expect(undone.entries).toEqual(book.entries)
    expect(Object.keys(undone.entries)).toHaveLength(4)
  })

  it('edits a passage as it is when applied, and skips an edit that overlaps an earlier one', () => {
    const edit = (id: string, original: string, replacement: string): ProposedChange => ({
      id, kind: 'edit', title: id, detail: '', reason: '', operations: [], dependsOn: [], defaultAccepted: false, expect: [],
      edit: { entryId: 'holl', original, replacement },
    })
    const changes = [edit('e1', 'port city', 'harbour town'), edit('e2', 'harbour town', 'x'), edit('e3', 'in Valdor', 'in the north')]
    expect(staleChanges(book, changes)).toEqual(new Set(['e2']))
    const { operations, skipped } = buildOperations(book, changes, new Set(['e1', 'e3']))
    expect(skipped).toEqual([])
    expect(applyOperations(book, operations).book.entries.holl!.content).toBe('A harbour town in the north.')
    const overlap = buildOperations(book, [edit('a', 'port city', 'harbour'), edit('b', 'port city in', 'x')], new Set(['a', 'b']))
    expect(overlap.skipped.map((s) => s.change.id)).toEqual(['b'])
  })
})

describe('consistency checking', () => {
  const lore = make([
    { id: 'valdor', title: 'Valdor', content: 'Valdor is ruled by King Aric, who is fifty years old.' },
    { id: 'aric', title: 'King Aric', content: 'Aric is thirty years old and rules Valdor.', parentId: 'valdor' },
    { id: 'moon', title: 'Moons', content: 'There are two moons.' },
    { id: 'tide', title: 'Tides', content: 'The tides follow the Moons.', links: ['moon'] },
    { id: 'lonely', title: 'Lonely', content: 'Nothing is related to this.' },
    { id: 'off', title: 'Off', content: 'Mentions King Aric.', enabled: false },
  ])

  it('groups entries that touch each other, and leaves unrelated ones out', () => {
    const plan = planGroups(lore)
    expect(plan.groups.map((g) => [...g].sort())).toEqual(expect.arrayContaining([['aric', 'valdor'], ['moon', 'tide']]))
    expect(plan.groups.flat()).not.toContain('lonely')
    expect(plan.groups.flat()).not.toContain('off')
    expect(plan.uncovered).toBe(0)
    expect(plan.relationships).toBeGreaterThanOrEqual(2)
  })

  it('can be limited to the neighbourhood of some entries, and reports what the limits leave out', () => {
    expect(planGroups(lore, { focus: new Set(['moon']) }).groups.flat().sort()).toEqual(['moon', 'tide'])
    const crowded = make(Array.from({ length: 8 }, (_, i) => ({ id: `e${i}`, title: `Thing${i}`, content: `Mentions ${[...Array(8).keys()].map((n) => `Thing${n}`).join(' ')}` })))
    const limited = planGroups(crowded, { maxSize: 3, maxGroups: 2 })
    expect(limited.groups).toHaveLength(2)
    expect(limited.uncovered).toBeGreaterThan(0)
    expect(limited.groups.every((g) => g.length <= 3)).toBe(true)
  })

  it('numbers the entries it sends', () => {
    expect(consistencyMessages(lore, ['valdor', 'aric'])[1]!.content).toContain('### Entry 2: King Aric')
  })

  const answer = (findings: Partial<ConsistencyAnswer['findings'][number]>[]): ConsistencyAnswer => ({
    findings: findings.map((f) => ({ description: 'Ages differ', quotes: [], fix_entry: null, fix_original: null, fix_replacement: null, ...f })),
  })
  let n = 0
  const verify = (a: ConsistencyAnswer) => verifyFindings(lore, ['valdor', 'aric'], a, () => `f${++n}`)
  const good = [{ entry: 1, quote: 'who is fifty years old' }, { entry: 2, quote: 'Aric is  thirty YEARS old' }]

  it('keeps findings whose quotes are really there, ignoring case and spacing', () => {
    const { findings, dropped } = verify(answer([{ quotes: good }]))
    expect(dropped).toBe(0)
    expect(findings[0]!.quotes.map((q) => q.entryId)).toEqual(['valdor', 'aric'])
  })

  it('drops findings with invented, misplaced, missing or too few quotes', () => {
    const { findings, dropped } = verify(
      answer([
        { quotes: [good[0]!, { entry: 2, quote: 'Aric is forty years old' }] }, // invented
        { quotes: [good[0]!, { entry: 2, quote: 'who is fifty years old' }] }, // from the wrong entry
        { quotes: [good[0]!, { entry: 5, quote: 'who is fifty years old' }] }, // no such entry
        { quotes: [good[0]!] }, // one quote is not a contradiction
        { quotes: [good[0]!, { entry: 2, quote: 'old' }] }, // too short to mean anything
      ]),
    )
    expect(findings).toEqual([])
    expect(dropped).toBe(5)
  })

  it('offers a fix only when its original text is in the entry word for word', () => {
    const fix = (original: string) => verify(answer([{ quotes: good, fix_entry: 1, fix_original: original, fix_replacement: 'who is thirty years old' }])).findings[0]!.fix
    expect(fix('who is fifty years old')).toEqual({ entryId: 'valdor', original: 'who is fifty years old', replacement: 'who is thirty years old' })
    expect(fix('who is FIFTY years old')).toBeNull()
  })

  it('merges the same problem found in two groups', () => {
    const one = verify(answer([{ quotes: good }])).findings
    const two = verify(answer([{ quotes: [good[1]!, good[0]!] }])).findings
    expect(mergeFindings([...one, ...two])).toHaveLength(1)
  })
})

describe('cost estimates', () => {
  it('prices a request from the model\u2019s rates, when known', () => {
    const model = { id: 'm', name: 'M', contextLength: 0, inputPrice: 2, outputPrice: 10 }
    expect(estimateCost(model, 500_000, 100_000)).toBe(2)
    expect(estimateCost({ ...model, inputPrice: null }, 1, 1)).toBeNull()
    expect(estimateCost(null, 1, 1)).toBeNull()
    expect(formatDollars(0.004)).toBe('< $0.01')
    expect(formatDollars(1.239)).toBe('$1.24')
  })
})
