<script setup lang="ts">
import { onMounted, onUnmounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import ToastContainer from '@/components/feedback/ToastContainer.vue'
import AppHeader from '@/components/layout/AppHeader.vue'
import AssemblyModal from '@/components/layout/AssemblyModal.vue'
import { t } from '@/i18n'
import { useCloudStore } from '@/stores/cloud'
import { useCommunityStore } from '@/stores/community'
import { useKbStore } from '@/stores/kb'
import { useProjectStore } from '@/stores/project'
import { useUIStore } from '@/stores/ui'

const route = useRoute()
const router = useRouter()
const projectStore = useProjectStore()
const cloudStore = useCloudStore()
const kbStore = useKbStore()
const uiStore = useUIStore()
const communityStore = useCommunityStore()

/**
 * Сбросить отложенные сохранения перед уходом со страницы: гостевой
 * черновик — в localStorage, облачный — запросом с keepalive.
 */
function flushPendingSaves() {
  projectStore.flushGuestDraft()
  void cloudStore.flushAutosave({ keepalive: true })
}

function onVisibilityChange() {
  if (document.visibilityState === 'hidden')
    flushPendingSaves()
}

function isEditableTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null
  if (!el || !el.tagName)
    return false
  const tag = el.tagName
  return (
    tag === 'INPUT'
    || tag === 'TEXTAREA'
    || tag === 'SELECT'
    || el.isContentEditable
  )
}

/** Global editor hotkeys: undo/redo, arrow-key nudge (Shift = fine), Delete. */
function onKeyDown(e: KeyboardEvent) {
  if (isEditableTarget(e.target))
    return
  const mod = e.ctrlKey || e.metaKey
  const key = e.key.toLowerCase()

  if (mod && key === 'z') {
    e.preventDefault()
    if (e.shiftKey)
      projectStore.redo()
    else projectStore.undo()
    return
  }
  if (mod && key === 'y') {
    e.preventDefault()
    projectStore.redo()
    return
  }
  if (mod && key === 'a') {
    e.preventDefault()
    projectStore.selectAllModules()
    return
  }
  if (key === 'escape' && projectStore.selectedModuleIds.length > 0) {
    projectStore.clearSelection()
    return
  }

  const id = projectStore.currentModuleId
  if (!id)
    return

  if (key === 'delete' || key === 'backspace') {
    e.preventDefault()
    if (projectStore.selectedModuleIds.length > 0) {
      projectStore.deleteSelected()
      return
    }
    projectStore.deleteModule(id)
    projectStore.setCurrentModule(null)
    return
  }

  const step = e.shiftKey ? 10 : 50
  const deltas: Record<string, { x: number, z: number }> = {
    arrowleft: { x: -step, z: 0 },
    arrowright: { x: step, z: 0 },
    arrowup: { x: 0, z: -step },
    arrowdown: { x: 0, z: step },
  }
  const d = deltas[key]
  if (!d)
    return
  e.preventDefault()
  const sel = projectStore.selectedModuleIds
  if (sel.length > 1) {
    // Групповой сдвиг: одно действие undo на всё выделение.
    const items = sel
      .map(sid => projectStore.modules.find(m => m.id === sid))
      .filter((m): m is NonNullable<typeof m> => !!m)
      .map(m => ({
        id: m.id,
        position: { x: m.position.x + d.x, y: m.position.y, z: m.position.z + d.z },
      }))
    projectStore.moveModules(items, 'nudge')
    return
  }
  const mod2 = projectStore.modules.find(m => m.id === id)
  if (mod2) {
    projectStore.moveModule(id, {
      x: mod2.position.x + d.x,
      y: mod2.position.y,
      z: mod2.position.z + d.z,
    })
  }
}

/** Открыть проект по ссылке-приглашению `/?share=<token>`. */
async function openShareFromQuery() {
  const raw = route.query.share
  const shareToken = Array.isArray(raw) ? raw[0] : raw
  if (typeof shareToken !== 'string' || !shareToken.trim())
    return
  const ok = await communityStore.openSharedInEditor(shareToken.trim())
  if (ok) {
    uiStore.addToast('success', t('app.shareOpened'))
    await router.replace({ name: 'editor' })
  } else {
    uiStore.addToast('error', communityStore.error ?? t('app.shareInvalid'))
  }
}

onMounted(() => {
  void kbStore.load()
  uiStore.initTheme()
  // Гостевой черновик из localStorage (без входа) восстанавливается при старте.
  projectStore.loadGuestDraft()
  // Дожидаемся начальной навигации роутера: до isReady() route.query пуст.
  void router.isReady().then(() => openShareFromQuery())
  window.addEventListener('keydown', onKeyDown)
  window.addEventListener('pagehide', flushPendingSaves)
  document.addEventListener('visibilitychange', onVisibilityChange)
})

onUnmounted(() => {
  window.removeEventListener('keydown', onKeyDown)
  window.removeEventListener('pagehide', flushPendingSaves)
  document.removeEventListener('visibilitychange', onVisibilityChange)
})
</script>

<template>
  <div class="app">
    <AppHeader />

    <main class="app-main">
      <router-view />
    </main>

    <AssemblyModal />
    <ToastContainer />
  </div>
</template>

<style scoped>
.app {
  display: flex;
  flex-direction: column;
  height: 100%;
  width: 100%;
  background: var(--color-bg);
}

.app-main {
  flex: 1;
  min-height: 0;
  overflow: hidden;
  position: relative;
}
</style>
