<template>
  <AppModal :open="open" :title="title" width="max-w-forms" @close="$emit('close')">
    <AppInput v-model="query" type="search" size="sm" placeholder="Search entries" clearable aria-label="Search entries" />
    <ul class="mt-3 max-h-80 overflow-y-auto rounded-input border border-border">
      <li v-if="allowRoot && !query" class="border-b border-border-subtle">
        <button type="button" class="w-full px-3 py-2 text-left text-secondary font-secondary text-text-strong hover:bg-surface-3" @click="pickRoot">
          Top level (no parent)
        </button>
      </li>
      <li v-for="item in items" :key="item.id" class="border-b border-border-subtle last:border-b-0">
        <label v-if="multiple" class="flex cursor-pointer items-center gap-2 px-3 py-2 hover:bg-surface-3">
          <input type="checkbox" class="size-4" :checked="picked.has(item.id)" @change="toggle(item.id)" />
          <span class="min-w-0 truncate text-secondary font-secondary text-text-strong" :title="item.label">{{ item.label }}</span>
        </label>
        <button v-else type="button" class="w-full truncate px-3 py-2 text-left text-secondary font-secondary text-text-strong hover:bg-surface-3" :title="item.label" @click="pickOne(item.id)">
          {{ item.label }}
        </button>
      </li>
      <li v-if="!items.length" class="px-3 py-6 text-center text-secondary font-secondary text-text-muted">Nothing matches.</li>
    </ul>
    <template v-if="multiple" #footer>
      <AppButton variant="ghost" @click="$emit('close')">Cancel</AppButton>
      <AppButton @click="$emit('pick', [...picked])">Done</AppButton>
    </template>
  </AppModal>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { pathLabel } from '~/lorebook/commands'
import { inTreeOrder } from '~/lorebook/hierarchy'
import type { Lorebook } from '~/lorebook/types'

const props = defineProps<{
  open: boolean
  title: string
  book: Lorebook
  /** Entries that cannot be chosen */
  exclude?: Set<string>
  multiple?: boolean
  /** Choose several: the ones that start ticked */
  selected?: string[]
  /** Offer "Top level" (for choosing a parent) */
  allowRoot?: boolean
}>()
const emit = defineEmits<{ (e: 'close'): void; (e: 'pick', ids: (string | null)[]): void }>()

const query = ref('')
const picked = ref(new Set<string>())

watch(
  () => props.open,
  (open) => {
    if (!open) return
    query.value = ''
    picked.value = new Set(props.selected ?? [])
  },
  { immediate: true },
)

const items = computed(() => {
  if (!props.open) return []
  const words = query.value.toLowerCase().split(/\s+/).filter(Boolean)
  return inTreeOrder(props.book)
    .filter((entry) => !props.exclude?.has(entry.id))
    .map((entry) => ({ id: entry.id, label: pathLabel(props.book, entry) }))
    .filter((item) => words.every((word) => item.label.toLowerCase().includes(word)))
})

function toggle(id: string) {
  const next = new Set(picked.value)
  if (!next.delete(id)) next.add(id)
  picked.value = next
}
const pickOne = (id: string) => emit('pick', [id])
const pickRoot = () => emit('pick', [null])
</script>
