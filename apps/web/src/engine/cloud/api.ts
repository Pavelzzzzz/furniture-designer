export interface CloudUser {
  id: string
  email: string
  created_at: string
  /** Права администратора базы знаний (backend /api/kb/* запись). */
  is_admin?: boolean
}

export interface CloudProject {
  id: string
  name: string
  data: unknown
  created_at: string
  updated_at: string
}

export interface CloudAuthResponse {
  token: string
  user: CloudUser
}

export interface CloudRegisterResponse {
  email: string
  verification_required: boolean
  email_sent: boolean
  /** Present only on dev/e2e backends (AUTH_DEV_EXPOSE_CODES). */
  dev_code?: string
}

export interface CloudCodeSentResponse {
  sent: boolean
  /** Present only on dev/e2e backends (AUTH_DEV_EXPOSE_CODES). */
  dev_code?: string
}

export interface CloudProviders {
  google: boolean
}

export interface ProjectVisibilityDto {
  share_token: string | null
  is_public: boolean
  description: string
}

export interface SharedProjectDto {
  id: string
  name: string
  description: string
  data: unknown
  created_at: string
  updated_at: string
}

export interface CommunityProjectDto extends SharedProjectDto {
  like_count: number
  liked_by_me: boolean
}

export interface ShareResponseDto {
  share_token: string
}

export interface LikeResponseDto {
  liked: boolean
  like_count: number
}

export class CloudApiError extends Error {
  status: number

  constructor(status: number, message: string) {
    super(message)
    this.name = 'CloudApiError'
    this.status = status
  }
}

/** Normalize a user-entered API base: trim, drop trailing slashes, default to /api. */
export function normalizeApiBase(input: string): string {
  const trimmed = input.trim().replace(/\/+$/, '')
  return trimmed || '/api'
}

export async function request<T>(
  base: string,
  path: string,
  opts: { method?: string, token?: string, body?: unknown, keepalive?: boolean } = {},
): Promise<T> {
  const headers: Record<string, string> = {}
  if (opts.body !== undefined)
    headers['Content-Type'] = 'application/json'
  if (opts.token)
    headers.Authorization = `Bearer ${opts.token}`

  let res: Response
  try {
    res = await fetch(`${normalizeApiBase(base)}${path}`, {
      method: opts.method ?? 'GET',
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      ...(opts.keepalive ? { keepalive: true } : {}),
    })
  } catch {
    throw new CloudApiError(0, 'Сервер недоступен')
  }

  if (!res.ok) {
    let message = `Ошибка сервера (${res.status})`
    try {
      const data = (await res.json()) as { error?: unknown }
      if (typeof data?.error === 'string' && data.error)
        message = data.error
    } catch {
      // non-JSON error body — keep the generic message
    }
    throw new CloudApiError(res.status, message)
  }

  if (res.status === 204)
    return undefined as T
  return (await res.json()) as T
}

/** URL that starts the OAuth2 redirect flow on the backend. */
export function oauthStartUrl(base: string, provider: 'google'): string {
  return `${normalizeApiBase(base)}/auth/oauth/${provider}/start`
}

export const cloudApi = {
  register: (base: string, email: string, password: string) =>
    request<CloudRegisterResponse>(base, '/auth/register', {
      method: 'POST',
      body: { email, password },
    }),
  verifyEmail: (base: string, email: string, code: string) =>
    request<CloudAuthResponse>(base, '/auth/verify-email', {
      method: 'POST',
      body: { email, code },
    }),
  resendCode: (base: string, email: string) =>
    request<CloudCodeSentResponse>(base, '/auth/resend-code', {
      method: 'POST',
      body: { email },
    }),
  forgotPassword: (base: string, email: string) =>
    request<CloudCodeSentResponse>(base, '/auth/forgot-password', {
      method: 'POST',
      body: { email },
    }),
  resetPassword: (base: string, email: string, code: string, password: string) =>
    request<CloudAuthResponse>(base, '/auth/reset-password', {
      method: 'POST',
      body: { email, code, password },
    }),
  providers: (base: string) =>
    request<CloudProviders>(base, '/auth/providers'),
  login: (base: string, email: string, password: string) =>
    request<CloudAuthResponse>(base, '/auth/login', {
      method: 'POST',
      body: { email, password },
    }),
  me: (base: string, token: string) =>
    request<CloudUser>(base, '/auth/me', { token }),
  listProjects: (base: string, token: string) =>
    request<CloudProject[]>(base, '/projects', { token }),
  getProject: (base: string, token: string, id: string) =>
    request<CloudProject>(base, `/projects/${id}`, { token }),
  createProject: (
    base: string,
    token: string,
    name: string,
    data: unknown,
    opts: { keepalive?: boolean } = {},
  ) =>
    request<CloudProject>(base, '/projects', {
      method: 'POST',
      token,
      body: { name, data },
      keepalive: opts.keepalive,
    }),
  updateProject: (
    base: string,
    token: string,
    id: string,
    patch: { name?: string, data?: unknown },
    opts: { keepalive?: boolean } = {},
  ) =>
    request<CloudProject>(base, `/projects/${id}`, {
      method: 'PUT',
      token,
      body: patch,
      keepalive: opts.keepalive,
    }),
  deleteProject: (base: string, token: string, id: string) =>
    request<void>(base, `/projects/${id}`, { method: 'DELETE', token }),

  // === Сообщество: ссылки, публикация, галерея, лайки ===

  visibility: (base: string, token: string, id: string) =>
    request<ProjectVisibilityDto>(base, `/projects/${id}/visibility`, { token }),
  share: (base: string, token: string, id: string) =>
    request<ShareResponseDto>(base, `/projects/${id}/share`, {
      method: 'POST',
      token,
    }),
  unshare: (base: string, token: string, id: string) =>
    request<void>(base, `/projects/${id}/share`, {
      method: 'DELETE',
      token,
    }),
  publish: (
    base: string,
    token: string,
    id: string,
    published: boolean,
    description?: string,
  ) =>
    request<ProjectVisibilityDto>(base, `/projects/${id}/publish`, {
      method: 'POST',
      token,
      body: { published, description },
    }),
  getShared: (base: string, shareToken: string) =>
    request<SharedProjectDto>(base, `/share/${encodeURIComponent(shareToken)}`),
  listCommunity: (base: string, opts: { token?: string, sort?: 'popular' | 'recent', q?: string } = {}) => {
    const params = new URLSearchParams()
    if (opts.sort)
      params.set('sort', opts.sort)
    if (opts.q)
      params.set('q', opts.q)
    const qs = params.toString()
    return request<CommunityProjectDto[]>(
      base,
      `/community${qs ? `?${qs}` : ''}`,
      { token: opts.token },
    )
  },
  getCommunityProject: (base: string, id: string, token?: string) =>
    request<CommunityProjectDto>(base, `/community/${id}`, { token }),
  likeCommunityProject: (base: string, token: string, id: string) =>
    request<LikeResponseDto>(base, `/community/${id}/like`, {
      method: 'POST',
      token,
    }),
}
