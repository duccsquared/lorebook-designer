<template>
  <div class="mx-auto max-w-3xl space-y-5 px-6 py-6">
    <div>
      <h2 class="text-heading font-heading text-text-strong">Organize with AI</h2>
      <p class="text-caption font-caption text-text-muted">
        The AI suggests moves, new group entries and deletions. Nothing changes until you tick what you want and apply it, and one Undo takes the whole batch back.
        Only titles and short summaries are sent (the start of the text where there is no summary).
      </p>
    </div>

    <!-- Request -->
    <section v-if="!changes" class="space-y-3">
      <div class="flex flex-wrap items-center gap-2 text-secondary font-secondary text-text">
        <span>{{ scopeRoot ? `Inside "${scopeRoot.title.trim() || 'Untitled'}"` : 'The whole lorebook' }}</span>
        <AppButton size="sm" variant="outline" :disabled="busy" @click="pickScope = true">Choose an area</AppButton>
        <AppButton v-if="scopeId" size="sm" variant="ghost" :disabled="busy" @click="scopeId = null">Whole lorebook</AppButton>
      </div>
      <AppTextarea v-model="instruction" label="What should it do?" :rows="3" resize="y" :disabled="busy" placeholder="e.g. Put each city under its country" />
      <div class="flex flex-wrap gap-1.5">
        <button
          v-for="preset in ORGANIZE_PRESETS"
          :key="preset.label"
          type="button"
          class="rounded-full border border-border px-2.5 py-0.5 text-caption font-caption text-text-muted hover:bg-surface-3 disabled:opacity-50"
          :disabled="busy"
          @click="instruction = preset.text"
        >
          {{ preset.label }}
        </button>
      </div>
      <p v-if="estimate" class="text-caption font-caption" :class="estimate.tooMany ? 'text-danger-text' : 'text-text-muted'">
        <template v-if="estimate.tooMany">{{ estimate.count }} entries is too many for one request. Choose an area to work on.</template>
        <template v-else>
          {{ estimate.count }} entries · about {{ estimate.tokens.toLocaleString() }} tokens sent<template v-if="estimate.cost !== null"> · about {{ formatDollars(estimate.cost) }}</template>
        </template>
      </p>
      <EditorAiStatus />
      <p v-if="busy" role="status" class="text-secondary font-secondary text-text-muted">
        {{ received ? `Receiving… ${received} characters` : 'Waiting for the model…' }}
      </p>
      <p v-if="error" role="alert" class="text-secondary font-secondary text-danger-text">{{ error }}</p>
      <div class="flex gap-2">
        <AppButton icon="lucide:sparkles" :loading="busy" :disabled="!canAsk" @click="ask">Suggest changes</AppButton>
        <AppButton v-if="busy" variant="ghost" @click="cancel">Stop</AppButton>
      </div>
    </section>

    <!-- Review -->
    <section v-else class="space-y-3">
      <h3 class="text-heading font-heading text-text-strong">
        {{ changes.length ? `${changes.length} suggested ${changes.length === 1 ? 'change' : 'changes'}` : 'No changes suggested' }}
      </h3>
      <p v-if="!changes.length" class="text-secondary font-secondary text-text-muted">The model thinks the structure already fits what you asked for.</p>
      <EditorChangeList v-if="changes.length" :changes="changes" :model-value="wanted" :stale="stale" :blocked="selection.blocked" @update:model-value="wanted = $event" />
      <details v-if="dropped.length" class="text-caption font-caption text-text-muted">
        <summary class="cursor-pointer">{{ dropped.length }} suggestion{{ dropped.length === 1 ? '' : 's' }} could not be used</summary>
        <ul class="mt-1 list-disc pl-5">
          <li v-for="line in dropped" :key="line">{{ line }}</li>
        </ul>
      </details>
      <p v-if="usage" class="text-caption font-caption text-text-muted">Cost ${{ usage.cost.toFixed(5) }} · {{ usage.promptTokens }} tokens in, {{ usage.completionTokens }} out</p>
      <p v-if="applyError" role="alert" class="text-secondary font-secondary text-danger-text">{{ applyError }}</p>
      <div class="flex gap-2">
        <AppButton :disabled="!selection.applied.size" @click="applySelected">Apply {{ selection.applied.size }} {{ selection.applied.size === 1 ? 'change' : 'changes' }}</AppButton>
        <AppButton variant="outline" @click="reset">{{ changes.length ? 'Discard' : 'Back' }}</AppButton>
      </div>
    </section>

    <EditorEntryPicker :open="pickScope" title="Work inside…" :book="book" @close="pickScope = false" @pick="onScope" />
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue'
import { estimateCost, formatDollars } from '~/ai/cost'
import { MAX_ORGANIZE_ENTRIES, numberEntries, organizeMessages, organizeSchema, ORGANIZE_PRESETS, resolveOrganize } from '~/ai/organize'
import { requestJson, type Usage } from '~/ai/openrouter'
import { buildOperations, effectiveSelection, staleChanges, type ProposedChange } from '~/ai/review'
import type { Operation } from '~/lorebook/operations'
import { countTokens } from '~/lorebook/tokens'
import type { Lorebook } from '~/lorebook/types'

const props = defineProps<{
  book: Lorebook
  /** Only work out the size of a request while this view is showing */
  active: boolean
  selectedId: string | null
  apply: (label: string, operations: Operation[]) => boolean
}>()

const ai = useAiStore()
onMounted(() => ai.loadModels())

const instruction = ref('')
const scopeId = ref<string | null>(null)
const pickScope = ref(false)
const changes = shallowRef<ProposedChange[] | null>(null)
const dropped = ref<string[]>([])
const wanted = ref(new Set<string>())
const usage = ref<Usage | null>(null)
const error = ref('')
const applyError = ref('')
const received = ref(0)
const controller = ref<AbortController | null>(null)
const busy = computed(() => controller.value !== null)

const scopeRoot = computed(() => (scopeId.value ? (props.book.entries[scopeId.value] ?? null) : null))

const estimate = computed(() => {
  if (!props.active || changes.value) return null
  const numbering = numberEntries(props.book, scopeRoot.value?.id ?? null)
  const count = numbering.entries.length
  if (count > MAX_ORGANIZE_ENTRIES) return { count, tokens: 0, cost: null, tooMany: true }
  const tokens = organizeMessages(props.book, numbering, instruction.value || ' ').reduce((sum, m) => sum + countTokens(m.content), 0)
  return { count, tokens, cost: estimateCost(ai.currentModel, tokens, count * 12 + 500), tooMany: false }
})
const canAsk = computed(() => ai.ready && !busy.value && instruction.value.trim() !== '' && !!estimate.value && estimate.value.count > 0 && !estimate.value.tooMany)

const stale = computed(() => (changes.value ? staleChanges(props.book, changes.value) : new Set<string>()))
const selection = computed(() => effectiveSelection(changes.value ?? [], wanted.value, stale.value))

function onScope(ids: (string | null)[]) {
  pickScope.value = false
  scopeId.value = ids[0] ?? null
}

function cancel() {
  controller.value?.abort()
  controller.value = null
}
onBeforeUnmount(cancel)

function reset() {
  changes.value = null
  dropped.value = []
  usage.value = null
  error.value = ''
  applyError.value = ''
}

async function ask() {
  const numbering = numberEntries(props.book, scopeRoot.value?.id ?? null)
  const request = new AbortController()
  controller.value = request
  error.value = ''
  received.value = 0
  try {
    const result = await requestJson({
      apiKey: ai.apiKey,
      model: ai.model,
      messages: organizeMessages(props.book, numbering, instruction.value),
      schemaName: 'organize',
      schema: organizeSchema,
      signal: request.signal,
      onProgress: (n) => (received.value = n),
    })
    if (request.signal.aborted) return
    const resolved = resolveOrganize(props.book, numbering, result.data)
    changes.value = resolved.changes
    dropped.value = resolved.dropped
    wanted.value = new Set(resolved.changes.filter((c) => c.defaultAccepted).map((c) => c.id))
    usage.value = result.usage
  } catch (e) {
    if (!request.signal.aborted) error.value = e instanceof Error ? e.message : String(e)
  } finally {
    if (controller.value === request) controller.value = null
  }
}

function applySelected() {
  if (!changes.value) return
  applyError.value = ''
  const { operations } = buildOperations(props.book, changes.value, selection.value.applied)
  if (props.apply('AI organize', operations)) reset()
  else applyError.value = 'The changes could not be applied together. Nothing was changed.'
}
</script>
