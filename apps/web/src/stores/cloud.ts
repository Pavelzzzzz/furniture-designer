import type { CloudProject, CloudUser } from '@/engine/cloud/api'
import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { cloudApi, CloudApiError, normalizeApiBase } from '@/engine/cloud/api'
import { useProjectStore } from './project'

const STORAGE_KEY = 'furniture-cloud'

interface PersistedCloud {
  apiBase: string
  token: string | null
  user: CloudUser | null
}

function loadPersisted(): PersistedCloud {
  try {
    const raw = globalThis.localStorage?.getItem(STORAGE_KEY)
    if (raw) {
      const p = JSON.parse(raw) as Partial<PersistedCloud>
      const user
        = p.user
          && typeof p.user.id === 'string'
          && typeof p.user.email === 'string'
          ? {
              id: p.user.id,
              email: p.user.email,
              created_at:
                typeof p.user.created_at === 'string' ? p.user.created_at : '',
            }
          : null
      return {
        apiBase:
          typeof p.apiBase === 'string' ? normalizeApiBase(p.apiBase) : '/api',
        token: typeof p.token === 'string' ? p.token : null,
        user,
      }
    }
  } catch {
    // corrupted storage — start fresh
  }
  return { apiBase: '/api', token: null, user: null }
}

function describeError(e: unknown): string {
  if (e instanceof CloudApiError)
    return e.message
  if (e instanceof Error)
    return e.message
  return 'Неизвестная ошибка'
}

export const useCloudStore = defineStore('cloud', () => {
  const initial = loadPersisted()
  const apiBase = ref(initial.apiBase)
  const token = ref<string | null>(initial.token)
  const user = ref<CloudUser | null>(initial.user)
  const projects = ref<CloudProject[]>([])
  const busy = ref(false)
  const error = ref<string | null>(null)
  const status = ref<string | null>(null)

  const isAuthenticated = computed(() => Boolean(token.value && user.value))

  function persist() {
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          apiBase: apiBase.value,
          token: token.value,
          user: user.value,
        }),
      )
    } catch {
      // storage may be unavailable (private mode / quota)
    }
  }

  function setApiBase(value: string) {
    apiBase.value = normalizeApiBase(value)
    error.value = null
    status.value = null
    persist()
  }

  function clearMessages() {
    error.value = null
    status.value = null
  }

  async function run<T>(fn: () => Promise<T>): Promise<T | undefined> {
    busy.value = true
    error.value = null
    status.value = null
    try {
      return await fn()
    } catch (e) {
      error.value = describeError(e)
      return undefined
    } finally {
      busy.value = false
    }
  }

  function logout() {
    token.value = null
    user.value = null
    projects.value = []
    persist()
  }

  async function register(email: string, password: string): Promise<boolean> {
    const ok = await run(async () => {
      const res = await cloudApi.register(apiBase.value, email, password)
      token.value = res.token
      user.value = res.user
      persist()
      projects.value = await cloudApi.listProjects(apiBase.value, res.token)
      status.value = 'Регистрация выполнена'
      return true
    })
    return ok ?? false
  }

  async function login(email: string, password: string): Promise<boolean> {
    const ok = await run(async () => {
      const res = await cloudApi.login(apiBase.value, email, password)
      token.value = res.token
      user.value = res.user
      persist()
      projects.value = await cloudApi.listProjects(apiBase.value, res.token)
      status.value = 'Вход выполнен'
      return true
    })
    return ok ?? false
  }

  /** Validate the stored token and refresh the project list. */
  async function refreshSession() {
    if (!token.value)
      return
    await run(async () => {
      try {
        user.value = await cloudApi.me(apiBase.value, token.value!)
        persist()
        projects.value = await cloudApi.listProjects(apiBase.value, token.value!)
      } catch (e) {
        if (e instanceof CloudApiError && e.status === 401) {
          logout()
          error.value = 'Сессия истекла — войдите снова'
          return
        }
        throw e
      }
    })
  }

  async function fetchProjects(): Promise<boolean> {
    if (!token.value)
      return false
    const ok = await run(async () => {
      projects.value = await cloudApi.listProjects(apiBase.value, token.value!)
      return true
    })
    return ok ?? false
  }

  /** Create or update the current local project in the cloud (manual save). */
  async function saveCurrentProject(): Promise<boolean> {
    const projectStore = useProjectStore()
    if (!token.value) {
      error.value = 'Войдите, чтобы сохранить проект в облако'
      return false
    }
    const ok = await run(async () => {
      const name = projectStore.project.name
      const data = JSON.parse(JSON.stringify(projectStore.project)) as unknown
      const cloudId = projectStore.project.cloudId
      let saved: CloudProject | undefined

      if (cloudId) {
        try {
          saved = await cloudApi.updateProject(
            apiBase.value,
            token.value!,
            cloudId,
            { name, data },
          )
        } catch (e) {
          if (e instanceof CloudApiError && e.status === 404)
            projectStore.setCloudId(undefined) // cloud copy was deleted — create a new one
          else
            throw e
        }
      }
      if (!saved)
        saved = await cloudApi.createProject(apiBase.value, token.value!, name, data)

      projectStore.setCloudId(saved.id)
      projects.value = await cloudApi.listProjects(apiBase.value, token.value!)
      status.value = `Сохранено в облако: ${saved.name}`
      return true
    })
    return ok ?? false
  }

  /** Replace the local project with a cloud copy (manual load). */
  async function loadCloudProject(id: string): Promise<boolean> {
    const projectStore = useProjectStore()
    if (!token.value) {
      error.value = 'Войдите, чтобы загрузить проект'
      return false
    }
    const ok = await run(async () => {
      const cloud = await cloudApi.getProject(apiBase.value, token.value!, id)
      if (!projectStore.loadCloudProject(cloud.data, cloud.id))
        throw new Error('Облачный проект повреждён')
      status.value = `Загружен из облака: ${cloud.name}`
      return true
    })
    return ok ?? false
  }

  async function deleteCloudProject(id: string): Promise<boolean> {
    const projectStore = useProjectStore()
    if (!token.value)
      return false
    const ok = await run(async () => {
      await cloudApi.deleteProject(apiBase.value, token.value!, id)
      if (projectStore.project.cloudId === id)
        projectStore.setCloudId(undefined)
      projects.value = await cloudApi.listProjects(apiBase.value, token.value!)
      status.value = 'Проект удалён из облака'
      return true
    })
    return ok ?? false
  }

  return {
    apiBase,
    token,
    user,
    projects,
    busy,
    error,
    status,
    isAuthenticated,
    setApiBase,
    clearMessages,
    register,
    login,
    logout,
    refreshSession,
    fetchProjects,
    saveCurrentProject,
    loadCloudProject,
    deleteCloudProject,
  }
})
