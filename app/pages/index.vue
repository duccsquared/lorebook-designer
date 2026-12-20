<template>
  <div class="max-w-dashboard mx-auto">
    <div class="flex items-start justify-between gap-4 flex-wrap">
      <div>
        <h1 class="text-page-title font-page-title text-text-strong">Lorebooks</h1>
        <p class="text-body font-body text-text-muted mt-1">
          Create and organize lorebooks for SillyTavern
        </p>
      </div>
      <div class="flex gap-3">
        <AppButton variant="outline" icon="lucide:folder-open" @click="fileInput?.click()">Open file</AppButton>
        <AppButton icon="lucide:plus" @click="openCreate">New lorebook</AppButton>
        <input
          ref="fileInput"
          type="file"
          accept=".json,application/json"
          multiple
          class="hidden"
          aria-label="Open a lorebook file"
          @change="onFilesChosen"
        />
      </div>
    </div>

    <div class="mt-8">
      <AppTable
        :columns="columns"
        :rows="books"
        :loading="loading"
        :loading-rows="3"
        empty-title="No lorebooks yet"
        empty-message="Create a new lorebook, or open a SillyTavern lorebook (.json) or a file saved by this app (.lorebook.json)."
        :default-sort="{ key: 'updatedAt', direction: 'desc' }"
      >
        <template #cell-name="{ row }">
          <NuxtLink
            :to="{ path: '/editor', query: { id: row.id } }"
            class="text-body font-body text-text-strong hover:text-primary-text hover:underline"
          >{{ row.name }}</NuxtLink>
          <p class="text-caption font-caption" :class="exportNote(row).warn ? 'text-danger-text' : 'text-text-muted'">
            {{ exportNote(row).text }}
          </p>
        </template>
        <template #cell-updatedAt="{ row }"><span class="whitespace-nowrap">{{ formatDate(row.updatedAt) }}</span></template>
        <template #cell-actions="{ row }">
          <div class="flex justify-end gap-2 whitespace-nowrap">
            <AppButton size="sm" :to="{ path: '/editor', query: { id: row.id } }">Open</AppButton>
            <AppButton
              size="sm"
              variant="outline"
              title="Download as a SillyTavern lorebook"
              @click="doExport(row, 'sillytavern')"
            >
              SillyTavern
            </AppButton>
            <AppButton
              size="sm"
              variant="outline"
              title="Download as a file for this app (keeps everything, including the tree)"
              @click="doExport(row, 'native')"
            >
              Native
            </AppButton>
            <AppButton
              size="sm"
              variant="ghost"
              icon="lucide:trash-2"
              aria-label="Delete lorebook"
              title="Delete lorebook"
              @click="toDelete = row"
            />
          </div>
        </template>
      </AppTable>
      <p v-if="books.length" class="text-caption font-caption text-text-muted mt-3">
        Lorebooks are saved in this browser. Export a file to keep a copy elsewhere.
      </p>
    </div>

    <AppModal :open="createOpen" title="New lorebook" width="max-w-forms" @close="createOpen = false">
      <form id="create-form" @submit.prevent="doCreate">
        <AppInput ref="nameInput" v-model="newName" label="Name" placeholder="My world" />
      </form>
      <template #footer>
        <AppButton variant="ghost" @click="createOpen = false">Cancel</AppButton>
        <AppButton type="submit" form="create-form">Create</AppButton>
      </template>
    </AppModal>

    <AppModal :open="!!toDelete" title="Delete lorebook?" width="max-w-forms" @close="toDelete = null">
      <p v-if="toDelete">
        “{{ toDelete.name }}” will be removed from this browser. This cannot be undone, so export it first if you
        want to keep it.
      </p>
      <template #footer>
        <AppButton variant="ghost" @click="toDelete = null">Cancel</AppButton>
        <AppButton variant="danger" @click="doDelete">Delete</AppButton>
      </template>
    </AppModal>
  </div>
</template>
<script setup>
import { nextTick, onMounted, ref } from 'vue'
import useNotification from '~/composables/useNotification'
import { requestPersistentStorage } from '~/storage/db'
import {
  createNewLorebook,
  deleteBook,
  exportLorebook,
  importLorebookFile,
  listBooks,
} from '~/storage/library'

const router = useRouter()
const lorebookStore = useLorebookStore()
const { showSuccess, showError } = useNotification()
const openEditor = (id) => router.push({ path: '/editor', query: { id } })
const { formatDate } = useFormatDate()

const columns = [
  { key: 'name', label: 'Name', sortable: true, width: '16rem' },
  { key: 'entryCount', label: 'Entries', sortable: true },
  { key: 'updatedAt', label: 'Changed', sortable: true },
  { key: 'actions', label: '', align: 'right' },
]

const books = ref([])
const loading = ref(true)
const fileInput = ref(null)
const createOpen = ref(false)
const newName = ref('')
const nameInput = ref(null)
const toDelete = ref(null)

const refresh = async () => {
  try {
    books.value = await listBooks()
  } catch (e) {
    showError('Could not read the library', e?.message ?? String(e))
  } finally {
    loading.value = false
  }
}

onMounted(async () => {
  await refresh()
  // Ask the browser not to clear this data when space runs low
  requestPersistentStorage().catch(() => {})
})

const exportNote = (book) => {
  if (!book.exportedAt) return { text: 'Never exported', warn: true }
  if (book.updatedAt > book.exportedAt) return { text: 'Changed since last export', warn: true }
  return { text: `Exported ${formatDate(book.exportedAt)}`, warn: false }
}

const openCreate = async () => {
  newName.value = ''
  createOpen.value = true
  await nextTick()
  nameInput.value?.focus()
}

const doCreate = async () => {
  try {
    const book = await createNewLorebook(newName.value)
    createOpen.value = false
    showSuccess('Lorebook created', book.name)
    await openEditor(book.id)
  } catch (e) {
    showError('Could not create the lorebook', e?.message ?? String(e))
  }
}

const onFilesChosen = async (event) => {
  const files = [...(event.target.files ?? [])]
  event.target.value = ''
  const opened = []
  for (const file of files) {
    try {
      const { book, warnings, kind } = await importLorebookFile(file)
      const count = Object.keys(book.entries).length
      const source = kind === 'native' ? 'native file' : 'SillyTavern file'
      const note = warnings.length ? ` · ${warnings.length} problem(s) repaired` : ''
      opened.push(book)
      showSuccess(`Opened ${book.name}`, `${count} entries from a ${source}${note}`)
    } catch (e) {
      showError(`Could not open ${file.name}`, e?.message ?? String(e))
    }
  }
  // A single file goes straight into the editor
  if (opened.length === 1 && files.length === 1) return openEditor(opened[0].id)
  await refresh()
}

const doExport = async (book, format) => {
  try {
    const filename = await exportLorebook(book.id, format)
    showSuccess('Exported', filename)
    await refresh()
  } catch (e) {
    showError('Could not export', e?.message ?? String(e))
  }
}

const doDelete = async () => {
  const book = toDelete.value
  toDelete.value = null
  if (!book) return
  try {
    if (lorebookStore.book?.id === book.id) lorebookStore.close()
    await deleteBook(book.id)
    showSuccess('Lorebook deleted', book.name)
    await refresh()
  } catch (e) {
    showError('Could not delete', e?.message ?? String(e))
  }
}
</script>
