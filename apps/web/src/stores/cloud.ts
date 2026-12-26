import type { CloudAuthResponse, CloudProject, CloudProviders, CloudUser } from '@/engine/cloud/api'
import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { cloudApi, CloudApiError, normalizeApiBase, oauthStartUrl } from '@/engine/cloud/api'
import { oauthErrorMessage } from '@/engine/cloud/oauth'
import { t } from '@/i18n'
import { useProjectStore } from './project'

const STORAGE_KEY = 'furniture-cloud'

/** Trailing debounce for project autosave after authenticated edits. */
const AUTOSAVE_DEBOUNCE_MS = 1000

/** Friendly Russian messages for the API error strings users can hit. */
const API_ERROR_KEYS: Record<string, string> = {
  'Invalid email': 'stores.cloud.invalidEmail',
  'Password must be 8-128 characters long': 'stores.cloud.passwordLength',
  'Email already registered': 'stores.cloud.emailRegistered',
  'Unauthorized': 'stores.cloud.unauthorized',
  'Invalid or expired code': 'stores.cloud.invalidCode',
  'Too many requests, try again later': 'stores.cloud.tooManyRequests',
  'Email not verified': 'stores.cloud.emailNotVerified',
}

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
              is_admin: p.user.is_admin === true,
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
  if (e instanceof CloudApiError) {
    const key = API_ERROR_KEYS[e.message]
    return key ? t(key) : e.message
  }
  if (e instanceof Error)
    return e.message
  return t('stores.unknownError')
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
  /** Последняя ошибка фонового автосохранения (отдельно от ручной ошибки). */
  const autosaveError = ref<string | null>(null)
  /** Есть изменения, ожидающие отложенного автосохранения. */
  const autosavePending = ref(false)
  /** Идёт запрос фонового/ручного сохранения. */
  const autosaveSaving = ref(false)
  /** Время последнего успешного сохранения в облако (мс). */
  const lastSavedAt = ref<number | null>(null)
  /** Email waiting for the verification code from registration. */
  const pendingEmail = ref<string | null>(null)
  /** Email waiting for the password reset code. */
  const resetEmail = ref<string | null>(null)
  /** Dev/e2e only: code returned by a backend with AUTH_DEV_EXPOSE_CODES. */
  const devCode = ref<string | null>(null)
  const providers = ref<CloudProviders>({ google: false })
  let autosaveTimer: ReturnType<typeof setTimeout> | null = null

  const isAuthenticated = computed(() => Boolean(token.value && user.value))
  /** Администратор базы знаний: видит запись /api/kb/* и страницу «Админ». */
  const isAdmin = computed(() => user.value?.is_admin === true)
  /** Состояние индикатора автосохранения в шапке. */
  const autosaveStatus = computed<'idle' | 'pending' | 'saving' | 'saved' | 'error'>(() => {
    if (!isAuthenticated.value)
      return 'idle'
    if (autosaveError.value)
      return 'error'
    if (autosaveSaving.value)
      return 'saving'
    if (autosavePending.value)
      return 'pending'
    if (lastSavedAt.value !== null)
      return 'saved'
    return 'idle'
  })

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

  /** `quiet` — фоновое автосохранение: не трогает busy/error/status. */
  async function run<T>(fn: () => Promise<T>, quiet?: boolean): Promise<T | undefined> {
    if (!quiet) {
      busy.value = true
      error.value = null
      status.value = null
    }
    try {
      return await fn()
    } catch (e) {
      if (quiet)
        autosaveError.value = describeError(e)
      else
        error.value = describeError(e)
      return undefined
    } finally {
      if (!quiet)
        busy.value = false
    }
  }

  async function loadSession(res: CloudAuthResponse) {
    token.value = res.token
    user.value = res.user
    persist()
    projects.value = await cloudApi.listProjects(apiBase.value, res.token)
    // Гостевой черновик переезжает в облако при входе.
    const projectStore = useProjectStore()
    if (projectStore.migrateGuestDraft())
      scheduleAutosave()
  }

  function logout() {
    token.value = null
    user.value = null
    projects.value = []
    pendingEmail.value = null
    resetEmail.value = null
    devCode.value = null
    if (autosaveTimer) {
      clearTimeout(autosaveTimer)
      autosaveTimer = null
    }
    autosavePending.value = false
    autosaveSaving.value = false
    autosaveError.value = null
    lastSavedAt.value = null
    persist()
  }

  function cancelVerification() {
    pendingEmail.value = null
    devCode.value = null
    clearMessages()
  }

  function cancelReset() {
    resetEmail.value = null
    devCode.value = null
    clearMessages()
  }

  /**
   * Starts registration: the backend creates an unverified account and emails
   * a code, so the session begins only after `verifyEmail`.
   */
  async function register(email: string, password: string): Promise<boolean> {
    const ok = await run(async () => {
      const res = await cloudApi.register(apiBase.value, email, password)
      pendingEmail.value = res.email
      devCode.value = res.dev_code ?? null
      status.value = res.email_sent
        ? t('stores.cloud.codeSent', { email: res.email })
        : t('stores.cloud.accountCreatedNoEmail')
      return true
    })
    return ok ?? false
  }

  async function verifyEmail(code: string): Promise<boolean> {
    const email = pendingEmail.value
    if (!email) {
      error.value = t('stores.cloud.noEmailToVerify')
      return false
    }
    const ok = await run(async () => {
      const res = await cloudApi.verifyEmail(apiBase.value, email, code)
      await loadSession(res)
      pendingEmail.value = null
      devCode.value = null
      status.value = t('stores.cloud.emailVerified')
      return true
    })
    return ok ?? false
  }

  async function resendCode(): Promise<boolean> {
    const email = pendingEmail.value
    if (!email) {
      error.value = t('stores.cloud.noEmailToVerify')
      return false
    }
    const ok = await run(async () => {
      const res = await cloudApi.resendCode(apiBase.value, email)
      devCode.value = res.dev_code ?? null
      status.value = t('stores.cloud.codeResent', { email })
      return true
    })
    return ok ?? false
  }

  async function login(email: string, password: string): Promise<boolean> {
    const ok = await run(async () => {
      try {
        const res = await cloudApi.login(apiBase.value, email, password)
        await loadSession(res)
        pendingEmail.value = null
        resetEmail.value = null
        devCode.value = null
        status.value = t('stores.cloud.loggedIn')
        return true
      } catch (e) {
        if (e instanceof CloudApiError && e.status === 403) {
          // Unverified account: resend the code and switch to the verification form.
          pendingEmail.value = email
          try {
            const sent = await cloudApi.resendCode(apiBase.value, email)
            devCode.value = sent.dev_code ?? null
            error.value = t('stores.cloud.emailNotVerifiedResent')
          } catch {
            error.value = t('stores.cloud.emailNotVerifiedRequest')
          }
          return false
        }
        throw e
      }
    })
    return ok ?? false
  }

  /** Requests a password reset code. Always succeeds (unknown emails are hidden). */
  async function forgotPassword(email: string): Promise<boolean> {
    const ok = await run(async () => {
      const res = await cloudApi.forgotPassword(apiBase.value, email)
      resetEmail.value = email
      devCode.value = res.dev_code ?? null
      status.value = t('stores.cloud.resetSent')
      return true
    })
    return ok ?? false
  }

  async function resetPassword(code: string, password: string): Promise<boolean> {
    const email = resetEmail.value
    if (!email) {
      error.value = t('stores.cloud.requestResetFirst')
      return false
    }
    const ok = await run(async () => {
      const res = await cloudApi.resetPassword(apiBase.value, email, code, password)
      await loadSession(res)
      resetEmail.value = null
      pendingEmail.value = null
      devCode.value = null
      status.value = t('stores.cloud.passwordChanged')
      return true
    })
    return ok ?? false
  }

  /** Loads which OAuth providers are configured on the backend. */
  async function loadProviders(): Promise<void> {
    try {
      providers.value = await cloudApi.providers(apiBase.value)
    } catch {
      providers.value = { google: false }
    }
  }

  function googleAuthUrl(): string {
    return oauthStartUrl(apiBase.value, 'google')
  }

  /** Finishes the OAuth flow with the token handed over in the URL fragment. */
  async function completeOAuth(accessToken: string): Promise<boolean> {
    const ok = await run(async () => {
      token.value = accessToken
      try {
        user.value = await cloudApi.me(apiBase.value, accessToken)
        persist()
        projects.value = await cloudApi.listProjects(apiBase.value, accessToken)
      } catch (e) {
        logout()
        throw e
      }
      pendingEmail.value = null
      resetEmail.value = null
      devCode.value = null
      status.value = t('stores.cloud.googleSignedIn')
      return true
    })
    return ok ?? false
  }

  function failOAuth(code: string) {
    error.value = oauthErrorMessage(code)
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
          error.value = t('stores.cloud.sessionExpired')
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

  /** Create or update the current local project in the cloud. */
  async function saveCurrentProject(opts: { silent?: boolean, keepalive?: boolean } = {}): Promise<boolean> {
    const projectStore = useProjectStore()
    if (autosaveTimer) {
      clearTimeout(autosaveTimer)
      autosaveTimer = null
    }
    if (!opts.silent)
      autosavePending.value = false
    if (!token.value) {
      error.value = t('stores.cloud.loginToSave')
      return false
    }
    if (opts.silent) {
      autosavePending.value = false
      autosaveSaving.value = true
      autosaveError.value = null
    } else {
      autosaveSaving.value = true
    }
    try {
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
              { keepalive: opts.keepalive },
            )
          } catch (e) {
            if (e instanceof CloudApiError && e.status === 404)
              projectStore.setCloudId(undefined) // cloud copy was deleted — create a new one
            else
              throw e
          }
        }
        if (!saved) {
          saved = await cloudApi.createProject(
            apiBase.value,
            token.value!,
            name,
            data,
            { keepalive: opts.keepalive },
          )
        }

        autosaveError.value = null
        lastSavedAt.value = Date.now()
        projectStore.setCloudId(saved.id)
        projects.value = await cloudApi.listProjects(apiBase.value, token.value!)
        if (!opts.silent)
          status.value = t('stores.cloud.savedToCloud', { name: saved.name })
        return true
      }, opts.silent)
      return ok ?? false
    } finally {
      autosaveSaving.value = false
    }
  }

  /**
   * Debounced autosave after project edits. No-op without a session — the
   * editor works in-memory until the user logs in (see SPEC, backend-first).
   */
  function scheduleAutosave(): void {
    if (!isAuthenticated.value)
      return
    autosavePending.value = true
    autosaveError.value = null
    if (autosaveTimer)
      clearTimeout(autosaveTimer)
    autosaveTimer = setTimeout(() => {
      autosaveTimer = null
      void flushAutosave()
    }, AUTOSAVE_DEBOUNCE_MS)
  }

  /**
   * Немедленно выполнить отложенное автосохранение (например, при уходе
   * со страницы/сворачивании вкладки). `keepalive` позволяет запросу
   * завершиться после выгрузки документа.
   */
  async function flushAutosave(opts: { keepalive?: boolean } = {}): Promise<boolean> {
    if (!isAuthenticated.value)
      return false
    if (autosaveTimer) {
      clearTimeout(autosaveTimer)
      autosaveTimer = null
    }
    if (!autosavePending.value)
      return false
    return saveCurrentProject({ silent: true, keepalive: opts.keepalive })
  }

  /** Replace the local project with a cloud copy (manual load). */
  async function loadCloudProject(id: string): Promise<boolean> {
    const projectStore = useProjectStore()
    if (!token.value) {
      error.value = t('stores.cloud.loginToLoad')
      return false
    }
    const ok = await run(async () => {
      const cloud = await cloudApi.getProject(apiBase.value, token.value!, id)
      if (!projectStore.loadCloudProject(cloud.data, cloud.id))
        throw new Error(t('stores.cloud.cloudProjectCorrupted'))
      status.value = t('stores.cloud.loadedFromCloud', { name: cloud.name })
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
      status.value = t('stores.cloud.projectDeleted')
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
    autosaveError,
    autosavePending,
    autosaveSaving,
    autosaveStatus,
    lastSavedAt,
    pendingEmail,
    resetEmail,
    devCode,
    providers,
    isAuthenticated,
    isAdmin,
    setApiBase,
    clearMessages,
    cancelVerification,
    cancelReset,
    register,
    verifyEmail,
    resendCode,
    login,
    forgotPassword,
    resetPassword,
    loadProviders,
    googleAuthUrl,
    completeOAuth,
    failOAuth,
    logout,
    refreshSession,
    fetchProjects,
    saveCurrentProject,
    scheduleAutosave,
    flushAutosave,
    loadCloudProject,
    deleteCloudProject,
  }
})
