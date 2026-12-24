<script setup lang="ts">
import { onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { useCommunityStore } from '@/stores/community'
import { useUIStore } from '@/stores/ui'

const router = useRouter()
const communityStore = useCommunityStore()
const uiStore = useUIStore()

function formatDate(value: string): string {
  const d = new Date(value)
  if (Number.isNaN(d.getTime()))
    return value
  return d.toLocaleDateString('ru-RU', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  })
}

function moduleCount(data: unknown): number {
  const modules = (data as { modules?: unknown } | null)?.modules
  return Array.isArray(modules) ? modules.length : 0
}

function openProject(index: number) {
  const item = communityStore.items[index]
  if (!item)
    return
  if (communityStore.openCommunityProject(item)) {
    void router.push({ name: 'editor' })
    uiStore.addToast('success', `Проект «${item.name}» открыт в редакторе`)
  } else {
    uiStore.addToast('error', 'Не удалось открыть проект')
  }
}

async function like(index: number) {
  const item = communityStore.items[index]
  if (!item)
    return
  const ok = await communityStore.toggleLike(item.id)
  if (!ok) {
    uiStore.addToast('error', communityStore.error ?? 'Не удалось поставить лайк')
  }
}

async function refresh() {
  const ok = await communityStore.loadList()
  if (!ok) {
    uiStore.addToast('error', communityStore.error ?? 'Не удалось загрузить галерею')
  }
}

onMounted(() => {
  void refresh()
})
</script>

<template>
  <div class="community-view" data-testid="community-view">
    <div class="community-head">
      <div>
        <h2 class="view-title">
          Сообщество
        </h2>
        <p class="text-sm text-muted">
          Публичные проекты участников: откройте чужую планировку как основу
          для своей или опубликуйте собственный проект в «Настройках».
        </p>
      </div>
      <div class="community-controls">
        <input
          v-model="communityStore.query"
          class="input input-sm"
          data-testid="community-search"
          placeholder="Поиск по названию и описанию…"
          @keyup.enter="refresh"
        >
        <select
          v-model="communityStore.sort"
          class="input input-sm"
          data-testid="community-sort"
          @change="refresh"
        >
          <option value="popular">
            Популярные
          </option>
          <option value="recent">
            Новые
          </option>
        </select>
        <button
          class="btn btn-secondary btn-sm"
          data-testid="community-refresh"
          :disabled="communityStore.loading"
          @click="refresh"
        >
          {{ communityStore.loading ? 'Загрузка…' : 'Найти' }}
        </button>
      </div>
    </div>

    <p v-if="communityStore.error" class="community-error text-sm">
      {{ communityStore.error }}
    </p>

    <div v-if="!communityStore.loading && communityStore.items.length === 0" class="panel">
      <p class="text-muted">
        Пока нет опубликованных проектов. Сохраните проект в облако и
        опубликуйте его на вкладке «Настройки».
      </p>
    </div>

    <div v-else class="community-grid">
      <article
        v-for="(item, index) in communityStore.items"
        :key="item.id"
        class="panel community-card"
        :data-testid="`community-card-${item.id}`"
      >
        <div class="community-card-head">
          <h3 class="community-card-title">
            {{ item.name }}
          </h3>
          <span class="badge badge-plain">{{ moduleCount(item.data) }} мод.</span>
        </div>
        <p v-if="item.description" class="text-sm community-desc">
          {{ item.description }}
        </p>
        <p v-else class="text-sm text-muted">
          Без описания
        </p>
        <div class="community-card-meta text-xs text-muted">
          Обновлён {{ formatDate(item.updated_at) }}
        </div>
        <div class="community-card-actions">
          <button
            class="btn btn-secondary btn-sm community-like"
            :class="{ liked: item.liked_by_me }"
            :data-testid="`community-like-${item.id}`"
            :title="item.liked_by_me ? 'Убрать лайк' : 'Нравится'"
            @click="like(index)"
          >
            {{ item.liked_by_me ? '♥' : '♡' }} {{ item.like_count }}
          </button>
          <button
            class="btn btn-primary btn-sm"
            :data-testid="`community-open-${item.id}`"
            @click="openProject(index)"
          >
            Открыть в редакторе
          </button>
        </div>
      </article>
    </div>
  </div>
</template>

<style scoped>
.community-view {
  padding: 24px;
  height: 100%;
  overflow-y: auto;
}
.community-head {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
  margin-bottom: 20px;
}
.view-title {
  font-size: 20px;
  font-weight: 700;
  margin-bottom: 4px;
}
.community-controls {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
}
.community-controls .input {
  min-width: 180px;
}
.community-error {
  color: var(--color-danger, #dc2626);
  margin-bottom: 12px;
}
.community-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
  gap: 16px;
}
.community-card {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.community-card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.community-card-title {
  font-size: 15px;
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.community-desc {
  min-height: 36px;
  overflow-wrap: anywhere;
}
.community-card-meta {
  margin-top: auto;
}
.community-card-actions {
  display: flex;
  gap: 8px;
  justify-content: space-between;
  align-items: center;
}
.community-like {
  min-width: 64px;
}
.community-like.liked {
  color: var(--color-primary-text);
  border-color: var(--color-primary);
}
</style>
