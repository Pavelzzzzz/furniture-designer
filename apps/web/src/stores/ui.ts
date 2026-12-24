import { defineStore } from 'pinia'
import { ref } from 'vue'

export const useUIStore = defineStore('ui', () => {
  const showToolbar = ref(true)
  const showSidebar = ref(true)
  const activeTab = ref<'modules' | 'materials' | 'hardware' | 'properties'>(
    'modules',
  )
  const sidebarTab = ref<
    | 'modules'
    | 'tree'
    | 'plan'
    | 'properties'
    | 'materials'
    | 'nesting'
    | 'hardware'
    | 'appliances'
    | 'room'
    | 'animation'
    | 'ergonomics'
    | 'constructor'
  >('modules')
  /** Модуль, для которого открыта модалка схемы сборки (null — закрыта). */
  const assemblyModuleId = ref<string | null>(null)
  const theme = ref<'light' | 'dark'>('light')
  const language = ref<'ru' | 'en'>('ru')
  const toasts = ref<
    Array<{
      id: string
      type: 'success' | 'error' | 'warning' | 'info'
      message: string
    }>
  >([])

  function toggleToolbar() {
    showToolbar.value = !showToolbar.value
  }

  function toggleSidebar() {
    showSidebar.value = !showSidebar.value
  }

  function setActiveTab(tab: typeof activeTab.value) {
    activeTab.value = tab
  }

  function setSidebarTab(tab: typeof sidebarTab.value) {
    sidebarTab.value = tab
  }

  function addToast(type: (typeof toasts.value)[0]['type'], message: string) {
    const id = crypto.randomUUID()
    toasts.value.push({ id, type, message })
    setTimeout(() => removeToast(id), 4000)
  }

  function removeToast(id: string) {
    const idx = toasts.value.findIndex(t => t.id === id)
    if (idx >= 0)
      toasts.value.splice(idx, 1)
  }

  function setTheme(t: typeof theme.value) {
    theme.value = t
    document.documentElement.classList.toggle('dark', t === 'dark')
    localStorage.setItem('theme', t)
  }

  function openAssembly(moduleId: string | null) {
    assemblyModuleId.value = moduleId
  }

  function initTheme() {
    const saved = localStorage.getItem('theme') as typeof theme.value | null
    if (saved)
      setTheme(saved)
    else if (window.matchMedia('(prefers-color-scheme: dark)').matches)
      setTheme('dark')
  }

  return {
    showToolbar,
    showSidebar,
    activeTab,
    sidebarTab,
    assemblyModuleId,
    openAssembly,
    theme,
    language,
    toasts,
    toggleToolbar,
    toggleSidebar,
    setActiveTab,
    setSidebarTab,
    addToast,
    removeToast,
    setTheme,
    initTheme,
  }
})
