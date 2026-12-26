<script setup lang="ts">
import type { AppLocale } from '@/i18n'
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { useRoute } from 'vue-router'
import { i18n, setLocale, SUPPORTED_LOCALES, t } from '@/i18n'
import { useCloudStore } from '@/stores/cloud'
import { useProjectStore } from '@/stores/project'
import { useUIStore } from '@/stores/ui'

const route = useRoute()
const uiStore = useUIStore()
const projectStore = useProjectStore()
const cloudStore = useCloudStore()
const importInput = ref<HTMLInputElement | null>(null)

const locale = computed(() => i18n.global.locale.value as AppLocale)

/** Подпись индикатора автосохранения в шапке. */
const autosaveLabel = computed(() => {
  if (cloudStore.isAuthenticated) {
    switch (cloudStore.autosaveStatus) {
      case 'saving':
        return t('header.saving')
      case 'pending':
        return t('header.unsaved')
      case 'error':
        return t('header.autosaveError')
      case 'saved':
        return t('header.saved')
      default:
        return t('header.autosaveReady')
    }
  }
  return projectStore.guestDraftSavedAt
    ? t('header.draftSaved')
    : t('header.localDraft')
})

const autosaveTitle = computed(() => {
  if (cloudStore.autosaveStatus === 'error')
    return cloudStore.autosaveError ?? t('header.autosaveError')
  if (cloudStore.lastSavedAt !== null) {
    return `${t('header.saved')}: ${new Date(cloudStore.lastSavedAt).toLocaleTimeString()}`
  }
  return autosaveLabel.value
})

function retryAutosave() {
  void cloudStore.saveCurrentProject({ silent: true })
}

const baseNavItems = computed(() => [
  { name: 'editor', label: t('nav.editor'), icon: '◧' },
  { name: 'nesting', label: t('nav.nesting'), icon: '▤' },
  { name: 'hardware', label: t('nav.hardware'), icon: '⚙' },
  { name: 'export', label: t('nav.export'), icon: '↧' },
  { name: 'community', label: t('nav.community'), icon: '◎' },
  { name: 'settings', label: t('nav.settings'), icon: '☷' },
])

/** Вкладка админки базы знаний видна только администраторам. */
const navItems = computed(() =>
  cloudStore.isAdmin
    ? [...baseNavItems.value, { name: 'admin', label: t('nav.admin'), icon: '✎' }]
    : baseNavItems.value,
)

function exportProject() {
  const json = projectStore.exportProject()
  const blob = new Blob([json], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `${projectStore.project.name.replace(/\s+/g, '_')}.json`
  a.click()
  URL.revokeObjectURL(url)
  uiStore.addToast('success', t('header.exported'))
}

function importProject() {
  importInput.value?.click()
}

function handleImport(e: Event) {
  const file = (e.target as HTMLInputElement).files?.[0]
  if (!file)
    return
  const reader = new FileReader()
  reader.onload = (event) => {
    const result = event.target?.result as string
    if (projectStore.importProject(result)) {
      uiStore.addToast('success', t('header.imported'))
    } else {
      uiStore.addToast('error', t('header.importError'))
    }
    ;(e.target as HTMLInputElement).value = ''
  }
  reader.readAsText(file)
}

function newProject() {
  // eslint-disable-next-line no-alert -- нативный confirm до появления собственных модалок
  if (confirm(t('header.confirmNew'))) {
    projectStore.newProject()
    uiStore.addToast('success', t('header.newCreated'))
  }
}

function onKeydown(e: KeyboardEvent) {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
    e.preventDefault()
    void saveProject()
  }
}

async function saveProject() {
  const ok = await cloudStore.saveCurrentProject()
  uiStore.addToast(
    ok ? 'success' : 'error',
    ok ? t('header.savedCloud') : (cloudStore.error ?? t('header.saveFailed')),
  )
}

onMounted(() => window.addEventListener('keydown', onKeydown))
onUnmounted(() => window.removeEventListener('keydown', onKeydown))
</script>

<template>
  <header class="app-header">
    <div class="header-left">
      <router-link :to="{ name: 'landing' }" class="logo" :title="t('header.logoTitle')">
        ▣
      </router-link>
      <input
        class="project-name"
        :value="projectStore.project.name"
        :title="t('header.projectNameTitle')"
        @input="e => projectStore.renameProject((e.target as HTMLInputElement).value)"
      >
    </div>

    <nav class="main-nav">
      <router-link
        v-for="item in navItems"
        :key="item.name"
        :to="{ name: item.name }"
        class="nav-link"
        :class="{ active: route.name === item.name }"
      >
        <span class="nav-icon">{{ item.icon }}</span>
        <span class="nav-label">{{ item.label }}</span>
      </router-link>
    </nav>

    <div class="header-right">
      <button
        v-if="cloudStore.autosaveStatus === 'error'"
        class="autosave-status autosave-error"
        data-testid="autosave-status"
        :title="autosaveTitle"
        @click="retryAutosave"
      >
        {{ autosaveLabel }}
      </button>
      <span
        v-else
        class="autosave-status"
        data-testid="autosave-status"
        :class="`autosave-${cloudStore.autosaveStatus}`"
        :title="autosaveTitle"
      >
        {{ autosaveLabel }}
      </span>
      <button
        class="btn btn-ghost btn-sm"
        data-testid="new-project"
        :title="t('header.newProjectTitle')"
        @click="newProject"
      >
        ＋
      </button>
      <button class="btn btn-ghost btn-sm" :title="t('header.importTitle')" @click="importProject">
        ↥
      </button>
      <button class="btn btn-ghost btn-sm" :title="t('header.exportJsonTitle')" @click="exportProject">
        ↧
      </button>
      <button
        class="btn btn-ghost btn-sm"
        :title="uiStore.theme === 'light' ? t('header.darkTheme') : t('header.lightTheme')"
        @click="uiStore.setTheme(uiStore.theme === 'light' ? 'dark' : 'light')"
      >
        {{ uiStore.theme === 'light' ? '☾' : '☀' }}
      </button>
      <select
        class="locale-select"
        data-testid="locale-select"
        :value="locale"
        :title="t('common.settings')"
        @change="setLocale(($event.target as HTMLSelectElement).value as AppLocale)"
      >
        <option v-for="item in SUPPORTED_LOCALES" :key="item.code" :value="item.code">
          {{ item.code.toUpperCase() }}
        </option>
      </select>
      <input ref="importInput" type="file" accept=".json" class="hidden-input" @change="handleImport">
    </div>
  </header>
</template>

<style scoped>
.app-header {
  display: flex;
  align-items: center;
  gap: 16px;
  height: var(--header-height);
  padding: 0 16px;
  background: var(--color-bg-elevated);
  border-bottom: 1px solid var(--color-border);
  flex-shrink: 0;
  z-index: 100;
}

.header-left {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 180px;
}

.logo {
  font-size: 20px;
  color: var(--color-primary-text);
}

.project-name {
  border: none;
  background: transparent;
  font-size: 15px;
  font-weight: 600;
  color: var(--color-text);
  padding: 4px 6px;
  border-radius: var(--radius-sm);
  width: 100%;
  min-width: 0;
}

.project-name:hover {
  background: var(--color-bg);
}
.project-name:focus {
  outline: none;
  background: var(--color-bg);
  box-shadow: 0 0 0 2px var(--color-primary-light);
}

.main-nav {
  display: flex;
  gap: 4px;
  flex: 1;
  justify-content: center;
}

.nav-link {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 12px;
  border-radius: var(--radius-md);
  font-size: 13px;
  font-weight: 500;
  color: var(--color-text-muted);
  text-decoration: none;
  transition: all var(--transition-fast);
}

.nav-link:hover {
  background: var(--color-bg);
  color: var(--color-text);
  text-decoration: none;
}
.nav-link.active {
  background: var(--color-primary-light);
  color: var(--color-primary-text);
}
.nav-icon {
  font-size: 14px;
}

.header-right {
  display: flex;
  align-items: center;
  gap: 2px;
  min-width: 180px;
  justify-content: flex-end;
}

.hidden-input {
  display: none;
}

.autosave-status {
  border: none;
  background: transparent;
  color: var(--color-text-muted);
  font-size: 11px;
  white-space: nowrap;
  padding: 2px 4px;
  border-radius: var(--radius-sm);
}
.autosave-status.autosave-pending,
.autosave-status.autosave-saving {
  color: var(--color-primary-text);
}
.autosave-status.autosave-error {
  color: var(--color-danger, #dc2626);
  cursor: pointer;
}

.locale-select {
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--color-text);
  font-size: 12px;
  padding: 4px 6px;
  cursor: pointer;
}

@media (max-width: 900px) {
  .nav-label {
    display: none;
  }
  .header-left,
  .header-right {
    min-width: auto;
  }
  .autosave-status {
    display: none;
  }
}
@media (max-width: 600px) {
  .app-header {
    gap: 6px;
    padding: 0 8px;
  }
  .main-nav {
    gap: 2px;
    overflow-x: auto;
  }
  .nav-link {
    padding: 6px 8px;
  }
  .project-name {
    max-width: 96px;
  }
}
</style>
