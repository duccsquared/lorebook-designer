<template>
  <div class="flex h-full min-h-0 flex-col">
    <!-- Search and filters -->
    <div class="shrink-0 space-y-2 border-b border-border-subtle p-3">
      <AppInput
        :model-value="filters.query"
        type="search"
        size="sm"
        placeholder="Search entries"
        clearable
        aria-label="Search entries"
        @update:model-value="setFilter('query', $event)"
        @clear="setFilter('query', '')"
      />
      <div class="flex flex-wrap gap-1.5">
        <button
          v-for="chip in chips"
          :key="chip.key"
          type="button"
          class="rounded-full border px-2.5 py-0.5 text-caption font-caption transition-colors duration-hover ease-out"
          :class="filters[chip.key] ? 'border-primary bg-primary-subtle text-primary-text' : 'border-border text-text-muted hover:bg-surface-3'"
          :aria-pressed="filters[chip.key]"
          @click="setFilter(chip.key, !filters[chip.key])"
        >
          {{ chip.label }}
        </button>
        <select
          v-if="tags.length"
          :value="filters.tag ?? ''"
          class="rounded-full border border-border bg-surface-1 px-2 py-0.5 text-caption font-caption text-text-muted"
          aria-label="Filter by tag"
          @change="setFilter('tag', $event.target.value || null)"
        >
          <option value="">Any tag</option>
          <option v-for="tag in tags" :key="tag" :value="tag">{{ tag }}</option>
        </select>
      </div>
      <div class="flex items-center justify-between text-caption font-caption text-text-muted">
        <span>
          <template v-if="result">{{ result.matches.size }} of {{ total }} entries</template>
          <template v-else>{{ total }} {{ total === 1 ? 'entry' : 'entries' }}</template>
        </span>
        <span class="flex gap-2">
          <button v-if="active" type="button" class="hover:text-text-strong" @click="$emit('clear-filters')">Clear</button>
          <button v-if="!active && anyParents" type="button" class="hover:text-text-strong" @click="$emit('expand-all')">Expand all</button>
          <button v-if="!active && anyParents" type="button" class="hover:text-text-strong" @click="$emit('collapse-all')">Collapse all</button>
        </span>
      </div>
    </div>

    <!-- Tree -->
    <div
      class="min-h-0 flex-1 overflow-y-auto py-1"
      role="tree"
      aria-label="Entries"
      @dragover.prevent="onContainerDragOver"
      @drop.prevent="onContainerDrop"
      @dragleave="onContainerLeave"
    >
      <div
        v-for="row in rows"
        :key="row.entry.id"
        :ref="(el) => setRowRef(row.entry.id, el)"
        role="treeitem"
        :aria-selected="row.entry.id === selectedId"
        :aria-expanded="row.hasChildren ? row.expanded : undefined"
        :aria-level="row.depth + 1"
        draggable="true"
        tabindex="-1"
        class="group relative mx-1 flex cursor-pointer items-center gap-1 rounded-control py-1 pr-1 text-secondary font-secondary transition-colors duration-hover ease-out"
        :class="rowClass(row)"
        :style="{ paddingLeft: `${row.depth * 16 + 4}px` }"
        @click="$emit('select', row.entry.id)"
        @dragstart="onDragStart($event, row.entry.id)"
        @dragend="resetDrag"
        @dragover.prevent.stop="onRowDragOver($event, row.entry.id)"
        @drop.prevent.stop="onRowDrop"
      >
        <button
          v-if="row.hasChildren"
          type="button"
          class="flex size-5 shrink-0 items-center justify-center rounded text-text-muted hover:bg-surface-4"
          :aria-label="row.expanded ? 'Collapse' : 'Expand'"
          tabindex="-1"
          @click.stop="$emit('toggle', row.entry.id)"
        >
          <Icon :icon="row.expanded ? 'lucide:chevron-down' : 'lucide:chevron-right'" class="size-4" />
        </button>
        <span v-else class="size-5 shrink-0" />

        <span class="min-w-0 flex-1 truncate" :class="row.entry.enabled ? '' : 'italic opacity-60'">
          {{ row.entry.title.trim() || 'Untitled' }}
        </span>

        <span v-if="row.hasChildren" class="shrink-0 text-caption text-text-subtle">{{ row.childCount }}</span>
        <Icon
          v-if="row.entry.constant"
          icon="lucide:pin"
          class="size-3.5 shrink-0 text-text-muted"
          title="Always active"
        />
        <span
          v-if="statuses.get(row.entry.id) === 'stale'"
          class="size-2 shrink-0 rounded-full bg-amber-500"
          title="Summary is out of date"
        />
        <button
          type="button"
          class="flex size-5 shrink-0 items-center justify-center rounded text-text-muted opacity-0 hover:bg-surface-4 hover:text-text-strong focus:opacity-100 group-hover:opacity-100"
          aria-label="Add a child entry"
          title="Add a child entry"
          tabindex="-1"
          @click.stop="$emit('add', row.entry.id)"
        >
          <Icon icon="lucide:plus" class="size-4" />
        </button>

        <span
          v-if="drop && drop.id === row.entry.id && drop.position !== 'inside'"
          class="pointer-events-none absolute right-1 left-1 h-0.5 rounded bg-primary"
          :class="drop.position === 'before' ? 'top-0' : 'bottom-0'"
        />
      </div>

      <p v-if="!rows.length" class="px-4 py-8 text-center text-secondary font-secondary text-text-muted">
        <template v-if="active">Nothing matches.</template>
        <template v-else>No entries yet. Add the first one below.</template>
      </p>
      <!-- Dropping here puts an entry at the end of the top level -->
      <div class="h-10" />
    </div>

    <div class="shrink-0 border-t border-border-subtle p-3">
      <AppButton class="w-full" variant="outline" icon="lucide:plus" @click="$emit('add', null)">New entry</AppButton>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { Icon } from '@iconify/vue'
import { buildChildIndex } from '~/lorebook/hierarchy'
import { NO_FILTERS, hasActiveFilters, allTags, searchEntries, type EntryFilters } from '~/lorebook/search'
import { summaryStatuses } from '~/lorebook/summary'
import { dropToOperation, flattenTree, parentIds, type DropPosition } from '~/lorebook/tree'
import type { Operation } from '~/lorebook/operations'
import type { Lorebook } from '~/lorebook/types'

const props = defineProps<{
  book: Lorebook
  selectedId: string | null
  expanded: Set<string>
  filters: EntryFilters
}>()
const emit = defineEmits<{
  (e: 'select', id: string): void
  (e: 'toggle', id: string): void
  (e: 'add', parentId: string | null): void
  (e: 'move', operation: Operation): void
  (e: 'update:filters', filters: EntryFilters): void
  (e: 'clear-filters'): void
  (e: 'expand-all'): void
  (e: 'collapse-all'): void
}>()

const chips: { key: 'constant' | 'disabled' | 'noKeywords' | 'staleSummary'; label: string }[] = [
  { key: 'constant', label: 'Always on' },
  { key: 'disabled', label: 'Disabled' },
  { key: 'noKeywords', label: 'No keywords' },
  { key: 'staleSummary', label: 'Stale summary' },
]

const index = computed(() => buildChildIndex(props.book))
const result = computed(() => searchEntries(props.book, props.filters))
const rows = computed(() => flattenTree(props.book, props.expanded, result.value?.visible ?? null, index.value))
const statuses = computed(() => summaryStatuses(props.book))
const tags = computed(() => allTags(props.book))
const total = computed(() => Object.keys(props.book.entries).length)
const active = computed(() => hasActiveFilters(props.filters))
const anyParents = computed(() => parentIds(props.book).size > 0)

function setFilter<K extends keyof EntryFilters>(key: K, value: EntryFilters[K]) {
  emit('update:filters', { ...NO_FILTERS, ...props.filters, [key]: value })
}

function rowClass(row: { entry: { id: string }; }) {
  const isMatch = result.value?.matches.has(row.entry.id)
  return [
    row.entry.id === props.selectedId ? 'bg-primary-subtle text-primary-text' : 'text-text hover:bg-surface-3',
    result.value && !isMatch ? 'opacity-60' : '',
    drop.value?.id === row.entry.id && drop.value.position === 'inside' ? 'ring-2 ring-primary ring-inset' : '',
    dragId.value === row.entry.id ? 'opacity-40' : '',
  ]
}

/* ---- keep the selected row in view ---- */
const rowRefs = new Map<string, HTMLElement>()
function setRowRef(id: string, el: unknown) {
  if (el instanceof HTMLElement) rowRefs.set(id, el)
  else rowRefs.delete(id)
}
watch(
  () => props.selectedId,
  async (id) => {
    if (!id) return
    await nextTick()
    rowRefs.get(id)?.scrollIntoView({ block: 'nearest' })
  },
)

/* ---- drag and drop ---- */
const dragId = ref<string | null>(null)
const drop = ref<{ id: string | null; position: DropPosition } | null>(null)

function onDragStart(event: DragEvent, id: string) {
  dragId.value = id
  event.dataTransfer?.setData('text/plain', id)
  if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move'
}

function resetDrag() {
  dragId.value = null
  drop.value = null
}

function onRowDragOver(event: DragEvent, id: string) {
  if (!dragId.value) return
  const target = event.currentTarget as HTMLElement
  const box = target.getBoundingClientRect()
  const fraction = (event.clientY - box.top) / box.height
  // Inside the middle half, before/after in the top and bottom quarter
  const position: DropPosition = fraction < 0.25 ? 'before' : fraction > 0.75 ? 'after' : 'inside'
  drop.value = dropToOperation(props.book, dragId.value, id, position) ? { id, position } : null
  if (event.dataTransfer) event.dataTransfer.dropEffect = drop.value ? 'move' : 'none'
}

function onRowDrop() {
  commitDrop()
}

function onContainerDragOver(event: DragEvent) {
  if (!dragId.value) return
  drop.value = dropToOperation(props.book, dragId.value, null, 'inside') ? { id: null, position: 'inside' } : null
  if (event.dataTransfer) event.dataTransfer.dropEffect = drop.value ? 'move' : 'none'
}

function onContainerDrop() {
  commitDrop()
}

function onContainerLeave(event: DragEvent) {
  const container = event.currentTarget as HTMLElement
  if (!container.contains(event.relatedTarget as Node | null)) drop.value = null
}

function commitDrop() {
  const id = dragId.value
  const target = drop.value
  resetDrag()
  if (!id || !target) return
  const operation = dropToOperation(props.book, id, target.id, target.position)
  if (operation) emit('move', operation)
}
</script>
