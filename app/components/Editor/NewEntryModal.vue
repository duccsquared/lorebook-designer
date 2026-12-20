<template>
  <AppModal :open="open" title="New entry" width="max-w-forms" @close="$emit('close')">
    <form id="new-entry-form" class="space-y-4" @submit.prevent="submit">
      <p class="text-secondary font-secondary text-text-muted">
        {{ parentLabel ? `Inside "${parentLabel}"` : 'At the top level' }}
      </p>
      <AppInput ref="titleInput" v-model="title" label="Title" placeholder="Untitled" />
      <AppSelect v-model="templateId" label="Start from" :options="templateOptions" />
    </form>
    <template #footer>
      <AppButton variant="ghost" @click="$emit('close')">Cancel</AppButton>
      <AppButton type="submit" form="new-entry-form">Create</AppButton>
    </template>
  </AppModal>
</template>

<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { allTemplates } from '~/lorebook/templates'
import type { Lorebook } from '~/lorebook/types'

const props = defineProps<{ open: boolean; book: Lorebook; parentLabel: string | null }>()
const emit = defineEmits<{ (e: 'close'): void; (e: 'create', title: string, templateId: string | null): void }>()

const title = ref('')
const BLANK = 'blank'
const templateId = ref<string>(BLANK)
const titleInput = ref<{ focus?: () => void } | null>(null)

const templateOptions = computed(() => [
  { label: 'Blank entry', value: BLANK },
  ...allTemplates(props.book).map((t) => ({ label: t.description ? `${t.name} — ${t.description}` : t.name, value: t.id })),
])

watch(
  () => props.open,
  async (open) => {
    if (!open) return
    title.value = ''
    templateId.value = BLANK
    await nextTick()
    titleInput.value?.focus?.()
  },
)

function submit() {
  emit('create', title.value.trim(), templateId.value === BLANK ? null : templateId.value)
}
</script>
