import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { listModels, type Model } from '~/ai/openrouter'

const KEY_STORAGE = 'lorebook-designer:openrouter-key'
const MODEL_STORAGE = 'lorebook-designer:model'

// Storage can be blocked by the browser; the app then just does not remember
const read = (key: string): string => {
  try {
    return localStorage.getItem(key) ?? ''
  } catch {
    return ''
  }
}
const write = (key: string, value: string): void => {
  try {
    if (value) localStorage.setItem(key, value)
    else localStorage.removeItem(key)
  } catch {
    // nothing to do
  }
}

/**
 * The user's OpenRouter key and model. The key stays in memory only, unless the
 * user asks for it to be remembered on this device.
 */
export const useAiStore = defineStore('ai', () => {
  const stored = read(KEY_STORAGE)
  const apiKey = ref(stored)
  const remember = ref(stored !== '')
  const model = ref(read(MODEL_STORAGE))
  const models = ref<Model[]>([])
  const loadingModels = ref(false)
  const modelError = ref<string | null>(null)

  const ready = computed(() => apiKey.value !== '' && model.value !== '')
  const currentModel = computed(() => models.value.find((m) => m.id === model.value) ?? null)

  function setKey(value: string): void {
    apiKey.value = value.trim()
    if (remember.value) write(KEY_STORAGE, apiKey.value)
  }

  function setRemember(value: boolean): void {
    remember.value = value
    write(KEY_STORAGE, value ? apiKey.value : '')
  }

  function setModel(id: string): void {
    model.value = id
    write(MODEL_STORAGE, id)
  }

  async function loadModels(): Promise<void> {
    if (models.value.length || loadingModels.value) return
    loadingModels.value = true
    modelError.value = null
    try {
      models.value = await listModels()
    } catch (error) {
      modelError.value = error instanceof Error ? error.message : String(error)
    } finally {
      loadingModels.value = false
    }
  }

  return { apiKey, remember, model, models, loadingModels, modelError, ready, currentModel, setKey, setRemember, setModel, loadModels }
})
