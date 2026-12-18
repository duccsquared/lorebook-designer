import { openDB, type DBSchema, type IDBPDatabase } from 'idb'
import { parseNativeLorebook } from '~/lorebook/files'
import type { Lorebook } from '~/lorebook/types'

/** What the library list needs to know about a lorebook, without loading all of it */
export interface BookSummary {
  id: string
  name: string
  updatedAt: string
  entryCount: number
  /** When this lorebook was last exported to a file, or null if never */
  exportedAt: string | null
}

interface LibraryDb extends DBSchema {
  books: { key: string; value: Lorebook }
  summaries: { key: string; value: BookSummary }
}

const DB_NAME = 'lorebook-designer'
const DB_VERSION = 1

let connection: Promise<IDBPDatabase<LibraryDb>> | null = null

function database(): Promise<IDBPDatabase<LibraryDb>> {
  connection ??= openDB<LibraryDb>(DB_NAME, DB_VERSION, {
    upgrade(db) {
      db.createObjectStore('books', { keyPath: 'id' })
      db.createObjectStore('summaries', { keyPath: 'id' })
    },
  })
  return connection
}

/** For tests: forget the open connection so a fresh database can be used */
export async function closeDatabase(): Promise<void> {
  if (!connection) return
  const db = await connection
  db.close()
  connection = null
}

/** Save a lorebook. Keeps the "last exported" time unless told otherwise. */
export async function saveBook(book: Lorebook, options: { exportedAt?: string | null } = {}): Promise<void> {
  const db = await database()
  const tx = db.transaction(['books', 'summaries'], 'readwrite')
  const previous = await tx.objectStore('summaries').get(book.id)
  const summary: BookSummary = {
    id: book.id,
    name: book.name,
    updatedAt: book.updatedAt,
    entryCount: Object.keys(book.entries).length,
    exportedAt: options.exportedAt !== undefined ? options.exportedAt : (previous?.exportedAt ?? null),
  }
  await tx.objectStore('books').put(book)
  await tx.objectStore('summaries').put(summary)
  await tx.done
}

export async function loadBook(id: string): Promise<Lorebook | null> {
  const db = await database()
  const stored = await db.get('books', id)
  if (!stored) return null
  return parseNativeLorebook(stored).book
}

export async function listBooks(): Promise<BookSummary[]> {
  const db = await database()
  const all = await db.getAll('summaries')
  return all.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
}

export async function deleteBook(id: string): Promise<void> {
  const db = await database()
  const tx = db.transaction(['books', 'summaries'], 'readwrite')
  await Promise.all([tx.objectStore('books').delete(id), tx.objectStore('summaries').delete(id), tx.done])
}

export async function markExported(id: string, at: string = new Date().toISOString()): Promise<void> {
  const db = await database()
  const summary = await db.get('summaries', id)
  if (summary) await db.put('summaries', { ...summary, exportedAt: at })
}

/** Ask the browser not to clear this site's data when space runs low. Returns whether it agreed. */
export async function requestPersistentStorage(): Promise<boolean> {
  if (typeof navigator === 'undefined' || !navigator.storage?.persist) return false
  if (await navigator.storage.persisted()) return true
  return navigator.storage.persist()
}
