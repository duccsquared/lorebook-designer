<template>
  <AppModal :open="!!entryId" title="Write with AI" width="max-w-settings" :dismissible="!busy && !draft" @close="onDismiss">
    <div v-if="entry" class="space-y-4">
      <!-- Request -->
      <template v-if="!draft">
        <AppTextarea v-model="instruction" label="What should it do?" :rows="3" resize="y" :disabled="busy" :placeholder="entry.content.trim() ? 'e.g. Shorten this and add how they treat outsiders' : 'e.g. A port city known for its glass trade'" />
        <fieldset class="flex flex-wrap gap-x-4 gap-y-1" :disabled="busy">
          <legend class="mb-1 text-secondary font-secondary text-text-strong">Change</legend>
          <AppCheckbox v-for="field in DRAFT_FIELDS" :key="field.value" v-model="fields" :value="field.value" :label="field.label" />
        </fieldset>
        <details class="text-caption font-caption text-text-muted">
          <summary class="cursor-pointer">Sent along with the entry ({{ context.length }} parts, ~{{ promptTokens }} tokens in all)</summary>
          <div v-for="part in context" :key="part.label" class="mt-2">
            <p class="text-text-strong">{{ part.label }}</p>
            <p class="max-h-24 overflow-auto whitespace-pre-wrap">{{ part.text }}</p>
          </div>
        </details>
        <EditorAiStatus />
        <p v-if="busy" role="status" class="text-secondary font-secondary text-text-muted">
          {{ received ? `Receiving… ${received} characters` : 'Waiting for the model…' }}
        </p>
        <p v-if="error" role="alert" class="text-secondary font-secondary text-danger-text">{{ error }}</p>
      </template>

      <!-- Review -->
      <template v-else>
        <p v-if="stale" role="alert" class="text-secondary font-secondary text-danger-text">
          The entry has changed since this was generated. Applying will overwrite the ticked fields.
        </p>
        <p v-if="!offered.length" class="text-secondary font-secondary">The model did not change anything you asked for.</p>
        <div v-for="field in offered" :key="field" class="rounded-card border border-border p-3">
          <AppCheckbox v-model="accepted" :value="field" :label="`Use the new ${labelOf(field).toLowerCase()}`" />
          <div class="mt-2 grid gap-3 sm:grid-cols-2">
            <div v-for="side in ['Before', 'After']" :key="side" class="min-w-0">
              <p class="text-caption font-caption text-text-muted">{{ side }}</p>
              <p class="max-h-56 overflow-auto whitespace-pre-wrap break-words rounded-input bg-surface-1 p-2 text-secondary font-secondary text-text">{{ shown(side === 'Before' ? entry : draft, field) || '(empty)' }}</p>
            </div>
          </div>
        </div>
        <p v-if="dropsChildren" class="text-secondary font-secondary text-amber-700 dark:text-amber-400">
          The new content removes <code>{{ CHILDREN_PLACEHOLDER }}</code>, so child summaries would no longer be included.
        </p>
        <p v-if="usage" class="text-caption font-caption text-text-muted">
          Cost ${{ usage.cost.toFixed(5) }} · {{ usage.promptTokens }} tokens in, {{ usage.completionTokens }} out
        </p>
      </template>
    </div>
    <template #footer>
      <template v-if="!draft">
        <AppButton variant="ghost" @click="busy ? cancel() : close()">{{ busy ? 'Stop' : 'Cancel' }}</AppButton>
        <AppButton icon="lucide:sparkles" :loading="busy" :disabled="!ai.ready || !instruction.trim() || !fields.length" @click="generate">Generate</AppButton>
      </template>
      <template v-else>
        <AppButton variant="ghost" @click="close">Discard</AppButton>
        <AppButton variant="outline" @click="draft = null">Try again</AppButton>
        <AppButton :disabled="!accepted.length" @click="apply">Apply</AppButton>
      </template>
    </template>
  </AppModal>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { changedFields, DRAFT_FIELDS, draftMessages, draftSchema, draftToPatch, entryContext, type DraftField, type EntryDraft } from '~/ai/entryDraft'
import { requestJson, type Usage } from '~/ai/openrouter'
import { CHILDREN_PLACEHOLDER, hasPlaceholder } from '~/lorebook/hierarchy'
import type { EntryPatch } from '~/lorebook/operations'
import { countTokens } from '~/lorebook/tokens'
import type { Entry, Lorebook } from '~/lorebook/types'

const props = defineProps<{ book: Lorebook; entryId: string | null }>()
const emit = defineEmits<{ (e: 'close'): void; (e: 'apply', id: string, patch: EntryPatch): void }>()

const ai = useAiStore()
const instruction = ref('')
const fields = ref<DraftField[]>([])
const draft = ref<EntryDraft | null>(null)
const accepted = ref<DraftField[]>([])
const usage = ref<Usage | null>(null)
const error = ref('')
const received = ref(0)
const controller = ref<AbortController | null>(null)
/** The entry as it was when the request was made */
const sent = shallowRef<Entry | null>(null)

const busy = computed(() => controller.value !== null)
const entry = computed(() => (props.entryId ? (props.book.entries[props.entryId] ?? null) : null))
const context = computed(() => (entry.value ? entryContext(props.book, entry.value) : []))
const promptTokens = computed(() =>
  entry.value ? draftMessages(props.book, entry.value, instruction.value, fields.value).reduce((sum, m) => sum + countTokens(m.content), 0) : 0,
)
const offered = computed(() => (sent.value && draft.value ? changedFields(sent.value, draft.value, fields.value) : []))
const stale = computed(() => !!entry.value && !!sent.value && entry.value !== sent.value)
const dropsChildren = computed(
  () => !!sent.value && !!draft.value && accepted.value.includes('content') && hasPlaceholder(sent.value.content) && !hasPlaceholder(draft.value.content),
)

const labelOf = (field: DraftField) => DRAFT_FIELDS.find((f) => f.value === field)!.label
const shown = (source: Entry | EntryDraft, field: DraftField) => (field === 'keys' ? source.keys.join(', ') : source[field])

function cancel() {
  controller.value?.abort()
  controller.value = null
}

function close() {
  cancel()
  emit('close')
}

// A stray click outside must not stop a request or throw away a draft that cost money
function onDismiss() {
  if (!busy.value && !draft.value) close()
}

watch(
  () => props.entryId,
  () => {
    cancel()
    draft.value = null
    error.value = ''
    instruction.value = ''
    fields.value = entry.value?.content.trim() ? ['content', 'summary'] : ['content', 'summary', 'keys']
  },
  { immediate: true },
)
onBeforeUnmount(cancel)

async function generate() {
  const target = entry.value
  if (!target) return
  const request = new AbortController()
  controller.value = request
  error.value = ''
  received.value = 0
  try {
    const result = await requestJson({
      apiKey: ai.apiKey,
      model: ai.model,
      messages: draftMessages(props.book, target, instruction.value, fields.value),
      schemaName: 'lorebook_entry',
      schema: draftSchema,
      signal: request.signal,
      onProgress: (n) => (received.value = n),
    })
    if (request.signal.aborted) return
    sent.value = target
    draft.value = result.data
    usage.value = result.usage
    accepted.value = changedFields(target, result.data, fields.value)
  } catch (e) {
    if (!request.signal.aborted) error.value = e instanceof Error ? e.message : String(e)
  } finally {
    if (controller.value === request) controller.value = null
  }
}

function apply() {
  if (!entry.value || !draft.value) return
  const ticked = accepted.value.filter((f) => offered.value.includes(f))
  emit('apply', entry.value.id, draftToPatch(props.book, entry.value, draft.value, ticked))
}
</script>
