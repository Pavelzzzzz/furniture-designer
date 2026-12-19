// @vitest-environment happy-dom
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import SettingsView from './SettingsView.vue'

function createStorageMock(): Storage {
  const map = new Map<string, string>()
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, String(value))
    },
    removeItem: (key: string) => {
      map.delete(key)
    },
    clear: () => map.clear(),
    key: (index: number) => [...map.keys()][index] ?? null,
    get length() {
      return map.size
    },
  }
}

const USER = { id: 'u1', email: 'alice@example.com', created_at: '2026-01-01' }

interface RouteResult {
  status?: number
  body?: unknown
}

function stubFetch(routes: Record<string, () => RouteResult>) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const method = (init?.method ?? 'GET').toUpperCase()
      const url = String(input)
      const handler = routes[`${method} ${url}`]
      if (!handler) {
        return new Response(JSON.stringify({ error: `unhandled ${method} ${url}` }), {
          status: 404,
        })
      }
      const result = handler()
      return new Response(
        result.body === undefined ? null : JSON.stringify(result.body),
        { status: result.status ?? 200 },
      )
    }),
  )
}

function mountSettings() {
  const pinia = createPinia()
  setActivePinia(pinia)
  return mount(SettingsView, { global: { plugins: [pinia] } })
}

beforeEach(() => {
  globalThis.localStorage = createStorageMock()
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('настройки: авторизация', () => {
  it('регистрация переводит на форму кода и завершает вход после подтверждения', async () => {
    stubFetch({
      'GET /api/auth/providers': () => ({ body: { google: false } }),
      'POST /api/auth/register': () => ({
        status: 201,
        body: {
          email: 'alice@example.com',
          verification_required: true,
          email_sent: true,
          dev_code: '123456',
        },
      }),
      'POST /api/auth/verify-email': () => ({
        body: { token: 'tok', user: USER },
      }),
      'GET /api/projects': () => ({ body: [] }),
    })
    const wrapper = mountSettings()
    await flushPromises()

    await wrapper.get('[data-testid="cloud-email"]').setValue('alice@example.com')
    await wrapper.get('[data-testid="cloud-password"]').setValue('password123')
    await wrapper.get('[data-testid="cloud-register"]').trigger('click')
    await flushPromises()

    expect(wrapper.find('[data-testid="verify-code-input"]').exists()).toBe(true)
    expect(wrapper.get('[data-testid="dev-code"]').text()).toContain('123456')

    await wrapper.get('[data-testid="verify-code-input"]').setValue('123456')
    await wrapper.get('[data-testid="verify-submit"]').trigger('click')
    await flushPromises()

    expect(wrapper.text()).toContain('Вы вошли как')
    expect(wrapper.text()).toContain('alice@example.com')
  })

  it('показывает ошибку при неверном коде и остаётся на форме подтверждения', async () => {
    stubFetch({
      'GET /api/auth/providers': () => ({ body: { google: false } }),
      'POST /api/auth/register': () => ({
        status: 201,
        body: {
          email: 'alice@example.com',
          verification_required: true,
          email_sent: true,
          dev_code: '123456',
        },
      }),
      'POST /api/auth/verify-email': () => ({
        status: 400,
        body: { error: 'Invalid or expired code' },
      }),
    })
    const wrapper = mountSettings()
    await flushPromises()
    await wrapper.get('[data-testid="cloud-email"]').setValue('alice@example.com')
    await wrapper.get('[data-testid="cloud-password"]').setValue('password123')
    await wrapper.get('[data-testid="cloud-register"]').trigger('click')
    await flushPromises()
    await wrapper.get('[data-testid="verify-code-input"]').setValue('000000')
    await wrapper.get('[data-testid="verify-submit"]').trigger('click')
    await flushPromises()

    expect(wrapper.text()).toContain('Неверный или просроченный код')
    expect(wrapper.find('[data-testid="verify-code-input"]').exists()).toBe(true)
  })

  it('восстановление пароля: код из письма и новый пароль', async () => {
    stubFetch({
      'GET /api/auth/providers': () => ({ body: { google: false } }),
      'POST /api/auth/forgot-password': () => ({
        body: { sent: true, dev_code: '111222' },
      }),
      'POST /api/auth/reset-password': () => ({
        body: { token: 'tok2', user: USER },
      }),
      'GET /api/projects': () => ({ body: [] }),
    })
    const wrapper = mountSettings()
    await flushPromises()

    await wrapper.get('[data-testid="forgot-link"]').trigger('click')
    await wrapper.get('[data-testid="cloud-email"]').setValue('alice@example.com')
    await wrapper.get('[data-testid="forgot-submit"]').trigger('click')
    await flushPromises()

    expect(wrapper.find('[data-testid="reset-code-input"]').exists()).toBe(true)
    expect(wrapper.get('[data-testid="dev-code"]').text()).toContain('111222')

    await wrapper.get('[data-testid="reset-code-input"]').setValue('111222')
    await wrapper.get('[data-testid="reset-password-input"]').setValue('newpassword')
    await wrapper.get('[data-testid="reset-submit"]').trigger('click')
    await flushPromises()

    expect(wrapper.text()).toContain('Вы вошли как')
  })

  it('показывает кнопку Google только когда провайдер настроен на бэкенде', async () => {
    stubFetch({
      'GET /api/auth/providers': () => ({ body: { google: true } }),
    })
    const enabled = mountSettings()
    await flushPromises()
    expect(enabled.find('[data-testid="oauth-google"]').exists()).toBe(true)
    enabled.unmount()

    stubFetch({
      'GET /api/auth/providers': () => ({ body: { google: false } }),
    })
    const disabled = mountSettings()
    await flushPromises()
    expect(disabled.find('[data-testid="oauth-google"]').exists()).toBe(false)
  })
})
