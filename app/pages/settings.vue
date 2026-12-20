<template>
  <div class="max-w-settings mx-auto space-y-6">
    <div>
      <h1 class="text-page-title font-page-title text-text-strong">Settings</h1>
      <p class="text-body font-body text-text-muted mt-1">
        AI features use your own <a href="https://openrouter.ai/keys" target="_blank" rel="noopener noreferrer" class="text-primary-text underline">OpenRouter key</a>.
        Everything else works without one.
      </p>
    </div>

    <section class="space-y-3 rounded-card border border-border bg-surface-1 p-4">
      <h2 class="text-heading font-heading text-text-strong">API key</h2>
      <AppInput
        :model-value="ai.apiKey"
        type="password"
        label="OpenRouter API key"
        placeholder="sk-or-…"
        autocomplete="off"
        @update:model-value="onKey(String($event))"
      />
      <AppCheckbox :model-value="ai.remember" label="Remember the key on this device" @update:model-value="ai.setRemember($event)" />
      <p class="text-caption font-caption" :class="ai.remember ? 'text-amber-700 dark:text-amber-400' : 'text-text-muted'">
        <template v-if="ai.remember">
          The key is saved unencrypted in this browser, where anything able to run code on this site could read it. Untick this on a shared computer.
        </template>
        <template v-else>The key is forgotten when you close or reload this tab.</template>
        Use a key with a spending limit.
      </p>
      <div class="flex flex-wrap items-center gap-3">
        <AppButton size="sm" variant="outline" :disabled="!ai.apiKey" :loading="checking" @click="checkKey">Check key</AppButton>
        <AppButton v-if="ai.apiKey" size="sm" variant="ghost" @click="forget">Forget key</AppButton>
        <span v-if="keyStatus" class="text-caption font-caption" :class="keyFailed ? 'text-danger-text' : 'text-text-muted'" role="status">{{ keyStatus }}</span>
      </div>
      <p class="text-caption font-caption text-text-muted">
        When you use an AI feature, the text of the entries involved is sent to OpenRouter and the model's provider.
      </p>
    </section>

    <section class="space-y-3 rounded-card border border-border bg-surface-1 p-4">
      <h2 class="text-heading font-heading text-text-strong">Model</h2>
      <p class="text-secondary font-secondary text-text-strong">
        <template v-if="ai.model">Using {{ ai.currentModel?.name ?? ai.model }}</template>
        <template v-else>No model chosen yet.</template>
      </p>
      <AppInput v-model="query" type="search" size="sm" placeholder="Search models" clearable aria-label="Search models" />
      <p v-if="ai.loadingModels" class="text-caption font-caption text-text-muted">Loading models…</p>
      <p v-else-if="ai.modelError" class="text-caption font-caption text-danger-text">
        {{ ai.modelError }}
        <button type="button" class="underline" @click="ai.loadModels()">Try again</button>
      </p>
      <ul v-else class="max-h-96 divide-y divide-border-subtle overflow-y-auto rounded-input border border-border">
        <li v-for="item in matching" :key="item.id">
          <button
            type="button"
            class="flex w-full flex-wrap items-baseline justify-between gap-x-3 px-3 py-2 text-left"
            :class="item.id === ai.model ? 'bg-primary-subtle' : 'hover:bg-surface-3'"
            :aria-pressed="item.id === ai.model"
            @click="ai.setModel(item.id)"
          >
            <span class="text-secondary font-secondary text-text-strong">{{ item.name }}</span>
            <span class="text-caption font-caption text-text-muted">{{ price(item) }}</span>
          </button>
        </li>
        <li v-if="!matching.length" class="px-3 py-6 text-center text-secondary font-secondary text-text-muted">No model matches.</li>
      </ul>
      <p class="text-caption font-caption text-text-muted">
        Only models that can answer in a fixed format are listed. Prices are per million tokens, input / output.
      </p>
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { fetchKeyInfo, type Model } from '~/ai/openrouter'

const ai = useAiStore()
const query = ref('')
const checking = ref(false)
const keyStatus = ref('')
const keyFailed = ref(false)

onMounted(() => ai.loadModels())

const matching = computed(() => {
  const words = query.value.toLowerCase().split(/\s+/).filter(Boolean)
  return ai.models.filter((m) => words.every((w) => `${m.name} ${m.id}`.toLowerCase().includes(w)))
})

const dollars = (value: number | null) => (value === null ? 'varies' : `$${Number(value.toFixed(3))}`)
const price = (m: Model) => `${dollars(m.inputPrice)} / ${dollars(m.outputPrice)}`

function onKey(value: string) {
  ai.setKey(value)
  keyStatus.value = ''
}

function forget() {
  ai.setRemember(false)
  onKey('')
}

async function checkKey() {
  checking.value = true
  keyStatus.value = ''
  try {
    const info = await fetchKeyInfo(ai.apiKey)
    keyFailed.value = false
    keyStatus.value =
      info.limit === null
        ? `The key works. It has no spending limit; $${info.usage.toFixed(2)} used.`
        : `The key works. $${(info.remaining ?? 0).toFixed(2)} of its $${info.limit.toFixed(2)} limit is left.`
  } catch (error) {
    keyFailed.value = true
    keyStatus.value = error instanceof Error ? error.message : String(error)
  } finally {
    checking.value = false
  }
}
</script>
