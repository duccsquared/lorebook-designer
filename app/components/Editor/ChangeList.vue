<template>
  <div>
    <div class="mb-2 flex flex-wrap gap-3 text-caption font-caption text-text-muted">
      <button type="button" class="hover:text-text-strong" @click="set(changes.filter((c) => c.defaultAccepted))">Tick all except deletions</button>
      <button type="button" class="hover:text-text-strong" @click="set([])">Untick all</button>
    </div>
    <ul class="space-y-2">
      <li
        v-for="change in changes"
        :key="change.id"
        class="rounded-card border p-3"
        :class="change.kind === 'delete' ? 'border-danger-muted bg-danger-subtle' : 'border-border bg-surface-1'"
      >
        <AppCheckbox
          :model-value="modelValue.has(change.id)"
          :disabled="stale.has(change.id)"
          :label="change.title"
          @update:model-value="toggle(change.id, $event)"
        />
        <div class="ml-7 mt-1 space-y-0.5">
          <p v-if="change.reason" class="text-caption font-caption text-text-muted">{{ change.reason }}</p>
          <p v-if="change.detail" class="text-caption font-caption text-text-muted">{{ change.detail }}</p>
          <p v-if="blocked.get(change.id)" class="text-caption font-caption text-amber-700 dark:text-amber-400">
            {{ blocked.get(change.id) }}
          </p>
        </div>
      </li>
    </ul>
  </div>
</template>

<script setup lang="ts">
import type { ProposedChange } from '~/ai/review'

const props = defineProps<{
  changes: ProposedChange[]
  modelValue: Set<string>
  stale: Set<string>
  blocked: Map<string, string>
}>()
const emit = defineEmits<{ (e: 'update:modelValue', value: Set<string>): void }>()

function toggle(id: string, on: boolean) {
  const next = new Set(props.modelValue)
  if (on) next.add(id)
  else next.delete(id)
  emit('update:modelValue', next)
}

function set(changes: ProposedChange[]) {
  emit('update:modelValue', new Set(changes.filter((c) => !props.stale.has(c.id)).map((c) => c.id)))
}
</script>
