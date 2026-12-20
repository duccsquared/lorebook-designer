<template>
  <div class="mx-auto max-w-3xl space-y-4 px-6 py-6">
    <div>
      <h3 class="text-heading font-heading text-text-strong">
        {{ findings.length ? `${findings.length} thing${findings.length === 1 ? '' : 's'} to look at` : 'No keyword problems found' }}
      </h3>
      <p class="text-caption font-caption text-text-muted">
        Checked on your device, without AI. Disabled entries are skipped.
      </p>
    </div>

    <div v-if="silent.length" class="flex flex-wrap items-center gap-2">
      <AppButton size="sm" variant="outline" icon="lucide:sparkles" @click="$emit('suggest', silent.slice(0, MAX_KEYWORD_ENTRIES))">
        Suggest keywords for entries without any ({{ Math.min(silent.length, MAX_KEYWORD_ENTRIES) }}{{ silent.length > MAX_KEYWORD_ENTRIES ? ` of ${silent.length}` : '' }})
      </AppButton>
    </div>

    <div v-if="findings.length" class="flex flex-wrap gap-1.5">
      <button
        v-for="chip in chips"
        :key="chip.value"
        type="button"
        class="rounded-full border px-2.5 py-0.5 text-caption font-caption"
        :class="shown === chip.value ? 'border-primary bg-primary-subtle text-primary-text' : 'border-border text-text-muted hover:bg-surface-3'"
        :aria-pressed="shown === chip.value"
        @click="shown = chip.value"
      >
        {{ chip.label }} ({{ chip.count }})
      </button>
    </div>

    <ul class="space-y-2">
      <li v-for="(finding, i) in visible" :key="`${finding.title}-${i}`" class="rounded-card border border-border bg-surface-1 p-3">
        <div class="flex items-start gap-2">
          <Icon :icon="ICONS[finding.severity]" class="mt-0.5 size-4 shrink-0" :class="COLOURS[finding.severity]" />
          <div class="min-w-0">
            <p class="text-body font-body text-text-strong">{{ finding.title }}</p>
            <p class="text-caption font-caption text-text-muted">{{ finding.detail }}</p>
            <div class="mt-1.5 flex flex-wrap gap-1.5">
              <button
                v-for="entry in entriesOf(finding)"
                :key="entry.id"
                type="button"
                class="rounded-control bg-surface-3 px-2 py-0.5 text-caption font-caption text-text-strong hover:bg-surface-4"
                @click="$emit('open', entry.id)"
              >
                {{ entry.title.trim() || 'Untitled' }}
              </button>
              <span v-if="finding.entryIds.length > MAX_LISTED" class="text-caption font-caption text-text-muted">
                and {{ finding.entryIds.length - MAX_LISTED }} more
              </span>
            </div>
          </div>
        </div>
      </li>
    </ul>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { Icon } from '@iconify/vue'
import { checkKeywords, type Finding, type Severity } from '~/lorebook/checks'
import { inTreeOrder } from '~/lorebook/hierarchy'
import type { Entry, Lorebook } from '~/lorebook/types'
import { MAX_KEYWORD_ENTRIES } from '~/ai/keywords'

const props = defineProps<{ book: Lorebook }>()
defineEmits<{ (e: 'open', id: string): void; (e: 'suggest', ids: string[]): void }>()

const MAX_LISTED = 12
const ICONS: Record<Severity, string> = { problem: 'lucide:circle-alert', warning: 'lucide:triangle-alert', info: 'lucide:info' }
const COLOURS: Record<Severity, string> = { problem: 'text-danger-text', warning: 'text-amber-600 dark:text-amber-400', info: 'text-text-muted' }

const shown = ref<Severity | 'all'>('all')
const findings = computed(() => checkKeywords(props.book))
const silent = computed(() =>
  inTreeOrder(props.book)
    .filter((e) => e.enabled && !e.constant && !e.keys.some((k) => k.trim()))
    .map((e) => e.id),
)
const count = (severity: Severity) => findings.value.filter((f) => f.severity === severity).length
const chips = computed(() => [
  { value: 'all' as const, label: 'All', count: findings.value.length },
  { value: 'problem' as const, label: 'Problems', count: count('problem') },
  { value: 'warning' as const, label: 'Warnings', count: count('warning') },
  { value: 'info' as const, label: 'Notes', count: count('info') },
])
const visible = computed(() => (shown.value === 'all' ? findings.value : findings.value.filter((f) => f.severity === shown.value)))
const entriesOf = (finding: Finding) =>
  finding.entryIds.slice(0, MAX_LISTED).map((id) => props.book.entries[id]).filter((e): e is Entry => !!e)
</script>
