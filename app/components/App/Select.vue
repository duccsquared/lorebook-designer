<template>
  <div :class="cn('w-full', attrs.class)">
    <!-- A <button> isn't a labelable element, so the label is wired up via
         aria-labelledby rather than `for` (which would be a dead reference). -->
    <label v-if="label" :id="labelId" class="mb-1.5 block text-secondary font-secondary text-text-strong">
      {{ label }}
      <span v-if="required" class="text-danger" aria-hidden="true">*</span>
    </label>

    <!-- Shell owns the border/surface; the real control is the inner button
         (button, not input, because there is no text entry — this is the
         ARIA 1.2 "button + combobox" pattern). -->
    <div ref="triggerRef" :class="shellClass" @click="onShellClick">
      <span v-if="slots.leadingIcon" class="flex shrink-0 items-center text-text-muted">
        <slot name="leadingIcon" />
      </span>

      <button
        :id="fieldId"
        ref="buttonRef"
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        :aria-expanded="isOpen ? 'true' : 'false'"
        :aria-controls="listboxId"
        :aria-activedescendant="activeDescendantId"
        :aria-labelledby="ariaLabelledby"
        :aria-describedby="describedBy"
        :aria-invalid="ariaInvalid"
        :aria-required="required || undefined"
        :disabled="disabled"
        v-bind="restAttrs"
        :class="[
          'flex min-w-0 flex-1 items-center text-left outline-none disabled:cursor-not-allowed disabled:text-text-disabled',
          currentSize.text,
          hasSelection ? 'text-text-strong' : 'text-text-subtle',
        ]"
        @keydown="onKeydown"
        @focus="emit('focus', $event)"
        @blur="emit('blur', $event)"
      >
        <span class="truncate">{{ displayText }}</span>
      </button>

      <button
        v-if="showClearButton"
        type="button"
        aria-label="Clear selection"
        data-select-clear
        class="flex shrink-0 items-center rounded-control p-0.5 text-text-muted transition-colors duration-hover ease-out hover:text-text-strong disabled:cursor-not-allowed"
        @click.stop="clearSelection"
      >
        <Icon icon="lucide:x" :class="currentSize.icon" />
      </button>

      <Icon
        icon="lucide:chevron-down"
        aria-hidden="true"
        :class="[
          'shrink-0 text-text-muted transition-transform duration-hover ease-out',
          currentSize.icon,
          isOpen ? 'rotate-180' : '',
        ]"
      />
    </div>

    <p v-if="error" :id="errorId" class="mt-1.5 text-caption text-danger" role="alert">
      {{ error }}
    </p>
    <p v-else-if="hint" :id="hintId" class="mt-1.5 text-caption text-text-muted">
      {{ hint }}
    </p>

    <!-- Teleported + fixed: the list must escape any scrolling/overflow-hidden
         ancestor (modals, cards, tables) instead of being clipped by it. -->
    <Teleport to="body">
      <Transition
        enter-active-class="transition duration-hover ease-out"
        enter-from-class="opacity-0 scale-[0.98]"
        enter-to-class="opacity-100 scale-100"
        leave-active-class="transition duration-hover ease-out"
        leave-from-class="opacity-100 scale-100"
        leave-to-class="opacity-0 scale-[0.98]"
      >
        <div
          v-if="isOpen"
          :id="listboxId"
          ref="panelRef"
          role="listbox"
          tabindex="-1"
          :class="[
            'fixed z-50 overflow-y-auto rounded-input border border-border bg-surface-4 p-1 shadow-dropdown outline-none',
            placement === 'top' ? 'origin-bottom' : 'origin-top',
          ]"
          :style="panelStyle"
        >
          <!-- role=presentation keeps the listbox tree option/group-only so
               screen readers don't announce a stray "option" for empties. -->
          <div
            v-if="!flatOptions.length"
            role="presentation"
            class="px-3 py-6 text-center text-secondary font-secondary text-text-muted"
          >
            {{ noOptionsText }}
          </div>

          <div
            v-for="(group, groupIndex) in groups"
            :key="`group-${groupIndex}`"
            role="group"
            :aria-label="group.label || undefined"
          >
            <div
              v-if="group.label"
              role="presentation"
              class="px-2.5 pb-1 pt-2 text-caption font-caption text-text-muted"
            >
              {{ group.label }}
            </div>

            <div
              v-for="option in group.options"
              :id="optionId(option)"
              :key="`option-${option.index}`"
              role="option"
              :aria-selected="isSelected(option) ? 'true' : 'false'"
              :aria-disabled="option.disabled || undefined"
              :data-index="option.index"
              :class="optionClass(option)"
              @mousedown.prevent
              @click="selectOption(option)"
              @mousemove="setActive(option)"
            >
              <slot name="option" :option="option.raw" :label="option.label" :selected="isSelected(option)">
                <span class="min-w-0 flex-1 truncate">{{ option.label }}</span>
                <Icon
                  v-if="isSelected(option)"
                  icon="lucide:check"
                  aria-hidden="true"
                  class="shrink-0 w-icon-small h-icon-small"
                />
              </slot>
            </div>
          </div>
        </div>
      </Transition>
    </Teleport>
  </div>
</template>

<script setup>
/**
 * Dropdown / select.
 *
 * <Select v-model="status" label="Status" :options="['To Do', 'In Progress', 'Done']" />
 *
 * // or with an API-shaped list, no mapping needed (label/value auto-detected)
 * <Select v-model="task.statusId" label="Status" :options="statuses" :option-value="'id'" />
 *
 * // or explicit objects / mixed
 * <Select v-model="priority" :options="[{ label: 'High', value: 'high' }, ...]" />
 *
 * // grouped
 * <Select :options="[{ label: 'Open', options: ['To Do', 'In Progress'] }, { label: 'Closed', options: ['Done'] }]" />
 */
import { computed, nextTick, onBeforeUnmount, ref, useAttrs, watch } from 'vue'
import { Icon } from '@iconify/vue'
import { useFormField } from '~/composables/useFormField'
import { cn } from '~/utils/cn'

defineOptions({ inheritAttrs: false })

const props = defineProps({
  // The selected value. Matches an option's resolved value (see optionValue).
  modelValue: { type: [String, Number, Boolean, Object], default: null },
  /**
   * Any of:
   *   ['Draft', 'Published']                               (primitives)
   *   [{ label: 'Draft', value: 1 }, ...]                   (objects)
   *   [{ label: 'Open', options: [...] }, ...]              (optgroups)
   */
  options: { type: Array, default: () => [] },
  // Key name (or accessor fn) used to read the label off an object option.
  // Default fallbacks: label -> name -> text -> title.
  optionLabel: { type: [String, Function], default: undefined },
  // Key name (or accessor fn) used to read the value off an object option.
  // Default fallbacks: value -> id -> key.
  optionValue: { type: [String, Function], default: undefined },
  // Key used to read an option's disabled flag (defaults to `disabled`).
  optionDisabled: { type: String, default: 'disabled' },
  // Optional custom equality for values that aren't primitives.
  valueCompare: { type: Function, default: undefined },

  id: { type: String, default: undefined },
  label: { type: String, default: undefined },
  hint: { type: String, default: undefined },
  error: { type: String, default: undefined },
  placeholder: { type: String, default: undefined },
  noOptionsText: { type: String, default: 'No options' },
  disabled: { type: Boolean, default: false },
  required: { type: Boolean, default: false },
  size: { type: String, default: 'md', validator: (v) => ['sm', 'md', 'lg'].includes(v) },
  // Shows an inline "x" button once something is selected.
  clearable: { type: Boolean, default: false },
  // Max height of the dropdown list, in px.
  menuMaxHeight: { type: Number, default: 288 },
})

const emit = defineEmits(['update:modelValue', 'change', 'clear', 'open', 'close', 'focus', 'blur'])

const slots = defineSlots()
const attrs = useAttrs()
const { fieldId, hintId, errorId, describedBy, ariaInvalid } = useFormField(props)

const triggerRef = ref(null)
const buttonRef = ref(null)
const panelRef = ref(null)

const listboxId = computed(() => `${fieldId.value}-listbox`)
const labelId = computed(() => `${fieldId.value}-label`)
// Only claim a label relationship when one is actually rendered.
const ariaLabelledby = computed(() => (props.label ? labelId.value : undefined))

/* ---------------------------------------------------------------------- */
/* Option normalization                                                    */
/* ---------------------------------------------------------------------- */

function resolveBy(accessor, raw, fallbacks) {
  if (typeof accessor === 'function') return accessor(raw)
  if (typeof accessor === 'string' && raw[accessor] !== undefined) return raw[accessor]
  for (const key of fallbacks) {
    if (raw[key] !== undefined) return raw[key]
  }
  return undefined
}

function toLeaf(raw) {
  // Primitives stand in for both label and value — `['A', 'B']` just works.
  if (raw === null || typeof raw !== 'object') {
    return { label: raw == null ? '' : String(raw), value: raw, disabled: false, raw, index: -1 }
  }

  const value = resolveBy(props.optionValue, raw, ['value', 'id', 'key'])
  const label = resolveBy(props.optionLabel, raw, ['label', 'name', 'text', 'title'])
  return {
    // Falling back to the value keeps label-less objects readable.
    label: label === undefined ? String(value ?? '') : String(label),
    value: value === undefined ? raw : value,
    disabled: !!(raw.disabled || raw[props.optionDisabled]),
    raw,
    index: -1,
  }
}

const isGroup = (entry) => entry !== null && typeof entry === 'object' && Array.isArray(entry.options)

// One normalization pass produces both the render structure (groups) and a
// flat, ordered list (flatOptions) used for keyboard nav / typeahead.
const normalized = computed(() => {
  const flat = []
  const groups = []

  for (const entry of props.options ?? []) {
    const bucket = []
    const entries = isGroup(entry) ? entry.options : [entry]

    for (const item of entries) {
      const leaf = toLeaf(item)
      leaf.index = flat.length
      flat.push(leaf)
      bucket.push(leaf)
    }

    groups.push({ label: isGroup(entry) ? String(entry.label ?? '') : '', options: bucket })
  }

  return { flat, groups }
})

const flatOptions = computed(() => normalized.value.flat)
const groups = computed(() => normalized.value.groups)

const isEmptyValue = (value) => value === null || value === undefined || value === ''

function matches(a, b) {
  if (props.valueCompare) return !!props.valueCompare(a, b)
  if (Object.is(a, b)) return true

  // Object-valued options: compare the underlying `value` when both sides
  // expose one, otherwise fall back to reference identity.
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    return 'value' in a && 'value' in b ? matches(a.value, b.value) : false
  }

  // Primitives: an id from a form field/URL (string) versus the same id from
  // the API (number) is the most common mismatch in practice — absorb it
  // rather than silently rendering nothing as selected.
  const bothPrimitive =
    (typeof a === 'string' || typeof a === 'number' || typeof a === 'boolean') &&
    (typeof b === 'string' || typeof b === 'number' || typeof b === 'boolean')
  if (bothPrimitive) return String(a) === String(b)

  return false
}

const selectedOption = computed(() => {
  if (isEmptyValue(props.modelValue)) return null
  return flatOptions.value.find((option) => matches(option.value, props.modelValue)) ?? null
})

const isSelected = (option) => matches(option.value, props.modelValue)

const hasSelection = computed(() => !isEmptyValue(props.modelValue))
const displayText = computed(() => {
  if (selectedOption.value) return selectedOption.value.label
  // Value that isn't in `options` (e.g. straight from the API) — still show it.
  if (hasSelection.value && typeof props.modelValue !== 'object') return String(props.modelValue)
  return props.placeholder ?? ''
})

const showClearButton = computed(() => props.clearable && !props.disabled && hasSelection.value)

/* ---------------------------------------------------------------------- */
/* Sizing + styling                                                        */
/* ---------------------------------------------------------------------- */

const isOpen = ref(false)
const placement = ref('bottom')
const activeIndex = ref(-1)

const sizeStyles = {
  sm: { shell: 'h-8 gap-1.5 px-2.5', text: 'text-secondary font-secondary', icon: 'h-icon-small w-icon-small' },
  md: { shell: 'h-10 gap-2 px-3', text: 'text-body font-body', icon: 'h-icon-normal w-icon-normal' },
  lg: { shell: 'h-12 gap-2 px-4', text: 'text-heading font-heading', icon: 'h-icon-large w-icon-large' },
}
const currentSize = computed(() => sizeStyles[props.size])

const shellClass = computed(() =>
  cn(
    'flex w-full items-center rounded-input border bg-surface-1 transition-colors duration-hover ease-out',
    currentSize.value.shell,
    props.disabled
      ? 'cursor-not-allowed border-border-disabled bg-surface-disabled'
      : props.error
        ? 'border-danger focus-within:ring-2 focus-within:ring-danger focus-within:ring-offset-2 focus-within:ring-offset-surface-1'
        : 'border-border hover:border-border-strong focus-within:ring-2 focus-within:ring-primary focus-within:ring-offset-2 focus-within:ring-offset-surface-1',
    // The open list is an active state, not a hover/focus state — keep the
    // border highlighted so it reads as "attached" to the panel below it.
    isOpen.value && !props.error && !props.disabled ? 'border-primary' : ''
  )
)

const optionClass = (option) => {
  const active = isOpen.value && activeIndex.value === option.index
  return cn(
    'flex cursor-pointer select-none items-center gap-2 rounded-control px-2.5 py-2 text-secondary font-secondary transition-colors duration-hover ease-out',
    option.disabled
      ? 'cursor-not-allowed text-text-disabled'
      : active
        ? 'bg-primary-subtle text-primary-text'
        : 'text-text',
    active && option.disabled ? 'bg-surface-3' : ''
  )
}

const optionId = (option) => `${fieldId.value}-option-${option.index}`

const activeDescendantId = computed(() =>
  isOpen.value && activeIndex.value >= 0 ? optionId({ index: activeIndex.value }) : undefined
)

const restAttrs = computed(() => {
  const { class: _class, ...rest } = attrs
  return rest
})

/* ---------------------------------------------------------------------- */
/* Open / close / positioning                                              */
/* ---------------------------------------------------------------------- */

const panelStyle = ref({})

function updatePosition() {
  const rect = triggerRef.value?.getBoundingClientRect()
  if (!rect) return

  const gap = 4
  const margin = 8
  const spaceBelow = window.innerHeight - rect.bottom - gap - margin
  const spaceAbove = rect.top - gap - margin

  // Flip upward only when below is genuinely cramped and above is roomier.
  const shouldFlip = spaceBelow < Math.min(160, props.menuMaxHeight) && spaceAbove > spaceBelow
  placement.value = shouldFlip ? 'top' : 'bottom'

  const maxHeight = Math.max(80, Math.min(props.menuMaxHeight, shouldFlip ? spaceAbove : spaceBelow))

  panelStyle.value = {
    left: `${rect.left}px`,
    width: `${rect.width}px`,
    maxHeight: `${maxHeight}px`,
    ...(shouldFlip
      ? { bottom: `${window.innerHeight - rect.top + gap}px` }
      : { top: `${rect.bottom + gap}px` }),
  }
}

function scrollActiveIntoView() {
  panelRef.value?.querySelector(`[data-index="${activeIndex.value}"]`)?.scrollIntoView({ block: 'nearest' })
}

function firstEnabledIndex() {
  return flatOptions.value.findIndex((option) => !option.disabled)
}

function lastEnabledIndex() {
  for (let i = flatOptions.value.length - 1; i >= 0; i--) {
    if (!flatOptions.value[i].disabled) return i
  }
  return -1
}

function openMenu(prefer = 'selected') {
  if (props.disabled || isOpen.value) return

  const selectedIndex = selectedOption.value?.index ?? -1
  if (selectedIndex >= 0) activeIndex.value = selectedIndex
  else activeIndex.value = prefer === 'last' ? lastEnabledIndex() : firstEnabledIndex()

  updatePosition()
  isOpen.value = true
  emit('open')
  nextTick(scrollActiveIntoView)
}

function closeMenu({ focus = false } = {}) {
  if (!isOpen.value) return
  isOpen.value = false
  activeIndex.value = -1
  emit('close')
  if (focus) nextTick(() => buttonRef.value?.focus())
}

function onShellClick(event) {
  if (props.disabled) return
  // The clear button handles its own click (and stops propagation), but guard
  // anyway so a mid-flight event can't reopen the menu right after clearing.
  if (event.target?.closest?.('[data-select-clear]')) return

  // A keyboard-activated button click reports detail === 0. That click is a
  // by-product of Enter/Space, and onKeydown already handled the state change
  // — toggling again here would immediately re-close the menu it just opened.
  if (event.detail === 0) return

  buttonRef.value?.focus()
  if (isOpen.value) closeMenu()
  else openMenu()
}

function clearSelection() {
  emit('update:modelValue', null)
  emit('clear')
  closeMenu()
  buttonRef.value?.focus()
}

function selectOption(option) {
  if (!option || option.disabled) return

  if (!matches(option.value, props.modelValue)) {
    emit('update:modelValue', option.value)
    emit('change', option.value, option.raw)
  }
  closeMenu({ focus: true })
}

function setActive(option) {
  if (!option || option.disabled || activeIndex.value === option.index) return
  activeIndex.value = option.index
}

/* ---------------------------------------------------------------------- */
/* Keyboard + typeahead                                                    */
/* ---------------------------------------------------------------------- */

function moveActive(delta) {
  const list = flatOptions.value
  if (!list.length) return

  let index = activeIndex.value
  for (let step = 0; step < list.length; step++) {
    index = index < 0 ? (delta > 0 ? 0 : list.length - 1) : (index + delta + list.length) % list.length
    if (!list[index].disabled) {
      activeIndex.value = index
      return
    }
  }
}

let searchBuffer = ''
let searchTimer = null

function handleTypeahead(char) {
  clearTimeout(searchTimer)

  // Repeating the same letter cycles through options starting with it rather
  // than searching for "aa" — matching native <select> behavior.
  const lowered = char.toLowerCase()
  const isRepeat = searchBuffer.length > 0 && [...searchBuffer].every((c) => c === lowered)
  searchBuffer = isRepeat ? lowered : searchBuffer + lowered

  searchTimer = setTimeout(() => {
    searchBuffer = ''
  }, 500)

  const list = flatOptions.value
  if (!list.length) return

  // Search forward from the active option so repeating a letter cycles.
  const start = activeIndex.value >= 0 ? activeIndex.value : -1
  const ordered = [...list.slice(start + 1), ...list.slice(0, start + 1)]
  const hit = ordered.find((option) => !option.disabled && option.label.toLowerCase().startsWith(searchBuffer))
  if (!hit) return

  if (!isOpen.value) openMenu()
  activeIndex.value = hit.index
  nextTick(scrollActiveIntoView)
}

function onKeydown(event) {
  if (props.disabled) return

  const { key } = event
  const isPlainChar = key.length === 1 && !event.metaKey && !event.ctrlKey && !event.altKey

  if (!isOpen.value) {
    if (key === 'ArrowDown' || key === 'ArrowUp' || key === 'Enter' || key === ' ' || key === 'Spacebar') {
      // Enter/Space would otherwise fire a click that bubbles to the shell.
      event.preventDefault()
      openMenu(key === 'ArrowUp' ? 'last' : 'selected')
      return
    }
    if (key === 'Home' || key === 'End') {
      event.preventDefault()
      openMenu()
      activeIndex.value = key === 'Home' ? firstEnabledIndex() : lastEnabledIndex()
      nextTick(scrollActiveIntoView)
      return
    }
    if (isPlainChar) handleTypeahead(key)
    return
  }

  switch (key) {
    case 'ArrowDown':
      event.preventDefault()
      moveActive(1)
      break
    case 'ArrowUp':
      event.preventDefault()
      moveActive(-1)
      break
    case 'Home':
      event.preventDefault()
      activeIndex.value = firstEnabledIndex()
      break
    case 'End':
      event.preventDefault()
      activeIndex.value = lastEnabledIndex()
      break
    case 'Enter':
    case ' ':
    case 'Spacebar':
      event.preventDefault()
      selectOption(flatOptions.value[activeIndex.value])
      break
    case 'Escape':
      // Don't let Escape bubble up and close an ancestor dialog too.
      event.preventDefault()
      event.stopPropagation()
      closeMenu()
      break
    case 'Tab':
      // Commit nothing, just dismiss and let focus move on naturally.
      closeMenu()
      break
    default:
      if (isPlainChar) {
        event.preventDefault()
        handleTypeahead(key)
      }
  }
}

watch(activeIndex, () => {
  if (isOpen.value) nextTick(scrollActiveIntoView)
})

// If the option list shrinks while open (e.g. async options reload), the
// highlighted index could point past the end — snap it back to a real option.
watch(flatOptions, (list) => {
  if (!isOpen.value) return
  if (!list.length) {
    activeIndex.value = -1
    return
  }
  if (activeIndex.value >= list.length) activeIndex.value = lastEnabledIndex()
})

/* ---------------------------------------------------------------------- */
/* Dismissal / repositioning listeners                                     */
/* ---------------------------------------------------------------------- */

function onDocumentPointerDown(event) {
  const target = event.target
  if (triggerRef.value?.contains(target)) return
  if (panelRef.value?.contains(target)) return
  closeMenu()
}

function addListeners() {
  document.addEventListener('pointerdown', onDocumentPointerDown, true)
  window.addEventListener('resize', updatePosition)
  // Capture phase so scrolling any ancestor (not just window) repositions.
  window.addEventListener('scroll', updatePosition, true)
}

function removeListeners() {
  document.removeEventListener('pointerdown', onDocumentPointerDown, true)
  window.removeEventListener('resize', updatePosition)
  window.removeEventListener('scroll', updatePosition, true)
}

watch(isOpen, (open) => {
  if (open) addListeners()
  else removeListeners()
})

// A select that becomes disabled while open would strand the listbox.
watch(
  () => props.disabled,
  (disabled) => {
    if (disabled) closeMenu()
  }
)

onBeforeUnmount(removeListeners)

defineExpose({ focus: () => buttonRef.value?.focus(), open: openMenu, close: closeMenu })
</script>
