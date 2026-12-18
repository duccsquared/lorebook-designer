import { normalizeLorebook } from './integrity'
import { lorebookSchema } from './schema'
import { ImportError, exportSillyTavern, importSillyTavern, type ExportOptions } from './sillytavern'
import { FORMAT_ID, FORMAT_VERSION, type Lorebook } from './types'
import { isRecord } from './util'

export { ImportError }

export interface ParsedFile {
  book: Lorebook
  warnings: string[]
  kind: 'native' | 'sillytavern'
}

/** Check a lorebook from the native format (a file or the browser's storage) and repair small inconsistencies */
export function parseNativeLorebook(value: unknown): { book: Lorebook; warnings: string[] } {
  if (isRecord(value) && typeof value.version === 'number' && value.version > FORMAT_VERSION) {
    throw new ImportError(
      `This file was saved by a newer version of the app (format ${value.version}, this app reads up to ${FORMAT_VERSION}).`,
    )
  }
  const result = lorebookSchema.safeParse(value)
  if (!result.success) {
    const issue = result.error.issues[0]
    const where = issue?.path.length ? ` (${issue.path.join('.')})` : ''
    throw new ImportError(`This is not a valid lorebook file: ${issue?.message ?? 'unknown problem'}${where}.`)
  }
  return normalizeLorebook(result.data)
}

/** Read a file's text as either this app's format or a SillyTavern lorebook */
export function parseLorebookFile(text: string, filename = ''): ParsedFile {
  let json: unknown
  try {
    json = JSON.parse(text)
  } catch {
    throw new ImportError('The file is not valid JSON.')
  }
  if (isRecord(json) && json.format === FORMAT_ID) {
    return { ...parseNativeLorebook(json), kind: 'native' }
  }
  const name = filename.replace(/\.[^.]*$/, '').replace(/\.lorebook$/i, '')
  return { ...importSillyTavern(json, { name }), kind: 'sillytavern' }
}

export function serializeNative(book: Lorebook): string {
  return JSON.stringify(book, null, 2)
}

export function serializeSillyTavern(book: Lorebook, options?: ExportOptions): string {
  return JSON.stringify(exportSillyTavern(book, options), null, 2)
}
