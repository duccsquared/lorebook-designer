<template>
  <AppModal :open="!!ids" title="Suggest keywords" width="max-w-settings" :dismissible="!busy" @close="close">
    <div v-if="ids" class="space-y-4">
      <p class="text-secondary font-secondary">
        {{ ids.length === 1 ? `For "${titleOf(ids[0]!)}"` : `For ${ids.length} entries` }}. Click a suggestion to add it.
      </p>
      <EditorAiStatus />
      <p v-if="busy" role="status" class="text-secondary font-secondary">Asking the model…</p>
      <p v-if="error" role="alert" class="text-secondary font-secondary text-danger-text">{{ error }}</p>
      <p v-if="suggestions && !suggestions.length" class="text-secondary font-secondary">The model had no new keywords to suggest.</p>
      <div v-for="group in groups" :key="group.id">
        <h3 v-if="ids.length > 1" class="mb-1 text-secondary font-secondary text-text-strong">{{ titleOf(group.id) }}</h3>
        <ul class="flex flex-wrap gap-1.5">
          <li v-for="item in group.items" :key="item.keyword">
            <button
              type="button"
              class="rounded-control border px-2 py-1 text-left text-secondary font-secondary"
              :class="added(item) ? 'border-primary bg-primary-subtle text-primary-text' : 'border-border hover:bg-surface-3'"
              :disabled="added(item)"
              @click="$emit('add', item.entryId, item.keyword)"
            >
              <span class="text-text-strong">{{ added(item) ? '✓' : '+' }} {{ item.keyword }}</span>
              <span class="block text-caption font-caption text-text-muted">{{ item.reason }}</span>
            </button>
          </li>
        </ul>
      </div>
      <p v-if="usage" class="text-caption font-caption text-text-muted">Cost ${{ usage.cost.toFixed(5) }}</p>
    </div>
    <template #footer>
      <AppButton variant="ghost" @click="close">{{ busy ? 'Stop' : 'Done' }}</AppButton>
      <AppButton icon="lucide:sparkles" :loading="busy" :disabled="!ai.ready" @click="ask">{{ suggestions ? 'Ask again' : 'Suggest' }}</AppButton>
    </template>
  </AppModal>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { keywordMessages, keywordSchema, suggestionsFrom, type Suggestion } from '~/ai/keywords'
import { requestJson, type Usage } from '~/ai/openrouter'
import type { Lorebook } from '~/lorebook/types'

const props = defineProps<{ book: Lorebook; ids: string[] | null }>()
const emit = defineEmits<{ (e: 'close'): void; (e: 'add', id: string, keyword: string): void }>()

const ai = useAiStore()
const suggestions = ref<Suggestion[] | null>(null)
const usage = ref<Usage | null>(null)
const error = ref('')
const controller = ref<AbortController | null>(null)
const busy = computed(() => controller.value !== null)

const titleOf = (id: string) => props.book.entries[id]?.title.trim() || 'Untitled'
const added = (s: Suggestion) => !!props.book.entries[s.entryId]?.keys.some((k) => k.toLowerCase() === s.keyword.toLowerCase())
const groups = computed(() =>
  (props.ids ?? [])
    .map((id) => ({ id, items: (suggestions.value ?? []).filter((s) => s.entryId === id) }))
    .filter((g) => g.items.length),
)

function cancel() {
  controller.value?.abort()
  controller.value = null
}
function close() {
  cancel()
  emit('close')
}
watch(
  () => props.ids,
  () => {
    cancel()
    suggestions.value = null
    usage.value = null
    error.value = ''
  },
)
onBeforeUnmount(cancel)

async function ask() {
  const ids = props.ids?.filter((id) => props.book.entries[id])
  if (!ids?.length) return
  const request = new AbortController()
  controller.value = request
  error.value = ''
  try {
    const result = await requestJson({
      apiKey: ai.apiKey,
      model: ai.model,
      messages: keywordMessages(props.book, ids),
      schemaName: 'keyword_suggestions',
      schema: keywordSchema,
      signal: request.signal,
    })
    if (request.signal.aborted) return
    suggestions.value = suggestionsFrom(props.book, ids, result.data)
    usage.value = result.usage
  } catch (e) {
    if (!request.signal.aborted) error.value = e instanceof Error ? e.message : String(e)
  } finally {
    if (controller.value === request) controller.value = null
  }
}
</script>
