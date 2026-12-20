<template>
  <AppModal :open="open" title="Save as a template" width="max-w-forms" @close="$emit('close')">
    <form id="template-form" class="space-y-4" @submit.prevent="submit">
      <p class="text-secondary font-secondary text-text-muted">
        New entries made from this template start with this entry's text and settings, but not its keywords.
      </p>
      <AppInput v-model="name" label="Template name" required />
      <AppInput v-model="description" label="Description" placeholder="Optional" />
    </form>
    <template #footer>
      <AppButton variant="ghost" @click="$emit('close')">Cancel</AppButton>
      <AppButton type="submit" form="template-form" :disabled="!name.trim()">Save template</AppButton>
    </template>
  </AppModal>
</template>

<script setup lang="ts">
import { ref, watch } from 'vue'

const props = defineProps<{ open: boolean; suggestedName: string }>()
const emit = defineEmits<{ (e: 'close'): void; (e: 'save', name: string, description: string): void }>()

const name = ref('')
const description = ref('')
watch(
  () => props.open,
  (open) => {
    if (!open) return
    name.value = props.suggestedName
    description.value = ''
  },
)
function submit() {
  if (name.value.trim()) emit('save', name.value, description.value)
}
</script>
