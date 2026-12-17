import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import useNotification from '~/composables/useNotification'

describe('useNotification', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    // Stand-in for Nuxt's auto-imported useState: one shared value per key
    const state = new Map()
    vi.stubGlobal('useState', (key, init) => {
      if (!state.has(key)) state.set(key, { value: init() })
      return state.get(key)
    })
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  const titles = (notifications) => notifications.value.map((n) => n.title)

  it('removes the toast that expired, not the oldest one', () => {
    const { notifications, showSuccess, showError } = useNotification()
    showSuccess('long', '', 10000)
    showError('short', '', 1000)

    vi.advanceTimersByTime(1000)

    expect(titles(notifications)).toEqual(['long'])
  })

  it('leaves other toasts alone when a dismissed one times out', () => {
    const { notifications, showSuccess, removeNotif } = useNotification()
    showSuccess('first', '', 1000)
    showSuccess('second', '', 5000)
    removeNotif(notifications.value[0].id)

    vi.advanceTimersByTime(1000)

    expect(titles(notifications)).toEqual(['second'])
  })
})
