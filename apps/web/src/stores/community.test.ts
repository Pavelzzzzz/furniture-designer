import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useCloudStore } from './cloud'
import { useCommunityStore } from './community'
import { useProjectStore } from './project'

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

interface RouteResult {
  status?: number
  body?: unknown
}

function mockFetch(routes: Record<string, (body?: any) => RouteResult>) {
  const fn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    const method = (init?.method ?? 'GET').toUpperCase()
    const body = init?.body ? JSON.parse(String(init.body)) : undefined
    const handler = routes[`${method} ${url}`]
    if (!handler) {
      return new Response(JSON.stringify({ error: `unhandled ${method} ${url}` }), {
        status: 404,
      })
    }
    const result = handler(body)
    const status = result.status ?? 200
    return new Response(
      status === 204 || result.body === undefined
        ? null
        : JSON.stringify(result.body),
      { status },
    )
  })
  vi.stubGlobal('fetch', fn)
  return fn
}

const USER = { id: 'u1', email: 'alice@example.com', created_at: '2026-01-01' }

const COMMUNITY_ITEM = {
  id: 'p1',
  name: 'Кухня в скандинавском стиле',
  description: 'Светлый гарнитур',
  data: { modules: [{ id: 'm1' }] },
  created_at: '2026-01-01',
  updated_at: '2026-01-02',
  like_count: 3,
  liked_by_me: false,
}

beforeEach(() => {
  setActivePinia(createPinia())
  globalThis.localStorage = createStorageMock()
})

afterEach(() => {
  vi.unstubAllGlobals()
})

async function loginCloud() {
  mockFetch({
    'POST /api/auth/login': () => ({ body: { token: 'tok', user: USER } }),
    'GET /api/projects': () => ({ body: [] }),
  })
  const cloud = useCloudStore()
  await cloud.login('alice@example.com', 'password123')
  return cloud
}

describe('community store', () => {
  it('loads the gallery with sort/query and passes the auth token', async () => {
    localStorage.setItem(
      'furniture-cloud',
      JSON.stringify({ apiBase: '/api', token: 'tok', user: USER }),
    )
    setActivePinia(createPinia())
    const fetchMock = mockFetch({
      'GET /api/community?sort=recent&q=%D0%BA%D1%83%D1%85': () => ({
        body: [COMMUNITY_ITEM],
      }),
    })
    const store = useCommunityStore()
    store.sort = 'recent'
    store.query = ' кух '
    expect(await store.loadList()).toBe(true)
    expect(store.items).toHaveLength(1)
    expect(store.items[0]!.name).toContain('Кухня')
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/community?sort=recent&q=%D0%BA%D1%83%D1%85',
      expect.objectContaining({
        headers: expect.objectContaining({ Authorization: 'Bearer tok' }),
      }),
    )
  })

  it('reports a readable error when the gallery request fails', async () => {
    mockFetch({
      'GET /api/community?sort=popular': () => ({
        status: 500,
        body: { error: 'Database is down' },
      }),
    })
    const store = useCommunityStore()
    expect(await store.loadList()).toBe(false)
    expect(store.error).toBe('Database is down')
    expect(store.items).toEqual([])
  })

  it('creates and revokes a share link for the current project', async () => {
    await loginCloud()
    const store = useCommunityStore()
    const fetchMock = mockFetch({
      'POST /api/projects/p1/share': () => ({ body: { share_token: 'abc123' } }),
      'DELETE /api/projects/p1/share': () => ({ status: 204 }),
    })

    expect(await store.createShareLink('p1')).toBe('abc123')
    expect(store.visibility?.share_token).toBe('abc123')
    expect(store.shareUrl('abc123')).toContain('/?share=abc123')

    expect(await store.revokeShareLink('p1')).toBe(true)
    expect(store.visibility?.share_token).toBeNull()
    const calls = fetchMock.mock.calls.map(c => `${c[1]?.method} ${c[0]}`)
    expect(calls).toEqual(['POST /api/projects/p1/share', 'DELETE /api/projects/p1/share'])
  })

  it('publishes and unpublishes a project, validating auth', async () => {
    const store = useCommunityStore()
    // Без входа сетевой запрос не уходит.
    expect(await store.setPublished('p1', true, 'Описание')).toBe(false)
    expect(store.error).toContain('Войдите')

    await loginCloud()
    const fetchMock = mockFetch({
      'POST /api/projects/p1/publish': body => ({
        body: {
          share_token: null,
          is_public: body.published,
          description: body.description ?? '',
        },
      }),
    })
    expect(await store.setPublished('p1', true, 'Описание')).toBe(true)
    expect(store.visibility?.is_public).toBe(true)
    expect(store.visibility?.description).toBe('Описание')
    expect(await store.setPublished('p1', false)).toBe(true)
    expect(store.visibility?.is_public).toBe(false)
    const call = fetchMock.mock.calls[0]!
    expect(JSON.parse(String(call[1]!.body))).toEqual({
      published: true,
      description: 'Описание',
    })
  })

  it('toggles likes and updates the matching gallery card', async () => {
    localStorage.setItem(
      'furniture-cloud',
      JSON.stringify({ apiBase: '/api', token: 'tok', user: USER }),
    )
    setActivePinia(createPinia())
    const store = useCommunityStore()
    store.items = [{ ...COMMUNITY_ITEM }]
    mockFetch({
      'POST /api/community/p1/like': () => ({
        body: { liked: true, like_count: 4 },
      }),
    })
    expect(await store.toggleLike('p1')).toBe(true)
    expect(store.items[0]!.liked_by_me).toBe(true)
    expect(store.items[0]!.like_count).toBe(4)
  })

  it('opens a shared project as a local copy without cloudId', async () => {
    const project = useProjectStore()
    const sharedData = {
      id: 'local-1',
      name: 'Шкаф по ссылке',
      createdAt: 1,
      updatedAt: 2,
      currency: 'BYN',
      exchangeRates: { BYN: 1, RUB: 90, USD: 30, EUR: 28 },
      modules: [],
      materials: [],
      hardware: [],
      parts: [],
      settings: {
        defaultMaterialId: '',
        edgeBandingThickness: 0.8,
        sawKerf: 3,
        grainDirection: 'vertical',
      },
    }
    mockFetch({
      'GET /api/share/token-1': () => ({
        body: {
          id: 'p1',
          name: 'Шкаф по ссылке',
          description: '',
          data: sharedData,
          created_at: 'c',
          updated_at: 'u',
        },
      }),
    })
    const store = useCommunityStore()
    expect(await store.openSharedInEditor('token-1')).toBe(true)
    expect(project.project.name).toBe('Шкаф по ссылке')
    expect(project.project.cloudId).toBeUndefined()
  })

  it('shows an error for an invalid share token', async () => {
    mockFetch({
      'GET /api/share/missing': () => ({
        status: 404,
        body: { error: 'Not found' },
      }),
    })
    const store = useCommunityStore()
    expect(await store.openSharedInEditor('missing')).toBe(false)
    expect(store.shared).toBeNull()
    expect(store.error).toBe('Not found')
  })
})
