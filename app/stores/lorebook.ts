import { defineStore } from 'pinia'
import { computed, ref, shallowRef } from 'vue'
import { History } from '~/lorebook/history'
import { applyOperations, isEmptySnapshot, type Operation } from '~/lorebook/operations'
import type { Lorebook } from '~/lorebook/types'
import { saveBook } from '~/storage/db'

export type SaveStatus = 'saved' | 'saving' | 'unsaved' | 'error'

const AUTOSAVE_DELAY_MS = 600

/**
 * The lorebook being edited. Every change goes through `apply`, which keeps the
 * undo history and schedules an autosave to the browser's storage.
 */
export const useLorebookStore = defineStore('lorebook', () => {
  const book = shallowRef<Lorebook | null>(null)
  const history = new History()
  /** Bumped on every change so that computed values below notice history changes */
  const revision = ref(0)
  const saveStatus = ref<SaveStatus>('saved')
  const saveError = ref<string | null>(null)

  let saveTimer: ReturnType<typeof setTimeout> | null = null
  let saving: Promise<void> = Promise.resolve()

  const canUndo = computed(() => (revision.value, history.canUndo))
  const canRedo = computed(() => (revision.value, history.canRedo))
  const undoLabel = computed(() => (revision.value, history.undoLabel))
  const redoLabel = computed(() => (revision.value, history.redoLabel))

  function open(next: Lorebook): void {
    void flush()
    book.value = next
    history.clear()
    saveStatus.value = 'saved'
    saveError.value = null
    revision.value++
  }

  function close(): void {
    void flush()
    book.value = null
    history.clear()
    revision.value++
  }

  function requireBook(): Lorebook {
    if (!book.value) throw new Error('No lorebook is open.')
    return book.value
  }

  /**
   * Make a change. Throws OperationError (and changes nothing) if an operation is invalid.
   * Pass a coalesceKey for rapid edits to the same thing, such as typing, to undo them together.
   */
  function apply(label: string, operations: Operation[], options: { coalesceKey?: string } = {}) {
    const result = applyOperations(requireBook(), operations)
    if (isEmptySnapshot(result.undo)) return result
    book.value = result.book
    history.record(label, result.undo, options.coalesceKey === undefined ? {} : { coalesceKey: options.coalesceKey })
    revision.value++
    scheduleSave()
    return result
  }

  function undo(): string | null {
    if (!book.value) return null
    const result = history.undo(book.value)
    if (!result) return null
    book.value = result.book
    revision.value++
    scheduleSave()
    return result.label
  }

  function redo(): string | null {
    if (!book.value) return null
    const result = history.redo(book.value)
    if (!result) return null
    book.value = result.book
    revision.value++
    scheduleSave()
    return result.label
  }

  function scheduleSave(): void {
    saveStatus.value = 'unsaved'
    if (saveTimer) clearTimeout(saveTimer)
    saveTimer = setTimeout(() => void flush(), AUTOSAVE_DELAY_MS)
  }

  /** Save now, if there is anything unsaved. Safe to call at any time. */
  function flush(): Promise<void> {
    if (saveTimer) {
      clearTimeout(saveTimer)
      saveTimer = null
    }
    const current = book.value
    if (!current || saveStatus.value === 'saved' || saveStatus.value === 'saving') return saving
    saveStatus.value = 'saving'
    saving = saving
      .then(() => saveBook(current))
      .then(() => {
        // Only "saved" if nothing changed while the write was running
        if (book.value === current) {
          saveStatus.value = 'saved'
          saveError.value = null
        }
      })
      .catch((error: unknown) => {
        saveStatus.value = 'error'
        saveError.value = error instanceof Error ? error.message : String(error)
      })
    return saving
  }

  return { book, revision, saveStatus, saveError, canUndo, canRedo, undoLabel, redoLabel, open, close, apply, undo, redo, flush }
})
