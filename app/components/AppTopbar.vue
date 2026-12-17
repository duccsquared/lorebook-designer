<template>
  <header class="h-16 shrink-0 flex items-center justify-between px-6 bg-surface-1 border-b border-border transition-colors duration-sidebar ease-out">
    <div class="flex items-center gap-3">
      <!-- sidebar collapse toggle -->
      <button
        @click="toggleCollapsed"
        class="w-9 h-9 rounded-control flex items-center justify-center text-text-muted hover:bg-surface-3 hover:text-text-strong transition-colors duration-hover ease-out"
        :title="collapsed ? 'Expand sidebar' : 'Collapse sidebar'"
        :aria-label="collapsed ? 'Expand sidebar' : 'Collapse sidebar'"
      >
        <Icon
          :icon="collapsed ? 'lucide:panel-left-open' : 'lucide:panel-left-close'"
          class="w-icon-normal h-icon-normal"
        />
      </button>
    </div>

    <div class="flex items-center gap-3">
      <!-- theme toggle -->
      <button
        @click="toggle"
        class="w-9 h-9 rounded-control flex items-center justify-center text-text-muted hover:bg-surface-3 hover:text-text-strong transition-colors duration-hover ease-out"
        :aria-label="isDark ? 'Switch to light mode' : 'Switch to dark mode'"
      >
        <Icon v-if="!isDark" icon="lucide:sun" class="w-icon-normal h-icon-normal"/>
        <Icon v-else icon="lucide:moon" class="w-icon-normal h-icon-normal"/>
      </button>
    </div>
  </header>
</template>
<script setup>
import { Icon } from '@iconify/vue'
import { useSidebar } from '../composables/useSidebar';
const { isDark, toggle } = useTheme()
const { collapsed, toggleCollapsed } = useSidebar();
</script>