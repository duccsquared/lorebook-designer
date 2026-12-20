<template>
  <div>
    <label v-if="label" :for="inputId" class="mb-1.5 block text-secondary font-secondary text-text-strong">{{ label }}</label>
    <div
      class="flex min-h-10 flex-wrap items-center gap-1.5 rounded-input border border-border bg-surface-1 px-2 py-1.5 focus-within:border-primary focus-within:ring-1 focus-within:ring-primary"
      @click="input?.focus()"
    >
      <span
        v-for="(item, i) in modelValue"
        :key="`${item}-${i}`"
        class="inline-flex items-center gap-1 rounded-control bg-surface-3 py-0.5 pr-1 pl-2 text-secondary font-secondary text-text-strong"
      >
        {{ item }}
        <button
          type="button"
          class="flex size-4 items-center justify-center rounded text-text-muted hover:bg-surface-5 hover:text-text-strong"
          :aria-label="`Remove ${item}`"
          @click.stop="remove(i)"
        >
          <Icon icon="lucide:x" class="size-3" />
        </button>
      </span>
      <input
        :id="inputId"
        ref="input"
        v-model="draft"
        type="text"
        class="min-w-24 flex-1 bg-transparent py-0.5 text-body font-body text-text-strong outline-none placeholder:text-text-subtle"
        :placeholder="modelValue.length ? '' : placeholder"
        @keydown="onKeydown"
        @blur="commit"
        @paste="onPaste"
      />
    </div>
    <p v-if="hint" class="mt-1.5 text-caption text-text-muted">{{ hint }}</p>
  </div>
</template>

<script setup lang="ts">
import { ref, useId } from 'vue'
import { Icon } from '@iconify/vue'

const props = defineProps<{
  modelValue: string[]
  label?: string
  placeholder?: string
  hint?: string
}>()
const emit = defineEmits<{ (e: 'update:modelValue', value: string[]): void }>()

const inputId = useId()
const input = ref<HTMLInputElement | null>(null)
const draft = ref('')

function add(raw: string[]) {
  const next = [...props.modelValue]
  for (const text of raw.map((s) => s.trim()).filter(Boolean)) if (!next.includes(text)) next.push(text)
  if (next.length !== props.modelValue.length) emit('update:modelValue', next)
}

function commit() {
  if (draft.value.trim() === '') return
  add(draft.value.split(','))
  draft.value = ''
}

function remove(i: number) {
  emit('update:modelValue', props.modelValue.filter((_, j) => j !== i))
}

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Enter' || event.key === ',') {
    event.preventDefault()
    commit()
  } else if (event.key === 'Backspace' && draft.value === '' && props.modelValue.length) {
    remove(props.modelValue.length - 1)
  }
}

function onPaste(event: ClipboardEvent) {
  const text = event.clipboardData?.getData('text') ?? ''
  if (!text.includes(',') && !text.includes('\n')) return
  event.preventDefault()
  add(text.split(/[,\n]/))
}
</script>
