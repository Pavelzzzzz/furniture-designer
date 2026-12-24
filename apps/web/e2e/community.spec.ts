import { randomUUID } from 'node:crypto'
import process from 'node:process'
import { expect, test } from '@playwright/test'

// Требует локальный тестовый бэкенд с AUTH_DEV_EXPOSE_CODES=1 (как auth.spec.ts).
const localBackend = !process.env.E2E_BASE_URL

test.describe('сообщество, ссылки и публикация', () => {
  test.skip(!localBackend, 'requires local test backend (AUTH_DEV_EXPOSE_CODES)')

  test('публикация, галерея, лайк, открытие в редакторе и ссылка ?share=', async ({ page }) => {
    test.setTimeout(120_000)
    const email = `e2e-community-${randomUUID()}@example.com`
    const registered = await page.request.post('/api/auth/register', {
      data: { email, password: 'e2epassword1' },
    })
    expect(registered.status()).toBe(201)
    const { dev_code: code } = await registered.json()
    const verified = await page.request.post('/api/auth/verify-email', {
      data: { email, code },
    })
    expect(verified.status()).toBe(200)
    const { token, user } = await verified.json()

    const projectName = `E2E Кухня ${randomUUID().slice(0, 8)}`
    // Восстанавливаем сессию во фронтенде (тот же формат, что хранит cloud store).
    await page.goto('/')
    await page.evaluate(([t, u]) => {
      localStorage.setItem('furniture-cloud', JSON.stringify({
        apiBase: '/api',
        token: t,
        user: u,
      }))
      localStorage.removeItem('furniture-draft')
    }, [token, user])
    await page.goto('/settings')
    await expect(page.locator('.cloud-account')).toContainText(email)

    // Переименовываем проект и сохраняем в облако.
    await page.goto('/')
    await page.locator('.project-name').fill(projectName)
    await page.getByTestId('sidebar-tab-modules').click()
    await page.getByTestId('scenario-kitchen-wall').click()
    await expect(page.locator('.toolbar')).toContainText('Модулей: 10')
    // SPA-переход (без перезагрузки), затем явное сохранение в облако.
    await page.locator('.main-nav a[href="/settings"]').click()
    await expect(page).toHaveURL(/\/settings$/)
    await page.getByRole('button', { name: 'Сохранить проект в облако' }).click()
    await expect(page.getByTestId('community-panel')).toBeVisible()
    const savedProjects = await page.request.get('/api/projects', {
      headers: { Authorization: `Bearer ${token}` },
    })
    const savedList = await savedProjects.json()
    const cloudId = savedList.find((p: { name: string }) => p.name === projectName)?.id
    expect(cloudId, 'saved cloud project').toBeTruthy()

    // Ссылка-приглашение.
    await page.getByTestId('community-create-share').click()
    await expect(page.getByTestId('community-share-url')).toBeVisible()
    const shareUrl = (await page.getByTestId('community-share-url').textContent())!.trim()
    const shareToken = new URL(shareUrl).searchParams.get('share')
    expect(shareToken).toBeTruthy()

    // Публикация с описанием.
    await page.getByTestId('community-description').fill('Светлая линейная кухня')
    await page.getByTestId('community-publish').click()
    await expect(page.getByTestId('community-unpublish')).toBeVisible()

    // Галерея: карточка, поиск, лайк-переключатель.
    await page.locator('.main-nav a[href="/community"]').click()
    await expect(page.getByTestId('community-view')).toBeVisible()
    await page.getByTestId('community-search').fill(projectName)
    await page.getByTestId('community-search').press('Enter')

    const card = page.locator('.community-card', { hasText: projectName })
    await expect(card).toBeVisible()
    await expect(card).toContainText('Светлая линейная кухня')
    const likeButton = card.locator('[data-testid^="community-like-"]')
    await expect(likeButton).toContainText('♡ 0')
    await likeButton.click()
    await expect(likeButton).toContainText('♥ 1')
    await likeButton.click()
    await expect(likeButton).toContainText('♡ 0')

    // Открытие публикации в редакторе как своей копии.
    await card.getByRole('button', { name: 'Открыть в редакторе' }).click()
    await expect(page.locator('.editor-layout')).toBeVisible()
    await expect(page.locator('.project-name')).toHaveValue(projectName)
    await expect(page.locator('.toolbar')).toContainText('Модулей: 10')

    // Прямая ссылка ?share=<token> открывает проект без входа.
    await page.evaluate(() => localStorage.removeItem('furniture-cloud'))
    await page.goto(`/?share=${shareToken}`)
    await expect(page.locator('.project-name')).toHaveValue(projectName)
    await expect(page).toHaveURL(/\/$/)

    // Снятие с публикации скрывает проект из галереи.
    await page.evaluate(([t, u]) => {
      localStorage.setItem('furniture-cloud', JSON.stringify({
        apiBase: '/api',
        token: t,
        user: u,
      }))
    }, [token, user])
    const unpublish = await page.request.post(`/api/projects/${cloudId}/publish`, {
      headers: { Authorization: `Bearer ${token}` },
      data: { published: false },
    })
    expect(unpublish.status()).toBe(200)
    const gallery = await page.request.get(`/api/community?q=${encodeURIComponent(projectName)}`)
    const items = await gallery.json()
    expect(items.some((p: { name: string }) => p.name === projectName)).toBe(false)
  })
})
