<template>
  <div class="max-w-dashboard mx-auto">
    <h1 class="text-page-title font-page-title text-text-strong">Lorebooks</h1>
    <p class="text-body font-body text-text-muted mt-1">
      Create and organize lorebooks for SillyTavern
    </p>

    <AppCard :level="1" class="mt-8 flex flex-col items-center gap-2 text-center">
      <Icon icon="lucide:book-open" class="w-icon-hero h-icon-hero text-text-subtle" />
      <p class="text-heading font-heading text-text-strong">No lorebooks yet</p>
      <p class="text-secondary font-secondary text-text-muted max-w-forms">
        Creating and importing lorebooks is not built yet.
      </p>
    </AppCard>
  </div>
</template>
<script setup>
import { Icon } from '@iconify/vue'
</script>
