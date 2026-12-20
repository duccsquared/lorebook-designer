<template>
  <AppModal :open="open" title="Lorebook settings" width="max-w-settings" @close="$emit('close')">
    <div class="space-y-4">
      <AppInput :model-value="book.name" label="Name" @update:model-value="update({ name: String($event) }, 'name')" />
      <AppTextarea :model-value="book.description" label="Description" :rows="3" resize="y" @update:model-value="update({ description: $event }, 'description')" />

      <fieldset class="space-y-3 rounded-card border border-border p-4">
        <legend class="px-1 text-secondary font-secondary text-text-strong">Scanning</legend>
        <p class="text-caption font-caption text-text-muted">
          These are kept in the lorebook file, in the fields character cards use. SillyTavern has its own global World Info settings and may not apply them. The trigger tester has separate settings.
        </p>
        <div class="grid gap-4 sm:grid-cols-2">
          <AppInput :model-value="book.scanSettings.scanDepth ?? ''" type="number" label="Scan depth" hint="Messages to look through for keywords" @update:model-value="setScan({ scanDepth: toNullable($event) })" />
          <AppInput :model-value="book.scanSettings.tokenBudget ?? ''" type="number" label="Token budget" hint="Most tokens lorebook entries may use" @update:model-value="setScan({ tokenBudget: toNullable($event) })" />
        </div>
        <AppCheckbox :model-value="book.scanSettings.recursive ?? false" label="Recursive scanning (entries can trigger other entries)" @update:model-value="setScan({ recursive: $event })" />
      </fieldset>

      <div>
        <h3 class="mb-2 text-secondary font-secondary text-text-strong">Your templates</h3>
        <ul v-if="book.templates.length" class="divide-y divide-border-subtle rounded-input border border-border">
          <li v-for="template in book.templates" :key="template.id" class="flex items-center justify-between gap-3 px-3 py-2">
            <span class="min-w-0">
              <span class="block truncate text-secondary font-secondary text-text-strong">{{ template.name }}</span>
              <span v-if="template.description" class="block truncate text-caption font-caption text-text-muted">{{ template.description }}</span>
            </span>
            <AppButton size="sm" variant="ghost" icon="lucide:trash-2" :aria-label="`Delete template ${template.name}`" @click="removeTemplate(template.id)" />
          </li>
        </ul>
        <p v-else class="text-caption font-caption text-text-muted">None yet. Use "Save as a template" on an entry to make one.</p>
      </div>
    </div>
    <template #footer>
      <AppButton @click="$emit('close')">Done</AppButton>
    </template>
  </AppModal>
</template>

<script setup lang="ts">
import type { BookPatch } from '~/lorebook/operations'
import type { Lorebook, ScanSettings } from '~/lorebook/types'

const props = defineProps<{ open: boolean; book: Lorebook }>()
const emit = defineEmits<{ (e: 'close'): void; (e: 'update', patch: BookPatch, label: string, coalesceKey?: string): void }>()

function update(patch: BookPatch, key: string) {
  emit('update', patch, 'Change lorebook settings', `book:${key}`)
}

function setScan(change: Partial<{ [K in keyof ScanSettings]: ScanSettings[K] | null }>) {
  const next: Record<string, unknown> = { ...props.book.scanSettings }
  for (const [key, value] of Object.entries(change)) {
    if (value === null || value === undefined) delete next[key]
    else next[key] = value
  }
  emit('update', { scanSettings: next as ScanSettings }, 'Change scan settings', 'book:scan')
}

function removeTemplate(id: string) {
  emit('update', { templates: props.book.templates.filter((t) => t.id !== id) }, 'Delete template')
}

function toNullable(value: unknown): number | null {
  const n = Number(value)
  return value === '' || value === null || !Number.isFinite(n) ? null : n
}
</script>
