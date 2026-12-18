import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useCloudStore } from './cloud'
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

function mockFetch(routes: Record<string, (body?: any, init?: RequestInit) => RouteResult>) {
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
    const result = handler(body, init)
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

beforeEach(() => {
  setActivePinia(createPinia())
  globalThis.localStorage = createStorageMock()
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('cloud store auth', () => {
  it('registers, stores the session and loads projects', async () => {
    mockFetch({
      'POST /api/auth/register': () => ({
        status: 201,
        body: { token: 'tok', user: USER },
      }),
      'GET /api/projects': () => ({ body: [] }),
    })
    const cloud = useCloudStore()
    expect(await cloud.register('alice@example.com', 'password123')).toBe(true)
    expect(cloud.isAuthenticated).toBe(true)
    expect(cloud.token).toBe('tok')
    expect(cloud.user?.email).toBe('alice@example.com')

    const persisted = JSON.parse(
      globalThis.localStorage.getItem('furniture-cloud')!,
    )
    expect(persisted.token).toBe('tok')
  })

  it('sets an error on failed login and stays logged out', async () => {
    mockFetch({
      'POST /api/auth/login': () => ({
        status: 401,
        body: { error: 'Unauthorized' },
      }),
    })
    const cloud = useCloudStore()
    expect(await cloud.login('alice@example.com', 'wrongpass')).toBe(false)
    expect(cloud.isAuthenticated).toBe(false)
    expect(cloud.error).toBe('Unauthorized')
  })

  it('logout clears session and persisted token', async () => {
    mockFetch({
      'POST /api/auth/login': () => ({ body: { token: 'tok', user: USER } }),
      'GET /api/projects': () => ({
        body: [
          {
            id: 'p1',
            name: 'Шкаф',
            data: {},
            created_at: 'c',
            updated_at: 'u',
          },
        ],
      }),
    })
    const cloud = useCloudStore()
    await cloud.login('alice@example.com', 'password123')
    expect(cloud.projects).toHaveLength(1)

    cloud.logout()
    expect(cloud.isAuthenticated).toBe(false)
    expect(cloud.projects).toHaveLength(0)
    const persisted = JSON.parse(
      globalThis.localStorage.getItem('furniture-cloud')!,
    )
    expect(persisted.token).toBeNull()
  })

  it('expires the session when /auth/me returns 401', async () => {
    mockFetch({
      'POST /api/auth/login': () => ({ body: { token: 'old', user: USER } }),
      'GET /api/projects': () => ({ body: [] }),
      'GET /api/auth/me': () => ({ status: 401, body: { error: 'Unauthorized' } }),
    })
    const cloud = useCloudStore()
    await cloud.login('alice@example.com', 'password123')
    await cloud.refreshSession()
    expect(cloud.isAuthenticated).toBe(false)
    expect(cloud.error).toContain('Сессия истекла')
  })
})

describe('cloud store project sync', () => {
  async function loginCloud() {
    mockFetch({
      'POST /api/auth/login': () => ({ body: { token: 'tok', user: USER } }),
      'GET /api/projects': () => ({ body: [] }),
    })
    const cloud = useCloudStore()
    await cloud.login('alice@example.com', 'password123')
    return cloud
  }

  it('saveCurrentProject creates a cloud copy on first save and links cloudId', async () => {
    const cloud = await loginCloud()
    const project = useProjectStore()
    project.project.name = 'Шкаф'

    const fetchMock = mockFetch({
      'POST /api/projects': body => ({
        body: {
          id: 'cloud-1',
          name: body.name,
          data: body.data,
          created_at: 'c',
          updated_at: 'u',
        },
      }),
      'GET /api/projects': () => ({
        body: [
          {
            id: 'cloud-1',
            name: 'Шкаф',
            data: {},
            created_at: 'c',
            updated_at: 'u',
          },
        ],
      }),
    })

    expect(await cloud.saveCurrentProject()).toBe(true)
    expect(project.project.cloudId).toBe('cloud-1')
    expect(cloud.projects).toHaveLength(1)
    expect(typeof cloud.status).toBe('string')
    const saved = JSON.parse(
      globalThis.localStorage.getItem('furniture-project')!,
    )
    expect(saved.cloudId).toBe('cloud-1')
    expect(fetchMock).toHaveBeenCalled()
  })

  it('saveCurrentProject updates the existing cloud copy when linked', async () => {
    const cloud = await loginCloud()
    const project = useProjectStore()
    project.setCloudId('cloud-1')
    project.project.name = 'Шкаф v2'

    const fetchMock = mockFetch({
      'PUT /api/projects/cloud-1': body => ({
        body: {
          id: 'cloud-1',
          name: body.name,
          data: body.data,
          created_at: 'c',
          updated_at: 'u2',
        },
      }),
      'GET /api/projects': () => ({ body: [] }),
    })

    expect(await cloud.saveCurrentProject()).toBe(true)
    const calls = fetchMock.mock.calls.map(c => `${c[1]?.method} ${c[0]}`)
    expect(calls).toContain('PUT /api/projects/cloud-1')
    expect(calls).not.toContain('POST /api/projects')
  })

  it('saveCurrentProject recreates a cloud copy when the linked one was deleted', async () => {
    const cloud = await loginCloud()
    const project = useProjectStore()
    project.setCloudId('gone')

    mockFetch({
      'PUT /api/projects/gone': () => ({
        status: 404,
        body: { error: 'Not found' },
      }),
      'POST /api/projects': body => ({
        body: {
          id: 'cloud-2',
          name: body.name,
          data: body.data,
          created_at: 'c',
          updated_at: 'u',
        },
      }),
      'GET /api/projects': () => ({ body: [] }),
    })

    expect(await cloud.saveCurrentProject()).toBe(true)
    expect(project.project.cloudId).toBe('cloud-2')
  })

  it('loadCloudProject replaces the local project and links cloudId', async () => {
    const cloud = await loginCloud()
    const project = useProjectStore()
    project.addModule({
      type: 'cabinet',
      name: 'Местный',
      position: { x: 0, y: 0, z: 0 },
      rotation: { x: 0, y: 0, z: 0 },
      dimensions: { width: 800, height: 720, depth: 400 },
      parameters: {},
      children: [],
    })

    mockFetch({
      'GET /api/projects/cloud-9': () => ({
        body: {
          id: 'cloud-9',
          name: 'Облачный шкаф',
          data: {
            id: 'local-1',
            name: 'Облачный шкаф',
            createdAt: 1,
            updatedAt: 2,
            currency: 'BYN',
            exchangeRates: { BYN: 1, RUB: 90, USD: 30, EUR: 28 },
            modules: [
              {
                id: 'm1',
                type: 'cabinet',
                name: 'Из облака',
                position: { x: 1, y: 2, z: 3 },
                rotation: { x: 0, y: 0, z: 0 },
                dimensions: { width: 600, height: 700, depth: 350 },
                parameters: {},
                children: [],
              },
            ],
            materials: [],
            hardware: [],
            parts: [],
            settings: {
              defaultMaterialId: '',
              edgeBandingThickness: 0.8,
              sawKerf: 3,
              grainDirection: 'vertical',
            },
          },
          created_at: 'c',
          updated_at: 'u',
        },
      }),
    })

    expect(await cloud.loadCloudProject('cloud-9')).toBe(true)
    expect(project.project.name).toBe('Облачный шкаф')
    expect(project.project.modules).toHaveLength(1)
    expect(project.project.modules[0]!.name).toBe('Из облака')
    expect(project.project.cloudId).toBe('cloud-9')
  })

  it('deleteCloudProject removes it from the list and unlinks the local project', async () => {
    const cloud = await loginCloud()
    const project = useProjectStore()
    project.setCloudId('cloud-1')

    mockFetch({
      'DELETE /api/projects/cloud-1': () => ({ status: 204 }),
      'GET /api/projects': () => ({ body: [] }),
    })

    expect(await cloud.deleteCloudProject('cloud-1')).toBe(true)
    expect(cloud.projects).toHaveLength(0)
    expect(project.project.cloudId).toBeUndefined()
  })
})
