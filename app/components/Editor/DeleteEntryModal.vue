<template>
  <AppModal :open="!!entry" title="Delete entry?" width="max-w-forms" @close="$emit('close')">
    <template v-if="entry">
      <p>
        "{{ entry.title.trim() || 'Untitled' }}" will be deleted. You can bring it back with Undo.
      </p>
      <div v-if="descendantCount > 0" class="mt-4 space-y-2">
        <p class="text-secondary font-secondary text-text-strong">
          It has {{ childCount }} {{ childCount === 1 ? 'child' : 'children' }}{{ descendantCount > childCount ? ` (${descendantCount} entries below it in all)` : '' }}.
        </p>
        <label class="flex cursor-pointer items-start gap-2">
          <input v-model="mode" type="radio" value="promote" class="mt-1" />
          <span class="text-secondary font-secondary">Keep them, moving them up to where this entry was</span>
        </label>
        <label class="flex cursor-pointer items-start gap-2">
          <input v-model="mode" type="radio" value="cascade" class="mt-1" />
          <span class="text-secondary font-secondary">Delete them too</span>
        </label>
      </div>
    </template>
    <template #footer>
      <AppButton variant="ghost" @click="$emit('close')">Cancel</AppButton>
      <AppButton variant="danger" @click="entry && $emit('confirm', mode)">Delete</AppButton>
    </template>
  </AppModal>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { subtreeOf } from '~/lorebook/hierarchy'
import type { Entry, Lorebook } from '~/lorebook/types'

const props = defineProps<{ book: Lorebook; entry: Entry | null }>()
defineEmits<{ (e: 'close'): void; (e: 'confirm', mode: 'promote' | 'cascade'): void }>()

const mode = ref<'promote' | 'cascade'>('promote')
watch(() => props.entry?.id, () => (mode.value = 'promote'))

const childCount = computed(() => (props.entry ? Object.values(props.book.entries).filter((e) => e.parentId === props.entry!.id).length : 0))
const descendantCount = computed(() => (props.entry ? subtreeOf(props.book, props.entry.id).length - 1 : 0))
</script>
