<template>
  <div v-if="!ai.ready" class="rounded-input border border-border bg-surface-1 p-3 text-secondary font-secondary text-text-muted">
    {{ !ai.apiKey ? 'Add your OpenRouter key' : 'Choose a model' }} in
    <NuxtLink to="/settings" class="text-primary-text underline">Settings</NuxtLink> to use AI.
  </div>
  <p v-else class="text-caption font-caption text-text-muted">
    Model: {{ ai.currentModel?.name ?? ai.model }}. The text shown is sent to OpenRouter.
  </p>
</template>

<script setup lang="ts">
const ai = useAiStore()
</script>
