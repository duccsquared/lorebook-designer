<template>
  <div class="mx-auto max-w-3xl space-y-5 px-6 py-6">
    <div>
      <h2 class="text-heading font-heading text-text-strong">Consistency check</h2>
      <p class="text-caption font-caption text-text-muted">
        The AI reads groups of related entries (parent and children, linked entries, and entries that mention each other) and reports statements that cannot both be true.
        Every quote is checked against the entry text, and anything it cannot find is left out.
        <strong class="text-text-strong">It can miss contradictions between entries that never share a group.</strong>
      </p>
    </div>

    <section class="space-y-3">
      <AppCheckbox v-if="selectedId" v-model="aroundSelected" :disabled="busy" :label="`Only around the selected entry, “${selectedTitle}”, and what is under it`" />

      <div v-if="plan && !busy" class="text-secondary font-secondary text-text">
        <template v-if="!plan.groups.length">No related entries were found to compare.</template>
        <template v-else>
          {{ plan.groups.length }} group{{ plan.groups.length === 1 ? '' : 's' }} of related entries · about {{ plan.tokens.toLocaleString() }} tokens sent<template v-if="plan.cost !== null"> · about {{ formatDollars(plan.cost) }}</template>
          <p v-if="plan.uncovered" class="text-caption font-caption text-text-muted">
            {{ plan.uncovered }} of {{ plan.relationships }} relationships between entries are left out to keep the check to {{ MAX_GROUPS }} groups.
          </p>
        </template>
      </div>
      <p v-if="running" role="status" class="text-secondary font-secondary text-text-muted">Checking group {{ progress }} of {{ plan?.groups.length }}…</p>
      <EditorAiStatus />
      <p v-if="error" role="alert" class="text-secondary font-secondary text-danger-text">{{ error }}</p>

      <div class="flex flex-wrap gap-2">
        <AppButton v-if="!plan || !plan.groups.length" variant="outline" :disabled="busy" :loading="planning" @click="makePlan">Plan the check</AppButton>
        <template v-else>
          <AppButton icon="lucide:sparkles" :loading="running" :disabled="!ai.ready || running" @click="run">{{ done ? 'Check again' : 'Start the check' }}</AppButton>
          <AppButton v-if="running" variant="ghost" @click="cancel">Stop</AppButton>
          <AppButton v-else variant="ghost" @click="plan = null">Change what is checked</AppButton>
        </template>
      </div>
    </section>

    <!-- Findings -->
    <section v-if="done || findings.length" class="space-y-3">
      <h3 class="text-heading font-heading text-text-strong">
        {{ findings.length ? `${findings.length} possible contradiction${findings.length === 1 ? '' : 's'}` : 'No contradictions found' }}
      </h3>
      <p v-if="!findings.length && done && !running" class="text-secondary font-secondary text-text-muted">
        Checked {{ checked }} group{{ checked === 1 ? '' : 's' }}. That is not a guarantee: entries that never shared a group were not compared.
      </p>
      <p v-if="dropped" class="text-caption font-caption text-text-muted">
        {{ dropped }} possible problem{{ dropped === 1 ? ' was' : 's were' }} left out because a quoted passage could not be found in its entry.
      </p>

      <ul class="space-y-3">
        <li v-for="finding in findings" :key="finding.id" class="space-y-2 rounded-card border border-border bg-surface-1 p-3">
          <div class="flex items-start justify-between gap-2">
            <p class="text-body font-body text-text-strong">{{ finding.description }}</p>
            <button type="button" class="shrink-0 text-caption font-caption text-text-muted hover:text-text-strong" @click="dismiss(finding.id)">Dismiss</button>
          </div>
          <ul class="space-y-1.5">
            <li v-for="(quote, i) in finding.quotes" :key="i">
              <button type="button" class="text-caption font-caption text-primary-text hover:underline" @click="$emit('open', quote.entryId)">
                {{ titleOf(quote.entryId) }}
              </button>
              <blockquote class="border-l-2 border-border pl-3 text-secondary font-secondary text-text">{{ quote.quote }}</blockquote>
            </li>
          </ul>
          <div v-if="finding.fix" class="rounded-input border border-border bg-surface-0 p-2">
            <AppCheckbox
              :model-value="wanted.has(finding.id)"
              :disabled="stale.has(finding.id)"
              :label="`Suggested fix in “${titleOf(finding.fix.entryId)}”`"
              @update:model-value="toggle(finding.id, $event)"
            />
            <div class="mt-2 grid gap-2 sm:grid-cols-2">
              <div v-for="side in ['original', 'replacement'] as const" :key="side" class="min-w-0">
                <p class="text-caption font-caption text-text-muted">{{ side === 'original' ? 'Now' : 'Would become' }}</p>
                <p class="whitespace-pre-wrap break-words rounded-input bg-surface-1 p-2 text-secondary font-secondary text-text">{{ finding.fix[side] }}</p>
              </div>
            </div>
            <p v-if="stale.has(finding.id)" class="mt-1 text-caption font-caption text-amber-700 dark:text-amber-400">Out of date: that passage has been edited since.</p>
            <p v-else class="mt-1 text-caption font-caption text-text-muted">The model may have picked the wrong side. Check which statement is right before ticking.</p>
          </div>
          <p v-else class="text-caption font-caption text-text-muted">No fix suggested. Open an entry above to decide which statement is right.</p>
        </li>
      </ul>

      <p v-if="usage.cost" class="text-caption font-caption text-text-muted">Cost so far ${{ usage.cost.toFixed(5) }}</p>
      <p v-if="applyError" role="alert" class="text-secondary font-secondary text-danger-text">{{ applyError }}</p>
      <AppButton v-if="fixCount" :disabled="!selection.applied.size" @click="applySelected">
        Apply {{ selection.applied.size }} {{ selection.applied.size === 1 ? 'fix' : 'fixes' }}
      </AppButton>
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue'
import { consistencyMessages, consistencySchema, mergeFindings, planGroups, verifyFindings, type Finding, type GroupPlan } from '~/ai/consistency'
import { estimateCost, formatDollars } from '~/ai/cost'
import { requestJson, type Usage } from '~/ai/openrouter'
import { buildOperations, effectiveSelection, staleChanges, type ProposedChange } from '~/ai/review'
import { subtreeOf } from '~/lorebook/hierarchy'
import type { Operation } from '~/lorebook/operations'
import { countTokens } from '~/lorebook/tokens'
import type { Lorebook } from '~/lorebook/types'

const props = defineProps<{
  book: Lorebook
  selectedId: string | null
  apply: (label: string, operations: Operation[]) => boolean
}>()
defineEmits<{ (e: 'open', id: string): void }>()

const MAX_GROUPS = 40
const ai = useAiStore()
onMounted(() => ai.loadModels())

const aroundSelected = ref(false)
const plan = shallowRef<(GroupPlan & { tokens: number; cost: number | null }) | null>(null)
const planning = ref(false)
const running = ref(false)
const done = ref(false)
const progress = ref(0)
const checked = ref(0)
const findings = shallowRef<Finding[]>([])
const dropped = ref(0)
const usage = ref<Usage>({ promptTokens: 0, completionTokens: 0, cost: 0 })
const error = ref('')
const applyError = ref('')
const wanted = ref(new Set<string>())
const controller = ref<AbortController | null>(null)
const busy = computed(() => running.value || planning.value)

const titleOf = (id: string) => props.book.entries[id]?.title.trim() || 'Untitled'
const selectedTitle = computed(() => (props.selectedId ? titleOf(props.selectedId) : ''))

async function makePlan() {
  planning.value = true
  error.value = ''
  // Let the button show that it is working before the (brief) heavy work begins
  await new Promise((resolve) => setTimeout(resolve, 20))
  try {
    const focus = aroundSelected.value && props.selectedId ? new Set(subtreeOf(props.book, props.selectedId).map((e) => e.id)) : null
    const result = planGroups(props.book, { focus, maxGroups: MAX_GROUPS })
    const tokens = result.groups.reduce((sum, ids) => sum + consistencyMessages(props.book, ids).reduce((n, m) => n + countTokens(m.content), 0), 0)
    plan.value = { ...result, tokens, cost: estimateCost(ai.currentModel, tokens, result.groups.length * 400) }
  } finally {
    planning.value = false
  }
}

function cancel() {
  controller.value?.abort()
}
onBeforeUnmount(cancel)

async function run() {
  if (!plan.value) return
  const groups = plan.value.groups
  const request = new AbortController()
  controller.value = request
  running.value = true
  done.value = false
  error.value = ''
  findings.value = []
  wanted.value = new Set()
  dropped.value = 0
  checked.value = 0
  usage.value = { promptTokens: 0, completionTokens: 0, cost: 0 }
  try {
    for (const [i, ids] of groups.entries()) {
      progress.value = i + 1
      const result = await requestJson({
        apiKey: ai.apiKey,
        model: ai.model,
        messages: consistencyMessages(props.book, ids),
        schemaName: 'consistency',
        schema: consistencySchema,
        signal: request.signal,
      })
      const verified = verifyFindings(props.book, ids, result.data)
      findings.value = mergeFindings([...findings.value, ...verified.findings])
      dropped.value += verified.dropped
      checked.value++
      usage.value = {
        promptTokens: usage.value.promptTokens + result.usage.promptTokens,
        completionTokens: usage.value.completionTokens + result.usage.completionTokens,
        cost: usage.value.cost + result.usage.cost,
      }
    }
  } catch (e) {
    if (!request.signal.aborted) error.value = `${e instanceof Error ? e.message : String(e)} Findings from the groups already checked are kept below.`
  } finally {
    running.value = false
    done.value = true
    controller.value = null
  }
}

/* ---------- fixes go through the same review as organizer changes ---------- */

const changes = computed<ProposedChange[]>(() =>
  findings.value.flatMap((f) =>
    f.fix
      ? [
          {
            id: f.id,
            kind: 'edit' as const,
            title: `Change "${titleOf(f.fix.entryId)}"`,
            detail: '',
            reason: f.description,
            operations: [],
            edit: f.fix,
            dependsOn: [],
            defaultAccepted: false,
            expect: [],
          },
        ]
      : [],
  ),
)
const fixCount = computed(() => changes.value.length)
const stale = computed(() => staleChanges(props.book, changes.value))
const selection = computed(() => effectiveSelection(changes.value, wanted.value, stale.value))

function toggle(id: string, on: boolean) {
  const next = new Set(wanted.value)
  if (on) next.add(id)
  else next.delete(id)
  wanted.value = next
}

function dismiss(id: string) {
  findings.value = findings.value.filter((f) => f.id !== id)
  toggle(id, false)
}

function applySelected() {
  applyError.value = ''
  const { operations, skipped } = buildOperations(props.book, changes.value, selection.value.applied)
  if (!operations.length) {
    applyError.value = 'None of the fixes could be applied.'
    return
  }
  if (!props.apply('AI consistency fixes', operations)) {
    applyError.value = 'The fixes could not be applied together. Nothing was changed.'
    return
  }
  const gone = new Set([...selection.value.applied].filter((id) => !skipped.some((s) => s.change.id === id)))
  findings.value = findings.value.filter((f) => !gone.has(f.id))
  wanted.value = new Set([...wanted.value].filter((id) => !gone.has(id)))
}
</script>
