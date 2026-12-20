/*
 * A small OpenRouter client. Requests go straight from the browser with the
 * user's own key; the app has no server and ships no key.
 */
import { z } from 'zod'

export const API_BASE = 'https://openrouter.ai/api/v1'

export class AiError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message)
    this.name = 'AiError'
  }
}

export interface Model {
  id: string
  name: string
  contextLength: number
  /** US dollars per million tokens; null when the price varies */
  inputPrice: number | null
  outputPrice: number | null
}

export interface Usage {
  promptTokens: number
  completionTokens: number
  /** US dollars */
  cost: number
}

export interface KeyInfo {
  /** Spending limit in dollars, or null for none */
  limit: number | null
  remaining: number | null
  usage: number
}

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant'
  content: string
}

const STATUS_MESSAGES: Record<number, string> = {
  401: 'OpenRouter did not accept the API key. Check it in Settings.',
  402: 'Not enough OpenRouter credit for this request.',
  403: 'OpenRouter refused the request. The key\'s spending limit may be used up, or the text was flagged by moderation.',
  429: 'Too many requests. Wait a moment and try again.',
  502: 'The model is not responding properly. Try again, or choose another model.',
  503: 'No provider for this model can take the request right now. Try another model.',
}

export function errorFor(status: number, detail?: string): AiError {
  const known = STATUS_MESSAGES[status]
  const message = known ?? `The request failed (${status}).`
  return new AiError(detail && detail !== message ? `${message} ${detail}` : message, status)
}

async function send(url: string, init: RequestInit): Promise<Response> {
  let response: Response
  try {
    response = await fetch(url, init)
  } catch (error) {
    if ((error as Error).name === 'AbortError') throw error
    throw new AiError('Could not reach OpenRouter. Check your internet connection.')
  }
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: { message?: string } } | null
    throw errorFor(response.status, body?.error?.message)
  }
  return response
}

const perMillion = (price: unknown): number | null => {
  const value = Number(price)
  return Number.isFinite(value) && value >= 0 ? value * 1_000_000 : null
}

/** Models that can be asked to answer in a fixed shape, which every feature here relies on */
export async function listModels(signal?: AbortSignal): Promise<Model[]> {
  const response = await send(`${API_BASE}/models`, signal ? { signal } : {})
  const body = (await response.json()) as { data?: any[] }
  return (body.data ?? [])
    .filter((m) => m?.supported_parameters?.includes('structured_outputs') && !String(m.id).endsWith(':batch'))
    .map((m) => ({
      id: String(m.id),
      name: String(m.name ?? m.id),
      contextLength: Number(m.context_length) || 0,
      inputPrice: perMillion(m.pricing?.prompt),
      outputPrice: perMillion(m.pricing?.completion),
    }))
    .sort((a, b) => a.name.localeCompare(b.name))
}

export async function fetchKeyInfo(apiKey: string): Promise<KeyInfo> {
  const response = await send(`${API_BASE}/key`, { headers: { Authorization: `Bearer ${apiKey}` } })
  const data = ((await response.json()) as { data?: any }).data ?? {}
  return { limit: data.limit ?? null, remaining: data.limit_remaining ?? null, usage: Number(data.usage) || 0 }
}

/** Reads a server-sent event stream and calls `onData` with each data payload */
export async function readEvents(body: ReadableStream<Uint8Array>, onData: (data: string) => void): Promise<void> {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  const line = (raw: string) => {
    const text = raw.replace(/\r$/, '')
    // Lines starting with ":" are keep-alive comments
    if (text.startsWith('data:')) onData(text.slice(5).trim())
  }
  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    const lines = buffer.split('\n')
    buffer = lines.pop() ?? ''
    lines.forEach(line)
  }
  line(buffer + decoder.decode())
}

export interface JsonRequest<T> {
  apiKey: string
  model: string
  messages: ChatMessage[]
  schemaName: string
  schema: z.ZodType<T>
  signal?: AbortSignal
  /** Called with the number of characters received so far */
  onProgress?: (received: number) => void
}

export interface JsonResult<T> {
  data: T
  usage: Usage
}

async function complete<T>(request: JsonRequest<T>, messages: ChatMessage[], usage: Usage): Promise<string> {
  const response = await send(`${API_BASE}/chat/completions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${request.apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: request.model,
      messages,
      stream: true,
      response_format: {
        type: 'json_schema',
        json_schema: { name: request.schemaName, strict: true, schema: z.toJSONSchema(request.schema) },
      },
      provider: { require_parameters: true },
    }),
    ...(request.signal ? { signal: request.signal } : {}),
  })
  if (!response.body) throw new AiError('OpenRouter sent an empty response.')

  let text = ''
  let finish: string | null = null
  let failure: AiError | null = null
  let ended = false
  await readEvents(response.body, (data) => {
    if (data === '[DONE]') {
      ended = true
      return
    }
    let chunk: any
    try {
      chunk = JSON.parse(data)
    } catch {
      return
    }
    // Errors after streaming has begun arrive as an event, with status 200
    if (chunk.error) failure = errorFor(Number(chunk.error.code) || 500, chunk.error.message)
    const choice = chunk.choices?.[0]
    if (typeof choice?.delta?.content === 'string') {
      text += choice.delta.content
      request.onProgress?.(text.length)
    }
    finish = choice?.finish_reason ?? finish
    if (chunk.usage) {
      usage.promptTokens += Number(chunk.usage.prompt_tokens) || 0
      usage.completionTokens += Number(chunk.usage.completion_tokens) || 0
      usage.cost += Number(chunk.usage.cost) || 0
    }
  })
  if (failure) throw failure
  if (finish === 'length') throw new AiError('The answer was cut off because it was too long. Ask for something shorter, or use another model.')
  if (!ended && !finish) throw new AiError('The connection closed before the answer was complete.')
  return text
}

function parse<T>(text: string, schema: z.ZodType<T>): { data: T } | { problem: string } {
  // Some providers wrap the JSON in a code fence despite the schema
  const stripped = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '')
  let value: unknown
  try {
    value = JSON.parse(stripped)
  } catch {
    return { problem: 'It was not valid JSON.' }
  }
  const result = schema.safeParse(value)
  return result.success ? { data: result.data } : { problem: z.prettifyError(result.error) }
}

/** Ask for an answer matching a schema, retrying once if the answer does not */
export async function requestJson<T>(request: JsonRequest<T>): Promise<JsonResult<T>> {
  const usage: Usage = { promptTokens: 0, completionTokens: 0, cost: 0 }
  let messages = request.messages
  for (let attempt = 0; ; attempt++) {
    const text = await complete(request, messages, usage)
    const parsed = parse(text, request.schema)
    if ('data' in parsed) return { data: parsed.data, usage }
    if (attempt === 1) throw new AiError('The model did not answer in the expected form, twice. Try another model.')
    messages = [
      ...request.messages,
      { role: 'assistant', content: text },
      { role: 'user', content: `That answer could not be used: ${parsed.problem}\nSend the whole answer again in the required form.` },
    ]
  }
}
