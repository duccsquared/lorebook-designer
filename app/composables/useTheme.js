const STORAGE_KEY = 'theme'

// Storage can be blocked by browser privacy settings, in which case it throws
const readSavedTheme = () => {
  try {
    return localStorage.getItem(STORAGE_KEY)
  } catch {
    return null
  }
}

const saveTheme = (theme) => {
  try {
    localStorage.setItem(STORAGE_KEY, theme)
  } catch {
    // The choice then only lasts until reload
  }
}

export const useTheme = () => {
  const isDark = useState('isDark', () => false)

  const applyTheme = () => {
    if (import.meta.client) {
      document.documentElement.classList.toggle('dark', isDark.value)
    }
  }

  const toggle = () => {
    isDark.value = !isDark.value
    applyTheme()
    saveTheme(isDark.value ? 'dark' : 'light')
  }

  // A saved choice wins over the system setting
  const initTheme = () => {
    if (import.meta.client) {
      const saved = readSavedTheme()
      isDark.value = saved
        ? saved === 'dark'
        : window.matchMedia('(prefers-color-scheme: dark)').matches
      applyTheme()
    }
  }

  return { isDark, toggle, initTheme }
}
