<template>
  <div class="mx-auto grid max-w-6xl gap-6 px-6 py-6 lg:grid-cols-2">
    <!-- Input -->
    <section class="space-y-4">
      <AppTextarea
        v-model="chat"
        label="Sample chat"
        :rows="10"
        resize="y"
        placeholder="Alice: Have you seen the moons tonight?&#10;Bob: Mystra is full."
        hint="One message per line, newest last. Write the speaker's name first if names should be able to trigger entries."
      />

      <div class="rounded-card border border-border bg-surface-1 p-4">
        <div class="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h3 class="text-heading font-heading text-text-strong">SillyTavern settings</h3>
          <button type="button" class="text-caption font-caption text-text-muted hover:text-text-strong" @click="options = { ...DEFAULT_SCAN_OPTIONS }">Reset</button>
        </div>
        <p class="mb-3 text-caption font-caption text-text-muted">
          Set these to match your World Info activation settings in SillyTavern. They are remembered in this browser.
        </p>
        <div class="grid gap-3 sm:grid-cols-2">
          <AppInput :model-value="options.scanDepth" type="number" label="Scan depth" hint="Messages searched" @update:model-value="setNumber('scanDepth', $event)" />
          <AppInput :model-value="options.tokenBudget" type="number" label="Token budget" hint="SillyTavern shows a share of the context size" @update:model-value="setNumber('tokenBudget', $event)" />
          <AppInput :model-value="options.maxRecursionSteps" type="number" label="Max recursion steps" hint="0 means no limit" @update:model-value="setNumber('maxRecursionSteps', $event)" />
          <div class="space-y-2 pt-1">
            <AppCheckbox v-model="options.recursive" label="Recursive scan" />
            <AppCheckbox v-model="options.caseSensitive" label="Case-sensitive keys" />
            <AppCheckbox v-model="options.matchWholeWords" label="Match whole words" />
          </div>
          <AppInput :model-value="options.charName" label="Character name" hint="Replaces {{char}}" @update:model-value="options.charName = String($event)" />
          <AppInput :model-value="options.userName" label="Your name" hint="Replaces {{user}}" @update:model-value="options.userName = String($event)" />
        </div>
      </div>
    </section>

    <!-- Result -->
    <section class="space-y-3" aria-live="polite">
      <div class="flex flex-wrap items-baseline justify-between gap-2">
        <h3 class="text-heading font-heading text-text-strong">{{ result.activated.length }} {{ result.activated.length === 1 ? 'entry' : 'entries' }} activated</h3>
        <span class="text-secondary font-secondary" :class="result.overflowed ? 'text-danger-text' : 'text-text-muted'">
          ~{{ result.tokens }} of {{ options.tokenBudget }} tokens{{ result.overflowed ? ' · budget reached' : '' }}
        </span>
      </div>

      <p v-if="!result.activated.length" class="text-secondary font-secondary text-text-muted">
        {{ chat.trim() ? 'No entry activates for this text.' : 'Only always-active entries show until you type some chat.' }}
      </p>
      <p v-else class="text-caption font-caption text-text-muted">In prompt order: lower "order" first.</p>

      <ol class="space-y-2">
        <li v-for="item in result.activated" :key="item.entry.id" class="rounded-card border border-border bg-surface-1 p-3">
          <div class="flex items-start justify-between gap-2">
            <button type="button" class="min-w-0 truncate text-left text-body font-body text-text-strong hover:underline" @click="$emit('open', item.entry.id)">
              {{ item.entry.title.trim() || 'Untitled' }}
            </button>
            <span class="shrink-0 text-caption font-caption text-text-muted">~{{ item.tokens }} tokens · order {{ item.entry.st.order }}</span>
          </div>
          <p class="mt-1 text-caption font-caption text-text-muted">
            <template v-if="item.reason === 'constant'">Always active</template>
            <template v-else>Matched {{ item.matched.join(', ') }}</template>
            <template v-if="item.pass > 0 && item.reason !== 'constant'"> · through another entry's text</template>
          </p>
          <p v-for="note in item.notes" :key="note" class="text-caption font-caption text-amber-700 dark:text-amber-400">{{ note }}</p>
          <details class="mt-1">
            <summary class="cursor-pointer text-caption font-caption text-text-muted">Text</summary>
            <pre class="mt-1 max-h-56 overflow-auto whitespace-pre-wrap text-secondary font-secondary text-text">{{ item.text }}</pre>
          </details>
        </li>
      </ol>

      <template v-if="result.skipped.length">
        <h3 class="pt-2 text-heading font-heading text-text-strong">Matched but left out</h3>
        <ul class="divide-y divide-border-subtle rounded-card border border-border bg-surface-1">
          <li v-for="item in result.skipped" :key="item.entry.id" class="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
            <button type="button" class="min-w-0 truncate text-left text-secondary font-secondary text-text-strong hover:underline" @click="$emit('open', item.entry.id)">
              {{ item.entry.title.trim() || 'Untitled' }}
            </button>
            <span class="text-caption font-caption text-text-muted">{{ REASONS[item.reason] }}</span>
          </li>
        </ul>
      </template>

      <p class="pt-2 text-caption font-caption text-text-muted">
        This is an estimate. Chance, inclusion groups, sticky, cooldown, similarity matching and character filters are not simulated, and token counts differ between models.
      </p>
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { DEFAULT_SCAN_OPTIONS, scanLorebook, type ScanOptions, type SkipReason } from '~/lorebook/activation'
import { countTokens } from '~/lorebook/tokens'
import type { Lorebook } from '~/lorebook/types'

const props = defineProps<{ book: Lorebook }>()
defineEmits<{ (e: 'open', id: string): void }>()

const REASONS: Record<SkipReason, string> = {
  disabled: 'Disabled',
  budget: 'Over the token budget',
  secondary: 'Secondary keywords ruled it out',
  delay: 'The chat is too short for its delay',
  probability: 'Chance is 0%',
}

const STORAGE_KEY = 'lorebook-designer:scan-options'
const chat = useState('testerChat', () => '')
const options = ref<ScanOptions>({ ...DEFAULT_SCAN_OPTIONS })

onMounted(() => {
  try {
    options.value = { ...DEFAULT_SCAN_OPTIONS, ...JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') }
  } catch {
    // Unreadable or blocked storage: keep the defaults
  }
  watch(
    options,
    (value) => {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(value))
      } catch {
        // Not being able to remember the settings is harmless
      }
    },
    { deep: true },
  )
})

function setNumber(key: 'scanDepth' | 'tokenBudget' | 'maxRecursionSteps', value: unknown) {
  const n = Number(value)
  if (value !== '' && Number.isFinite(n) && n >= 0) options.value[key] = Math.floor(n)
}

const result = computed(() => scanLorebook(props.book, chat.value, options.value, countTokens))
</script>
