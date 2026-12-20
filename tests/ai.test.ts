import { afterEach, describe, expect, it, vi } from 'vitest'
import { changedFields, draftMessages, draftSchema, draftToPatch, entryContext, type EntryDraft } from '~/ai/entryDraft'
import { keywordMessages, suggestionsFrom } from '~/ai/keywords'
import { listModels, readEvents, requestJson } from '~/ai/openrouter'
import { createLorebook } from '~/lorebook/factory'
import { applyOperations } from '~/lorebook/operations'
import { summaryStatus } from '~/lorebook/summary'

const book = applyOperations(createLorebook({ name: 'World' }), [
  { type: 'create', entry: { id: 'p', title: 'Land', content: 'A land.\n{{children}}' }, parentId: null },
  { type: 'create', entry: { id: 'c', title: 'City', content: 'Old text', keys: ['City'] }, parentId: 'p' },
  { type: 'create', entry: { id: 's', title: 'Town', content: 'A town' }, parentId: 'p' },
]).book

const stream = (...chunks: string[]) =>
  new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(new TextEncoder().encode(chunk))
      controller.close()
    },
  })
const sse = (content: string, extra: object = {}) =>
  new Response(
    stream(
      ': OPENROUTER PROCESSING\n\n',
      `data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n`,
      `data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 10, completion_tokens: 5, cost: 0.002 }, ...extra })}\n\n`,
      'data: [DONE]\n\n',
    ),
  )
const draft: EntryDraft = { title: 'City', content: 'New text', summary: 'A city.', keys: ['City', ' Old Town ', 'City'] }
const ask = () => requestJson({ apiKey: 'test-key', model: 'm', messages: [], schemaName: 'entry', schema: draftSchema })

afterEach(() => vi.unstubAllGlobals())

describe('openrouter client', () => {
  it('reads events split across chunks and skips comments', async () => {
    const seen: string[] = []
    await readEvents(stream(': ping\r\n\r\nda', 'ta: {"a":', '1}\r\n\r\ndata: [DONE]'), (d) => seen.push(d))
    expect(seen).toEqual(['{"a":1}', '[DONE]'])
  })

  it('returns a checked answer with its cost, asking for a strict schema', async () => {
    const fetch = vi.fn().mockResolvedValue(sse(JSON.stringify(draft)))
    vi.stubGlobal('fetch', fetch)
    const result = await ask()
    expect(result.data.content).toBe('New text')
    expect(result.usage).toEqual({ promptTokens: 10, completionTokens: 5, cost: 0.002 })
    const sent = JSON.parse(fetch.mock.calls[0]![1].body)
    expect(sent.provider).toEqual({ require_parameters: true })
    expect(sent.response_format.json_schema.schema.additionalProperties).toBe(false)
    expect(sent.response_format.json_schema.schema.required).toEqual(['title', 'content', 'summary', 'keys'])
  })

  it('retries a bad answer once, adding up the cost', async () => {
    const fetch = vi.fn().mockResolvedValueOnce(sse('nonsense')).mockResolvedValueOnce(sse(`\`\`\`json\n${JSON.stringify(draft)}\n\`\`\``))
    vi.stubGlobal('fetch', fetch)
    expect((await ask()).usage.cost).toBeCloseTo(0.004)
    expect(JSON.parse(fetch.mock.calls[1]![1].body).messages.at(-1).content).toContain('not valid JSON')
    fetch.mockReset().mockImplementation(async () => sse('{}'))
    await expect(ask()).rejects.toThrow('twice')
    expect(fetch).toHaveBeenCalledTimes(2)
  })

  it('explains errors before and during a stream', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{"error":{"code":401,"message":"No auth"}}', { status: 401 })))
    await expect(ask()).rejects.toThrow('did not accept the API key')
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(sse('{', { error: { code: 502, message: 'Provider died' } })))
    await expect(ask()).rejects.toThrow('Provider died')
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('offline')))
    await expect(ask()).rejects.toThrow('Could not reach OpenRouter')
  })

  it('lists only models that can answer in a fixed shape', async () => {
    const data = [
      { id: 'a', name: 'A', supported_parameters: ['structured_outputs'], pricing: { prompt: '0.000001', completion: '-1' } },
      { id: 'a:batch', supported_parameters: ['structured_outputs'] },
      { id: 'b', supported_parameters: [] },
    ]
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ data })))
    expect(await listModels()).toEqual([{ id: 'a', name: 'A', contextLength: 0, inputPrice: 1, outputPrice: null }])
  })
})

describe('entry drafts', () => {
  const city = book.entries.c!

  it('shows the model the surrounding entries', () => {
    expect(entryContext(book, city).map((p) => p.label)).toEqual(['The lorebook', 'Parent entry: Land', 'Titles of entries at the same level'])
    expect(draftMessages(book, book.entries.p!, 'x', ['content'])[1]!.content).toContain('Keep it, exactly once')
  })

  it('offers only requested fields that changed, ignoring blanks', () => {
    expect(changedFields(city, draft, ['title', 'content', 'summary', 'keys'])).toEqual(['content', 'summary', 'keys'])
    expect(changedFields(city, { ...draft, content: '  ' }, ['content'])).toEqual([])
  })

  it('applies only accepted fields, with the summary confirmed against the new text', () => {
    const patch = draftToPatch(book, city, draft, ['content', 'summary', 'keys'])
    expect(patch.keys).toEqual(['City', 'Old Town'])
    expect('title' in patch).toBe(false)
    const next = applyOperations(book, [{ type: 'update', id: 'c', patch }]).book
    expect(summaryStatus(next, next.entries.c!)).toBe('fresh')
    expect(draftToPatch(book, city, draft, ['keys'])).toEqual({ keys: ['City', 'Old Town'] })
  })
})

describe('keyword suggestions', () => {
  it('matches answers to entries and drops unusable keywords', () => {
    expect(keywordMessages(book, ['c', 's'])[1]!.content).toContain('### Entry 2: Town')
    const k = (keyword: string) => ({ keyword, reason: 'r' })
    const suggestions = suggestionsFrom(book, ['c', 's'], {
      entries: [
        { number: 1, keywords: [k('city'), k('Old Town'), k('old town'), k('a, b'), k(' ')] },
        { number: 9, keywords: [k('lost')] },
      ],
    })
    expect(suggestions).toEqual([{ entryId: 'c', keyword: 'Old Town', reason: 'r' }])
  })
})
