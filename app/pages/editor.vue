<template>
  <div class="flex h-full flex-col">
    <div v-if="loading" class="p-10 text-body font-body text-text-muted">Opening lorebook…</div>

    <div v-else-if="!book" class="mx-auto max-w-settings p-10">
      <h1 class="text-page-title font-page-title text-text-strong">Lorebook not found</h1>
      <p class="mt-2 text-body font-body text-text-muted">
        It may have been deleted, or it was saved in a different browser.
      </p>
      <AppButton class="mt-4" to="/" icon="lucide:library">Back to the library</AppButton>
    </div>

    <template v-else>
      <!-- Header -->
      <div class="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 border-b border-border bg-surface-1 px-4 py-2">
        <div class="min-w-0">
          <h1 class="truncate text-heading font-heading text-text-strong">{{ book.name || 'Untitled' }}</h1>
          <p class="text-caption font-caption" :class="store.saveStatus === 'error' ? 'text-danger-text' : 'text-text-muted'">
            {{ saveText }}
          </p>
        </div>
        <nav class="flex rounded-control border border-border p-0.5" aria-label="View">
          <button
            v-for="tab in VIEWS"
            :key="tab.value"
            type="button"
            class="rounded px-3 py-1 text-secondary font-secondary"
            :class="view === tab.value ? 'bg-primary-subtle text-primary-text' : 'text-text-muted hover:text-text-strong'"
            :aria-current="view === tab.value ? 'page' : undefined"
            @click="view = tab.value"
          >
            {{ tab.label }}
          </button>
        </nav>
        <p v-if="totals" class="text-caption font-caption text-text-muted" title="Estimated tokens in all enabled entries">
          ~{{ totals.total.toLocaleString() }} tokens · ~{{ totals.constant.toLocaleString() }} always active
        </p>
        <div class="ml-auto flex flex-wrap items-center gap-1">
          <AppButton size="sm" variant="ghost" icon="lucide:undo-2" :disabled="!store.canUndo" :title="store.undoLabel ? `Undo: ${store.undoLabel}` : 'Undo'" aria-label="Undo" @click="undo" />
          <AppButton size="sm" variant="ghost" icon="lucide:redo-2" :disabled="!store.canRedo" :title="store.redoLabel ? `Redo: ${store.redoLabel}` : 'Redo'" aria-label="Redo" @click="redo" />
          <span class="mx-1 h-5 w-px bg-border" />
          <AppButton size="sm" variant="outline" title="Download as a SillyTavern lorebook" @click="doExport('sillytavern')">SillyTavern</AppButton>
          <AppButton size="sm" variant="outline" title="Download as a file for this app" @click="doExport('native')">Native</AppButton>
          <AppButton size="sm" variant="ghost" icon="lucide:settings-2" aria-label="Lorebook settings" title="Lorebook settings" @click="settingsOpen = true" />
        </div>
      </div>

      <!-- Kept alive while hidden, so that suggestions are still there when you come back -->
      <div v-show="view === 'organize'" class="min-h-0 flex-1 overflow-y-auto">
        <EditorOrganizeView :book="book" :active="view === 'organize'" :selected-id="selectedId" :apply="applyBatch" />
      </div>
      <div v-show="view === 'consistency'" class="min-h-0 flex-1 overflow-y-auto">
        <EditorConsistencyView :book="book" :selected-id="selectedId" :apply="applyBatch" @open="openFromView" />
      </div>
      <div v-if="view === 'test'" class="min-h-0 flex-1 overflow-y-auto">
        <EditorTesterView :book="book" @open="openFromView" />
      </div>
      <div v-else-if="view === 'checks'" class="min-h-0 flex-1 overflow-y-auto">
        <EditorChecksView :book="book" @open="openFromView" @suggest="keywordIds = $event" />
      </div>
      <div v-else-if="view === 'edit'" class="flex min-h-0 flex-1">
        <!-- Tree -->
        <aside
          class="min-h-0 w-full shrink-0 border-r border-border bg-surface-1 md:flex md:w-80 lg:w-96"
          :class="showEntryOnSmall ? 'hidden' : 'flex'"
        >
          <EditorTreePanel
            class="w-full"
            :book="book"
            :selected-id="selectedId"
            :expanded="expanded"
            :filters="filters"
            @select="select"
            @toggle="toggle"
            @add="openNew"
            @move="applyMove"
            @update:filters="filters = $event"
            @clear-filters="filters = { ...NO_FILTERS }"
            @expand-all="expanded = parentIds(book)"
            @collapse-all="expanded = new Set()"
          />
        </aside>

        <!-- Entry -->
        <section class="min-w-0 flex-1 overflow-y-auto md:block" :class="showEntryOnSmall ? 'block' : 'hidden'">
          <div v-if="entry" :key="entry.id">
            <div class="px-6 pt-4 md:hidden">
              <AppButton size="sm" variant="ghost" icon="lucide:arrow-left" @click="showEntryOnSmall = false">All entries</AppButton>
            </div>
            <EditorEntryForm
              :book="book"
              :entry="entry"
              @patch="patchEntry"
              @select="select"
              @add-child="openNew(entry.id)"
              @duplicate="duplicate"
              @delete="toDelete = entry"
              @move-to="moveToOpen = true"
              @nudge="nudge"
              @save-template="templateOpen = true"
              @pick-links="linksOpen = true"
              @ai-write="aiEntryId = entry.id"
              @ai-keywords="keywordIds = [entry.id]"
            />
          </div>
          <div v-else class="flex h-full flex-col items-center justify-center gap-3 p-10 text-center">
            <Icon icon="lucide:book-open-text" class="size-10 text-text-subtle" />
            <p class="text-body font-body text-text-muted">
              {{ Object.keys(book.entries).length ? 'Choose an entry to edit it.' : 'This lorebook has no entries yet.' }}
            </p>
            <AppButton icon="lucide:plus" @click="openNew(null)">New entry</AppButton>
          </div>
        </section>
      </div>

      <!-- Dialogs -->
      <EditorAiEntryModal :book="book" :entry-id="aiEntryId" @close="aiEntryId = null" @apply="applyDraft" />
      <EditorAiKeywordModal :book="book" :ids="keywordIds" @close="keywordIds = null" @add="addKeyword" />
      <EditorNewEntryModal
        :open="newOpen"
        :book="book"
        :parent-label="newParent ? newParent.title.trim() || 'Untitled' : null"
        @close="newOpen = false"
        @create="createEntry"
      />
      <EditorDeleteEntryModal :book="book" :entry="toDelete" @close="toDelete = null" @confirm="deleteEntry" />
      <EditorSaveTemplateModal :open="templateOpen" :suggested-name="entry?.title ?? ''" @close="templateOpen = false" @save="saveTemplate" />
      <EditorBookSettingsModal :open="settingsOpen" :book="book" @close="settingsOpen = false" @update="updateBook" />
      <EditorEntryPicker
        :open="moveToOpen"
        title="Move to…"
        :book="book"
        :exclude="moveExclude"
        allow-root
        @close="moveToOpen = false"
        @pick="moveTo"
      />
      <EditorEntryPicker
        :open="linksOpen"
        title="Related entries"
        :book="book"
        :exclude="entry ? new Set([entry.id]) : undefined"
        multiple
        :selected="entry?.links ?? []"
        @close="linksOpen = false"
        @pick="setLinks"
      />
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { Icon } from '@iconify/vue'
import useNotification from '~/composables/useNotification'
import { createEntryOperation, duplicateEntryOperation } from '~/lorebook/commands'
import { buildChildIndex, subtreeOf } from '~/lorebook/hierarchy'
import { OperationError, type BookPatch, type EntryPatch, type Operation } from '~/lorebook/operations'
import { NO_FILTERS, type EntryFilters } from '~/lorebook/search'
import { bookTokens } from '~/lorebook/tokens'
import { findTemplate, newEntryFromTemplate, templateFromEntry } from '~/lorebook/templates'
import { parentIds, withAncestorsExpanded } from '~/lorebook/tree'
import { loadBook } from '~/storage/db'
import { exportLorebook } from '~/storage/library'

definePageMeta({ layout: 'editor' })

const route = useRoute()
const store = useLorebookStore()
const { showSuccess, showError } = useNotification()

const loading = ref(true)
const book = computed(() => store.book)
const selectedId = ref<string | null>(null)
const expanded = ref(new Set<string>())
const filters = ref<EntryFilters>({ ...NO_FILTERS })
const showEntryOnSmall = ref(false)

const VIEWS = [
  { value: 'edit', label: 'Edit' },
  { value: 'test', label: 'Trigger tester' },
  { value: 'checks', label: 'Keyword checks' },
  { value: 'organize', label: 'Organize' },
  { value: 'consistency', label: 'Consistency' },
] as const
const view = ref<(typeof VIEWS)[number]['value']>('edit')
const totals = computed(() => (book.value ? bookTokens(book.value) : null))

function openFromView(id: string) {
  view.value = 'edit'
  select(id)
}

const entry = computed(() => (book.value && selectedId.value ? (book.value.entries[selectedId.value] ?? null) : null))

/* ---------- loading ---------- */

async function load(id: string | undefined) {
  loading.value = true
  selectedId.value = null
  expanded.value = new Set()
  filters.value = { ...NO_FILTERS }
  showEntryOnSmall.value = false
  view.value = 'edit'
  aiEntryId.value = null
  keywordIds.value = null
  try {
    if (!id) {
      store.close()
    } else if (store.book?.id !== id) {
      await store.flush()
      const loaded = await loadBook(id)
      if (loaded) store.open(loaded)
      else store.close()
    }
  } catch (e) {
    store.close()
    showError('Could not open the lorebook', e instanceof Error ? e.message : String(e))
  } finally {
    loading.value = false
  }
}

onMounted(() => load(typeof route.query.id === 'string' ? route.query.id : undefined))
watch(
  () => route.query.id,
  (id) => {
    if (route.path === '/editor' && typeof id === 'string' && id !== store.book?.id) load(id)
  },
)

/* ---------- saving ---------- */

const saveText = computed(() => {
  switch (store.saveStatus) {
    case 'saving':
      return 'Saving…'
    case 'unsaved':
      return 'Unsaved changes'
    case 'error':
      return `Could not save: ${store.saveError ?? 'unknown error'}`
    default:
      return 'All changes saved in this browser'
  }
})

function onBeforeUnload(event: BeforeUnloadEvent) {
  if (store.saveStatus === 'saved') return
  void store.flush()
  event.preventDefault()
}

/* ---------- applying changes ---------- */

function run(label: string, operations: Operation[], coalesceKey?: string) {
  try {
    return store.apply(label, operations, coalesceKey ? { coalesceKey } : {})
  } catch (e) {
    showError('That change was not applied', e instanceof OperationError || e instanceof Error ? e.message : String(e))
    return null
  }
}

const FIELD_LABELS: Record<string, string> = {
  title: 'Edit title',
  content: 'Edit content',
  summary: 'Edit summary',
}

function patchEntry(patch: EntryPatch, key?: string) {
  if (!entry.value) return
  const id = entry.value.id
  const label = key ? (FIELD_LABELS[key] ?? 'Edit settings') : patchLabel(patch)
  run(label, [{ type: 'update', id, patch }], key ? `${id}:${key}` : undefined)
}

function patchLabel(patch: EntryPatch): string {
  if ('keys' in patch || 'secondaryKeys' in patch) return 'Edit keywords'
  if ('tags' in patch) return 'Edit tags'
  if ('links' in patch) return 'Edit related entries'
  if ('enabled' in patch || 'constant' in patch) return 'Change activation'
  if ('content' in patch) return 'Edit content'
  if ('summarySourceHash' in patch) return 'Confirm summary'
  return 'Edit entry'
}

function updateBook(patch: BookPatch, label: string, coalesceKey?: string) {
  run(label, [{ type: 'updateBook', patch }], coalesceKey)
}

function undo() {
  const label = store.undo()
  if (label) showSuccess('Undone', label)
}
function redo() {
  const label = store.redo()
  if (label) showSuccess('Redone', label)
}

// Undo and redo apply to the lorebook everywhere, including while typing in a field
function onKeydown(event: KeyboardEvent) {
  if (!(event.ctrlKey || event.metaKey) || event.altKey || !book.value) return
  const key = event.key.toLowerCase()
  if (key === 'z' && !event.shiftKey) undo()
  else if (key === 'y' || (key === 'z' && event.shiftKey)) redo()
  else return
  event.preventDefault()
}

onMounted(() => {
  window.addEventListener('keydown', onKeydown)
  window.addEventListener('beforeunload', onBeforeUnload)
})
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown)
  window.removeEventListener('beforeunload', onBeforeUnload)
  void store.flush()
})

// An undo can remove the entry that is open
watch(
  () => [book.value, selectedId.value] as const,
  ([b, id]) => {
    if (b && id && !b.entries[id]) selectedId.value = null
  },
)

/* ---------- tree ---------- */

function select(id: string) {
  selectedId.value = id
  showEntryOnSmall.value = true
  if (book.value) expanded.value = withAncestorsExpanded(book.value, id, expanded.value)
}

function toggle(id: string) {
  const next = new Set(expanded.value)
  if (!next.delete(id)) next.add(id)
  expanded.value = next
}

function expand(id: string | null) {
  if (id === null) return
  expanded.value = new Set(expanded.value).add(id)
}

function applyMove(operation: Operation) {
  if (operation.type !== 'move') return
  if (run('Move entry', [operation])) expand(operation.parentId)
}

/* ---------- new entry ---------- */

const newOpen = ref(false)
const newParentId = ref<string | null>(null)
const newParent = computed(() => (book.value && newParentId.value ? (book.value.entries[newParentId.value] ?? null) : null))

function openNew(parentId: string | null) {
  newParentId.value = parentId
  newOpen.value = true
}

function createEntry(title: string, templateId: string | null) {
  if (!book.value) return
  const template = findTemplate(book.value, templateId)
  const fields = template ? newEntryFromTemplate(template) : {}
  if (title) fields.title = title
  const { operation, id } = createEntryOperation(newParentId.value, fields)
  newOpen.value = false
  if (run('Add entry', [operation])) {
    expand(newParentId.value)
    select(id)
  }
}

/* ---------- selected entry actions ---------- */

function duplicate() {
  if (!book.value || !entry.value) return
  const copy = duplicateEntryOperation(book.value, entry.value.id)
  if (copy && run('Duplicate entry', [copy.operation])) select(copy.id)
}

function nudge(delta: -1 | 1) {
  if (!book.value || !entry.value) return
  const siblings = buildChildIndex(book.value).get(entry.value.parentId) ?? []
  const at = siblings.findIndex((e) => e.id === entry.value!.id)
  const to = at + delta
  if (to < 0 || to >= siblings.length) return
  run('Move entry', [{ type: 'move', id: entry.value.id, parentId: entry.value.parentId, index: to }])
}

const moveToOpen = ref(false)
const moveExclude = computed(() => {
  if (!book.value || !entry.value) return new Set<string>()
  return new Set(subtreeOf(book.value, entry.value.id).map((e) => e.id))
})

function moveTo(ids: (string | null)[]) {
  moveToOpen.value = false
  if (!entry.value || ids.length !== 1) return
  const parentId = ids[0] ?? null
  if (parentId === entry.value.parentId) return
  if (run('Move entry', [{ type: 'move', id: entry.value.id, parentId }])) expand(parentId)
}

const linksOpen = ref(false)
function setLinks(ids: (string | null)[]) {
  linksOpen.value = false
  patchEntry({ links: ids.filter((id): id is string => id !== null) })
}

const toDelete = ref<typeof entry.value>(null)
function deleteEntry(mode: 'promote' | 'cascade') {
  const target = toDelete.value
  toDelete.value = null
  if (!target || !book.value) return
  const siblings = buildChildIndex(book.value).get(target.parentId) ?? []
  const at = siblings.findIndex((e) => e.id === target.id)
  const next = siblings[at + 1] ?? siblings[at - 1] ?? (target.parentId ? book.value.entries[target.parentId] : undefined)
  if (run('Delete entry', [{ type: 'delete', id: target.id, children: mode }])) selectedId.value = next?.id ?? null
}

const templateOpen = ref(false)
function saveTemplate(name: string, description: string) {
  templateOpen.value = false
  if (!book.value || !entry.value) return
  const template = templateFromEntry(entry.value, name, description)
  if (run('Save template', [{ type: 'updateBook', patch: { templates: [...book.value.templates, template] } }])) {
    showSuccess('Template saved', template.name)
  }
}

/* ---------- AI ---------- */

const aiEntryId = ref<string | null>(null)
const keywordIds = ref<string[] | null>(null)

// One change, so a single undo takes back everything that was applied
function applyDraft(id: string, patch: EntryPatch) {
  if (run('Apply AI text', [{ type: 'update', id, patch }])) aiEntryId.value = null
}

function addKeyword(id: string, keyword: string) {
  const target = book.value?.entries[id]
  if (target) run('Add keyword', [{ type: 'update', id, patch: { keys: [...target.keys, keyword] } }])
}

// Several changes as one step, so a single Undo takes them all back
function applyBatch(label: string, operations: Operation[]): boolean {
  if (!operations.length) return false
  const ok = run(label, operations) !== null
  if (ok) showSuccess('Applied', `${label}. Undo takes it back in one step.`)
  return ok
}

/* ---------- lorebook ---------- */

const settingsOpen = ref(false)

async function doExport(format: 'native' | 'sillytavern') {
  if (!book.value) return
  try {
    await store.flush()
    const filename = await exportLorebook(book.value.id, format)
    showSuccess('Exported', filename)
  } catch (e) {
    showError('Could not export', e instanceof Error ? e.message : String(e))
  }
}
</script>
