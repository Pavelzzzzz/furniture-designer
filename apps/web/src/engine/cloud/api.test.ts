import { afterEach, describe, expect, it, vi } from 'vitest'
import { cloudApi, CloudApiError, normalizeApiBase, oauthStartUrl } from './api'

describe('normalizeApiBase', () => {
  it('defaults to /api and trims trailing slashes', () => {
    expect(normalizeApiBase('')).toBe('/api')
    expect(normalizeApiBase('   ')).toBe('/api')
    expect(normalizeApiBase('/')).toBe('/api')
    expect(normalizeApiBase('https://host/')).toBe('https://host')
    expect(normalizeApiBase(' /api/// ')).toBe('/api')
  })
})

describe('cloudApi', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('posts JSON credentials on login and returns the parsed response', async () => {
    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify({
          token: 'tok',
          user: { id: 'u1', email: 'a@b.c', created_at: '2026-01-01' },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    )
    vi.stubGlobal('fetch', fetchMock)

    const res = await cloudApi.login('/api/', 'a@b.c', 'secret123')
    expect(res.token).toBe('tok')
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/auth/login',
      expect.objectContaining({
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'a@b.c', password: 'secret123' }),
      }),
    )
  })

  it('sends the Bearer token and serializes project data', async () => {
    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify({
          id: 'p1',
          name: 'Шкаф',
          data: { modules: [] },
          created_at: 'c',
          updated_at: 'u',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    )
    vi.stubGlobal('fetch', fetchMock)

    const created = await cloudApi.createProject('/api', 'tok', 'Шкаф', {
      modules: [],
    })
    expect(created.id).toBe('p1')
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/projects',
      expect.objectContaining({
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': 'Bearer tok',
        },
        body: JSON.stringify({ name: 'Шкаф', data: { modules: [] } }),
      }),
    )
  })

  it('surfaces the server error message and HTTP status', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(JSON.stringify({ error: 'Email already registered' }), {
          status: 409,
        }),
      ),
    )

    await expect(
      cloudApi.register('/api', 'a@b.c', 'secret123'),
    ).rejects.toMatchObject({
      name: 'CloudApiError',
      status: 409,
      message: 'Email already registered',
    })
  })

  it('returns undefined for 204 No Content', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(null, { status: 204 })),
    )
    await expect(
      cloudApi.deleteProject('/api', 'tok', 'p1'),
    ).resolves.toBeUndefined()
  })

  it('posts the email verification code and returns a session', async () => {
    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify({
          token: 'tok',
          user: { id: 'u1', email: 'a@b.c', created_at: '2026-01-01' },
        }),
        { status: 200 },
      ),
    )
    vi.stubGlobal('fetch', fetchMock)

    const res = await cloudApi.verifyEmail('/api', 'a@b.c', '123456')
    expect(res.token).toBe('tok')
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/auth/verify-email',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ email: 'a@b.c', code: '123456' }),
      }),
    )
  })

  it('sends password reset requests', async () => {
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ sent: true, dev_code: '654321' }), {
        status: 200,
      }),
    )
    vi.stubGlobal('fetch', fetchMock)

    const forgot = await cloudApi.forgotPassword('/api/', 'a@b.c')
    expect(forgot.dev_code).toBe('654321')
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/auth/forgot-password',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ email: 'a@b.c' }),
      }),
    )

    await cloudApi.resetPassword('/api', 'a@b.c', '654321', 'newpassword')
    expect(fetchMock).toHaveBeenLastCalledWith(
      '/api/auth/reset-password',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({
          email: 'a@b.c',
          code: '654321',
          password: 'newpassword',
        }),
      }),
    )
  })

  it('builds the OAuth start URL next to the API base', () => {
    expect(oauthStartUrl('/api', 'google')).toBe(
      '/api/auth/oauth/google/start',
    )
    expect(oauthStartUrl('https://host/api/', 'google')).toBe(
      'https://host/api/auth/oauth/google/start',
    )
  })

  it('maps network failures to a friendly CloudApiError', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('fetch failed')
      }),
    )
    const err = await cloudApi.me('/api', 'tok').catch(e => e)
    expect(err).toBeInstanceOf(CloudApiError)
    expect(err.status).toBe(0)
    expect(err.message).toBe('Сервер недоступен')
  })
})
