import type {
  CommunityProjectDto,
  ProjectVisibilityDto,
  SharedProjectDto,
} from '@/engine/cloud/api'
import { defineStore } from 'pinia'
import { ref } from 'vue'
import { cloudApi, CloudApiError } from '@/engine/cloud/api'
import { t } from '@/i18n'
import { useCloudStore } from './cloud'
import { useProjectStore } from './project'

function describeError(e: unknown): string {
  if (e instanceof CloudApiError)
    return e.message
  if (e instanceof Error)
    return e.message
  return t('stores.unknownError')
}

/**
 * Сообщество: галерея публичных проектов, ссылки-приглашения и лайки.
 * Все сетевые вызовы идут через `cloudApi`, авторизация — из cloudStore.
 */
export const useCommunityStore = defineStore('community', () => {
  const cloud = useCloudStore()

  const items = ref<CommunityProjectDto[]>([])
  const loading = ref(false)
  const error = ref<string | null>(null)
  const sort = ref<'popular' | 'recent'>('popular')
  const query = ref('')

  const shared = ref<SharedProjectDto | null>(null)
  const visibility = ref<ProjectVisibilityDto | null>(null)
  const busy = ref(false)

  async function loadList(): Promise<boolean> {
    loading.value = true
    error.value = null
    try {
      items.value = await cloudApi.listCommunity(cloud.apiBase, {
        token: cloud.token ?? undefined,
        sort: sort.value,
        q: query.value.trim() || undefined,
      })
      return true
    } catch (e) {
      error.value = describeError(e)
      items.value = []
      return false
    } finally {
      loading.value = false
    }
  }

  async function loadShared(token: string): Promise<boolean> {
    loading.value = true
    error.value = null
    try {
      shared.value = await cloudApi.getShared(cloud.apiBase, token)
      return true
    } catch (e) {
      shared.value = null
      error.value = describeError(e)
      return false
    } finally {
      loading.value = false
    }
  }

  /** Загрузить проект по ссылке-приглашению и открыть его как свою копию. */
  async function openSharedInEditor(token: string): Promise<boolean> {
    if (!(await loadShared(token)))
      return false
    if (!shared.value)
      return false
    return useProjectStore().loadSharedProject(shared.value.data)
  }

  /** Открыть публикацию из галереи в редакторе как собственную копию. */
  function openCommunityProject(item: Pick<CommunityProjectDto, 'data'>): boolean {
    return useProjectStore().loadSharedProject(item.data)
  }

  async function loadVisibility(projectId: string): Promise<ProjectVisibilityDto | null> {
    if (!cloud.token)
      return null
    try {
      visibility.value = await cloudApi.visibility(cloud.apiBase, cloud.token, projectId)
      return visibility.value
    } catch (e) {
      error.value = describeError(e)
      visibility.value = null
      return null
    }
  }

  async function createShareLink(projectId: string): Promise<string | null> {
    if (!cloud.token) {
      error.value = t('stores.community.loginToCreateLink')
      return null
    }
    busy.value = true
    error.value = null
    try {
      const res = await cloudApi.share(cloud.apiBase, cloud.token, projectId)
      visibility.value = {
        share_token: res.share_token,
        is_public: visibility.value?.is_public ?? false,
        description: visibility.value?.description ?? '',
      }
      return res.share_token
    } catch (e) {
      error.value = describeError(e)
      return null
    } finally {
      busy.value = false
    }
  }

  async function revokeShareLink(projectId: string): Promise<boolean> {
    if (!cloud.token)
      return false
    busy.value = true
    error.value = null
    try {
      await cloudApi.unshare(cloud.apiBase, cloud.token, projectId)
      visibility.value = {
        share_token: null,
        is_public: visibility.value?.is_public ?? false,
        description: visibility.value?.description ?? '',
      }
      return true
    } catch (e) {
      error.value = describeError(e)
      return false
    } finally {
      busy.value = false
    }
  }

  async function setPublished(
    projectId: string,
    published: boolean,
    description?: string,
  ): Promise<boolean> {
    if (!cloud.token) {
      error.value = t('stores.community.loginToPublish')
      return false
    }
    busy.value = true
    error.value = null
    try {
      visibility.value = await cloudApi.publish(
        cloud.apiBase,
        cloud.token,
        projectId,
        published,
        description,
      )
      return true
    } catch (e) {
      error.value = describeError(e)
      return false
    } finally {
      busy.value = false
    }
  }

  async function toggleLike(id: string): Promise<boolean> {
    if (!cloud.token) {
      error.value = t('stores.community.loginToLike')
      return false
    }
    error.value = null
    try {
      const res = await cloudApi.likeCommunityProject(cloud.apiBase, cloud.token, id)
      items.value = items.value.map(item =>
        item.id === id
          ? { ...item, liked_by_me: res.liked, like_count: res.like_count }
          : item,
      )
      return true
    } catch (e) {
      error.value = describeError(e)
      return false
    }
  }

  /** Абсолютная ссылка на проект по токену (для копирования/отправки клиенту). */
  function shareUrl(token: string): string {
    const base = (import.meta.env.BASE_URL || '/').replace(/\/+$/, '')
    const origin = typeof location !== 'undefined' ? location.origin : ''
    return `${origin}${base}/?share=${encodeURIComponent(token)}`
  }

  return {
    items,
    loading,
    error,
    sort,
    query,
    shared,
    visibility,
    busy,
    loadList,
    loadShared,
    openSharedInEditor,
    openCommunityProject,
    loadVisibility,
    createShareLink,
    revokeShareLink,
    setPublished,
    toggleLike,
    shareUrl,
  }
})
