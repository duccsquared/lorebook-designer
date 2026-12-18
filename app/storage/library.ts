import { parseLorebookFile, serializeNative, serializeSillyTavern, type ParsedFile } from '~/lorebook/files'
import { createLorebook } from '~/lorebook/factory'
import type { Lorebook } from '~/lorebook/types'
import { newId } from '~/lorebook/util'
import { deleteBook, listBooks, loadBook, markExported, saveBook, type BookSummary } from './db'
import { downloadText, safeFilename } from './files'

export type ExportFormat = 'native' | 'sillytavern'

export interface ImportOutcome {
  book: Lorebook
  warnings: string[]
  kind: ParsedFile['kind']
}

export { listBooks, deleteBook }
export type { BookSummary }

export async function createNewLorebook(name: string): Promise<Lorebook> {
  const book = createLorebook({ name: name.trim() || 'Untitled lorebook' })
  await saveBook(book)
  return book
}

/**
 * Add a lorebook file (this app's format or SillyTavern's) to the library.
 * It always becomes a new lorebook, so opening the same file twice never overwrites anything.
 */
export async function importLorebookFile(file: File): Promise<ImportOutcome> {
  const parsed = parseLorebookFile(await file.text(), file.name)
  const book: Lorebook = { ...parsed.book, id: newId() }
  // The file it came from already holds this content
  await saveBook(book, { exportedAt: new Date().toISOString() })
  return { book, warnings: parsed.warnings, kind: parsed.kind }
}

/** Download a lorebook as a file. Returns the file name used. */
export async function exportLorebook(id: string, format: ExportFormat): Promise<string> {
  const book = await loadBook(id)
  if (!book) throw new Error('That lorebook no longer exists.')
  const base = safeFilename(book.name)
  const filename = format === 'native' ? `${base}.lorebook.json` : `${base}.json`
  downloadText(filename, format === 'native' ? serializeNative(book) : serializeSillyTavern(book))
  await markExported(id)
  return filename
}
