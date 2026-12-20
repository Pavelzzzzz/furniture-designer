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
  opts: { method?: string, token?: string, body?: unknown } = {},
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
  createProject: (base: string, token: string, name: string, data: unknown) =>
    request<CloudProject>(base, '/projects', {
      method: 'POST',
      token,
      body: { name, data },
    }),
  updateProject: (
    base: string,
    token: string,
    id: string,
    patch: { name?: string, data?: unknown },
  ) =>
    request<CloudProject>(base, `/projects/${id}`, {
      method: 'PUT',
      token,
      body: patch,
    }),
  deleteProject: (base: string, token: string, id: string) =>
    request<void>(base, `/projects/${id}`, { method: 'DELETE', token }),
}
