<template>
  <div class="mx-auto max-w-3xl space-y-6 px-6 py-6">
    <!-- Where this entry sits -->
    <nav v-if="ancestors.length" class="flex flex-wrap items-center gap-1 text-caption font-caption text-text-muted" aria-label="Parents">
      <template v-for="parent in ancestors" :key="parent.id">
        <button type="button" class="hover:text-text-strong hover:underline" @click="$emit('select', parent.id)">
          {{ parent.title.trim() || 'Untitled' }}
        </button>
        <Icon icon="lucide:chevron-right" class="size-3.5" />
      </template>
      <span class="text-text-strong">{{ entry.title.trim() || 'Untitled' }}</span>
    </nav>

    <!-- Title and actions -->
    <div class="flex flex-wrap items-start gap-3">
      <div class="min-w-64 flex-1">
        <AppInput
          :model-value="entry.title"
          size="lg"
          label="Title"
          placeholder="Untitled"
          @update:model-value="patch({ title: String($event) }, 'title')"
        />
      </div>
      <div class="flex flex-wrap items-center gap-1 pt-7">
        <AppButton size="sm" variant="outline" icon="lucide:sparkles" @click="$emit('ai-write')">Write with AI</AppButton>
        <AppButton size="sm" variant="ghost" icon="lucide:arrow-up" aria-label="Move up" title="Move up" :disabled="position <= 1" @click="$emit('nudge', -1)" />
        <AppButton size="sm" variant="ghost" icon="lucide:arrow-down" aria-label="Move down" title="Move down" :disabled="position >= siblingCount" @click="$emit('nudge', 1)" />
        <AppButton size="sm" variant="ghost" icon="lucide:folder-input" aria-label="Move to another parent" title="Move to another parent" @click="$emit('move-to')" />
        <AppButton size="sm" variant="ghost" icon="lucide:copy" aria-label="Duplicate" title="Duplicate" @click="$emit('duplicate')" />
        <AppButton size="sm" variant="ghost" icon="lucide:plus" aria-label="Add a child entry" title="Add a child entry" @click="$emit('add-child')" />
        <AppButton size="sm" variant="ghost" icon="lucide:layout-template" aria-label="Save as a template" title="Save as a template" @click="$emit('save-template')" />
        <AppButton size="sm" variant="ghost" icon="lucide:trash-2" aria-label="Delete" title="Delete" @click="$emit('delete')" />
      </div>
    </div>

    <div class="flex flex-wrap gap-x-6 gap-y-2">
      <AppCheckbox :model-value="entry.enabled" label="Enabled" @update:model-value="patch({ enabled: $event })" />
      <AppCheckbox
        :model-value="entry.constant"
        label="Always active (no keywords needed)"
        @update:model-value="patch({ constant: $event })"
      />
      <p v-if="template" class="text-caption font-caption text-text-muted self-center">Made from the "{{ template.name }}" template</p>
    </div>

    <!-- Content -->
    <section class="space-y-2">
      <AppTextarea
        :model-value="entry.content"
        label="Content"
        :rows="14"
        resize="y"
        placeholder="What the AI should know when this entry is active"
        @update:model-value="patch({ content: $event }, 'content')"
      />
      <div class="flex flex-wrap items-center justify-between gap-2 text-caption font-caption text-text-muted">
        <span>
          {{ entry.content.length }} characters · ~{{ tokens }} tokens
          <template v-if="hasChildrenTag">with child summaries</template>
        </span>
        <span class="flex flex-wrap gap-2">
          <AppButton v-if="childCount && !hasChildrenTag" size="sm" variant="outline" icon="lucide:list-tree" @click="insertChildren">
            Insert child summaries
          </AppButton>
          <AppButton v-if="hasChildrenTag" size="sm" variant="ghost" :icon="showPreview ? 'lucide:eye-off' : 'lucide:eye'" @click="showPreview = !showPreview">
            {{ showPreview ? 'Hide' : 'Show' }} exported text
          </AppButton>
        </span>
      </div>
      <p v-if="hasChildrenTag && !childCount" class="text-caption font-caption text-text-muted">
        <code>{{ CHILDREN_PLACEHOLDER }}</code> is replaced by the summaries of this entry's children on export. It has no children yet, so nothing is added.
      </p>
      <pre v-if="showPreview && hasChildrenTag" class="max-h-72 overflow-auto whitespace-pre-wrap rounded-input border border-border bg-surface-1 p-3 text-secondary font-secondary text-text">{{ exported }}</pre>
    </section>

    <!-- Keywords -->
    <section class="space-y-3">
      <EditorChipInput
        :model-value="entry.keys"
        label="Keywords"
        placeholder="Type a keyword and press Enter"
        hint="The entry becomes active when one of these appears in the chat. Wrap a pattern in slashes, such as /dragons?/i, for a regular expression."
        @update:model-value="patch({ keys: $event })"
      />
      <AppButton size="sm" variant="outline" icon="lucide:sparkles" @click="$emit('ai-keywords')">Suggest keywords</AppButton>
      <EditorChipInput
        :model-value="entry.secondaryKeys"
        label="Secondary keywords"
        placeholder="Optional"
        @update:model-value="patch({ secondaryKeys: $event })"
      />
      <AppSelect
        v-if="entry.secondaryKeys.length"
        :model-value="entry.st.selectiveLogic"
        label="Secondary keywords are"
        :options="selectiveLogicOptions"
        @update:model-value="patchSt({ selectiveLogic: Number($event) })"
      />
    </section>

    <!-- Summary -->
    <section class="space-y-2 rounded-card border border-border bg-surface-1 p-4">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <h3 class="text-heading font-heading text-text-strong">Summary</h3>
        <span
          v-if="status !== 'none'"
          class="rounded-full px-2.5 py-0.5 text-caption font-caption"
          :class="status === 'fresh' ? 'bg-success-subtle text-success-text' : 'bg-amber-500/15 text-amber-700 dark:text-amber-400'"
        >
          {{ status === 'fresh' ? 'Up to date' : 'May be out of date' }}
        </span>
      </div>
      <p class="text-caption font-caption text-text-muted">
        One or two sentences. A parent that contains <code>{{ CHILDREN_PLACEHOLDER }}</code> includes this line in its own text.
      </p>
      <AppTextarea
        :model-value="entry.summary"
        :rows="3"
        resize="y"
        placeholder="A short description of this entry"
        aria-label="Summary"
        @update:model-value="patchSummary($event)"
      />
      <div v-if="status === 'stale'" class="flex flex-wrap items-center gap-2 text-caption font-caption text-text-muted">
        <span>The entry's text changed after the summary was written.</span>
        <AppButton size="sm" variant="outline" icon="lucide:check" @click="patch(markSummaryFreshPatch(book, entry))">
          Summary is still correct
        </AppButton>
      </div>
    </section>

    <!-- Tags and links -->
    <section class="space-y-3">
      <EditorChipInput
        :model-value="entry.tags"
        label="Tags"
        placeholder="For organizing, such as city or faction"
        hint="Tags are for your own filtering. They are not sent to the AI."
        @update:model-value="patch({ tags: $event })"
      />
      <div>
        <div class="mb-1.5 flex items-center justify-between">
          <span class="text-secondary font-secondary text-text-strong">Related entries</span>
          <AppButton size="sm" variant="outline" icon="lucide:link" @click="$emit('pick-links')">Choose</AppButton>
        </div>
        <ul v-if="linked.length" class="flex flex-wrap gap-1.5">
          <li v-for="other in linked" :key="other.id" class="inline-flex items-center gap-1 rounded-control bg-surface-3 py-0.5 pr-1 pl-2 text-secondary font-secondary">
            <button type="button" class="text-text-strong hover:underline" @click="$emit('select', other.id)">{{ other.title.trim() || 'Untitled' }}</button>
            <button type="button" class="flex size-4 items-center justify-center rounded text-text-muted hover:bg-surface-5" :aria-label="`Remove link to ${other.title}`" @click="removeLink(other.id)">
              <Icon icon="lucide:x" class="size-3" />
            </button>
          </li>
        </ul>
        <p v-else class="text-caption font-caption text-text-muted">Links to entries that go with this one. They help the AI organizer and consistency checks, and are not sent to SillyTavern's AI.</p>
        <p v-if="linkedFromList.length" class="mt-2 text-caption font-caption text-text-muted">
          Linked from:
          <template v-for="(other, i) in linkedFromList" :key="other.id">
            <button type="button" class="text-text-strong hover:underline" @click="$emit('select', other.id)">{{ other.title.trim() || 'Untitled' }}</button><span v-if="i < linkedFromList.length - 1">, </span>
          </template>
        </p>
      </div>
    </section>

    <!-- SillyTavern settings -->
    <details class="rounded-card border border-border bg-surface-1">
      <summary class="cursor-pointer px-4 py-3 text-heading font-heading text-text-strong">SillyTavern settings</summary>
      <div class="grid gap-4 border-t border-border-subtle p-4 sm:grid-cols-2">
        <AppSelect :model-value="entry.st.position" label="Where it is placed" :options="positionOptions" @update:model-value="patchSt({ position: Number($event) })" />
        <AppInput v-if="entry.st.position === 4" :model-value="entry.st.depth" type="number" label="Depth" hint="How many messages from the end" @update:model-value="patchNumber('depth', $event)" />
        <AppSelect v-if="entry.st.position === 4" :model-value="entry.st.role ?? 0" label="Sent as" :options="roleOptions" @update:model-value="patchSt({ role: Number($event) })" />
        <AppInput :model-value="entry.st.order" type="number" label="Order" hint="Higher numbers are placed later" @update:model-value="patchNumber('order', $event)" />
        <AppInput :model-value="entry.st.probability ?? ''" type="number" label="Chance (%)" hint="Leave empty for always" @update:model-value="patchSt({ probability: toNullable($event), useProbability: $event !== '' })" />
        <AppInput :model-value="entry.st.scanDepth ?? ''" type="number" label="Scan depth" hint="Empty uses SillyTavern's setting" @update:model-value="patchSt({ scanDepth: toNullable($event) })" />
        <AppInput :model-value="entry.st.group" label="Inclusion group" hint="Only one entry of a group is used" @update:model-value="patchSt({ group: String($event) })" />
        <AppInput :model-value="entry.st.sticky ?? ''" type="number" label="Sticky" hint="Messages it stays active after triggering" @update:model-value="patchSt({ sticky: toNullable($event) })" />
        <AppInput :model-value="entry.st.cooldown ?? ''" type="number" label="Cooldown" hint="Messages before it can trigger again" @update:model-value="patchSt({ cooldown: toNullable($event) })" />
        <AppInput :model-value="entry.st.delay ?? ''" type="number" label="Delay" hint="Messages in the chat before it can trigger" @update:model-value="patchSt({ delay: toNullable($event) })" />
        <div class="space-y-2 sm:col-span-2">
          <AppCheckbox :model-value="entry.st.excludeRecursion" label="Not triggered by other entries' text" @update:model-value="patchSt({ excludeRecursion: $event })" />
          <AppCheckbox :model-value="entry.st.preventRecursion" label="Its text does not trigger other entries" @update:model-value="patchSt({ preventRecursion: $event })" />
          <AppCheckbox :model-value="entry.st.ignoreBudget" label="Ignore the token budget" @update:model-value="patchSt({ ignoreBudget: $event })" />
        </div>
      </div>
      <p class="border-t border-border-subtle px-4 py-3 text-caption font-caption text-text-muted">
        Other SillyTavern settings on this entry are kept as they were.
      </p>
    </details>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { Icon } from '@iconify/vue'
import { addChildrenPlaceholderPatch, linkedFrom } from '~/lorebook/commands'
import { CHILDREN_PLACEHOLDER, ancestorsOf, buildChildIndex, expandContent, hasPlaceholder } from '~/lorebook/hierarchy'
import type { EntryPatch } from '~/lorebook/operations'
import { markSummaryFreshPatch, summaryEditPatch, summaryStatus } from '~/lorebook/summary'
import { findTemplate } from '~/lorebook/templates'
import { countTokens } from '~/lorebook/tokens'
import type { Entry, Lorebook, StSettings } from '~/lorebook/types'

const props = defineProps<{ book: Lorebook; entry: Entry }>()
const emit = defineEmits<{
  (e: 'patch', patch: EntryPatch, coalesceKey?: string): void
  (e: 'select', id: string): void
  (e: 'add-child'): void
  (e: 'duplicate'): void
  (e: 'delete'): void
  (e: 'move-to'): void
  (e: 'nudge', delta: -1 | 1): void
  (e: 'save-template'): void
  (e: 'pick-links'): void
  (e: 'ai-write'): void
  (e: 'ai-keywords'): void
}>()

const selectiveLogicOptions = [
  { label: 'Any of these also appears (AND ANY)', value: 0 },
  { label: 'Not all of these appear (NOT ALL)', value: 1 },
  { label: 'None of these appear (NOT ANY)', value: 2 },
  { label: 'All of these also appear (AND ALL)', value: 3 },
]
const positionOptions = [
  { label: 'Before character definitions', value: 0 },
  { label: 'After character definitions', value: 1 },
  { label: 'Top of author\'s note', value: 2 },
  { label: 'Bottom of author\'s note', value: 3 },
  { label: 'At a depth in the chat', value: 4 },
  { label: 'Top of example messages', value: 5 },
  { label: 'Bottom of example messages', value: 6 },
  { label: 'Outlet', value: 7 },
]
const roleOptions = [
  { label: 'System', value: 0 },
  { label: 'User', value: 1 },
  { label: 'Assistant', value: 2 },
]

const index = computed(() => buildChildIndex(props.book))
const children = computed(() => index.value.get(props.entry.id) ?? [])
const childCount = computed(() => children.value.length)
const siblings = computed(() => index.value.get(props.entry.parentId) ?? [])
const position = computed(() => siblings.value.findIndex((e) => e.id === props.entry.id) + 1)
const siblingCount = computed(() => siblings.value.length)
const ancestors = computed(() => ancestorsOf(props.book, props.entry.id).slice().reverse())
const template = computed(() => findTemplate(props.book, props.entry.templateId))
const status = computed(() => summaryStatus(props.book, props.entry, index.value))
const hasChildrenTag = computed(() => hasPlaceholder(props.entry.content))
const exported = computed(() => expandContent(props.book, props.entry, index.value))
const tokens = computed(() => countTokens(exported.value))
const linked = computed(() => props.entry.links.map((id) => props.book.entries[id]).filter((e): e is Entry => !!e))
const linkedFromList = computed(() => linkedFrom(props.book, props.entry.id))

const showPreview = ref(false)
watch(() => props.entry.id, () => (showPreview.value = false))

function patch(p: EntryPatch, key?: string) {
  emit('patch', p, key)
}
function patchSt(st: Partial<StSettings>) {
  emit('patch', { st }, `st:${Object.keys(st).join(',')}`)
}
function patchSummary(text: string) {
  emit('patch', summaryEditPatch(props.book, props.entry, text), 'summary')
}
function insertChildren() {
  const p = addChildrenPlaceholderPatch(props.entry)
  if (p) patch(p)
}
function removeLink(id: string) {
  patch({ links: props.entry.links.filter((l) => l !== id) })
}
/** A number that cannot be empty: while the field is empty (being retyped) nothing changes */
function patchNumber(key: 'depth' | 'order', value: unknown) {
  const n = Number(value)
  if (value !== '' && Number.isFinite(n)) patchSt({ [key]: n })
}
function toNullable(value: unknown): number | null {
  const n = Number(value)
  return value === '' || value === null || !Number.isFinite(n) ? null : n
}
</script>
