import { randomUUID } from 'node:crypto'
import process from 'node:process'
import { expect, test } from '@playwright/test'

// These tests rely on the dev-only AUTH_DEV_EXPOSE_CODES backend flag and on
// the fake Google OAuth client from playwright.config.ts, so they only run
// against the bundled test backend, not against an arbitrary E2E_BASE_URL.
const localBackend = !process.env.E2E_BASE_URL

function uniqueEmail(prefix: string): string {
  return `${prefix}-${randomUUID()}@example.com`
}

async function readDevCode(page: import('@playwright/test').Page): Promise<string> {
  const text = await page.getByTestId('dev-code').textContent()
  const code = text?.match(/\d{6}/)?.[0]
  expect(code, `dev code in "${text}"`).toBeTruthy()
  return code!
}

test.describe('аутентификация', () => {
  test.skip(!localBackend, 'requires local test backend (AUTH_DEV_EXPOSE_CODES)')

  test('регистрация с кодом подтверждения email и вход', async ({ page }) => {
    const email = uniqueEmail('e2e-register')
    await page.goto('/settings')
    await page.getByTestId('cloud-email').fill(email)
    await page.getByTestId('cloud-password').fill('e2epassword1')
    await page.getByTestId('cloud-register').click()

    await expect(page.getByTestId('verify-code-input')).toBeVisible()
    const code = await readDevCode(page)
    await page.getByTestId('verify-code-input').fill(code)
    await page.getByTestId('verify-submit').click()

    await expect(page.locator('.cloud-account')).toContainText(email)
    // The session survives a reload (persisted token).
    await page.reload()
    await expect(page.locator('.cloud-account')).toContainText(email)
  })

  test('восстановление пароля по коду из email', async ({ page }) => {
    const email = uniqueEmail('e2e-reset')
    // Prepare a verified account through the real API.
    const registered = await page.request.post('/api/auth/register', {
      data: { email, password: 'oldpassword1' },
    })
    expect(registered.status()).toBe(201)
    const { dev_code: verifyCode } = await registered.json()
    const verified = await page.request.post('/api/auth/verify-email', {
      data: { email, code: verifyCode },
    })
    expect(verified.status()).toBe(200)

    await page.goto('/settings')
    await page.getByTestId('forgot-link').click()
    await page.getByTestId('cloud-email').fill(email)
    await page.getByTestId('forgot-submit').click()

    await expect(page.getByTestId('reset-code-input')).toBeVisible()
    const resetCode = await readDevCode(page)
    await page.getByTestId('reset-code-input').fill(resetCode)
    await page.getByTestId('reset-password-input').fill('newpassword2')
    await page.getByTestId('reset-submit').click()
    await expect(page.locator('.cloud-account')).toContainText(email)

    // The new password signs in after logout.
    await page.getByTestId('cloud-logout').click()
    await page.getByTestId('cloud-email').fill(email)
    await page.getByTestId('cloud-password').fill('newpassword2')
    await page.getByTestId('cloud-login').click()
    await expect(page.locator('.cloud-account')).toContainText(email)
  })

  test('вход через Google: кнопка ведёт на start, который редиректит в Google', async ({ page, request }) => {
    // Backend start endpoint: inspect the authorize URL without contacting Google.
    const start = await request.get('/api/auth/oauth/google/start', {
      maxRedirects: 0,
    })
    expect(start.status()).toBe(307)
    const authorizeUrl = new URL(start.headers().location!)
    expect(authorizeUrl.origin + authorizeUrl.pathname).toBe(
      'https://accounts.google.com/o/oauth2/v2/auth',
    )
    expect(authorizeUrl.searchParams.get('client_id')).toBe('e2e-google-client')
    expect(authorizeUrl.searchParams.get('response_type')).toBe('code')
    expect(authorizeUrl.searchParams.get('redirect_uri')).toBe(
      'http://localhost:4173/api/auth/oauth/google/callback',
    )
    expect(authorizeUrl.searchParams.get('scope')).toContain('email')
    expect(authorizeUrl.searchParams.get('state')).toBeTruthy()

    // A callback with an unknown state is rejected and lands on /settings with
    // an error fragment (the real provider round-trip needs Google credentials).
    const callback = await request.get(
      '/api/auth/oauth/google/callback?code=fake&state=unknown-state',
      { maxRedirects: 0 },
    )
    expect(callback.status()).toBe(307)
    expect(callback.headers().location).toBe(
      'http://localhost:4173/settings#oauth-error=invalid_state',
    )

    // UI wiring: the button navigates to the backend start endpoint.
    const startRequest = page.waitForRequest(req =>
      req.url().endsWith('/api/auth/oauth/google/start'))
    await page.route('**/api/auth/oauth/google/start', route =>
      route.fulfill({
        status: 200,
        contentType: 'text/html',
        body: '<html><body>stub</body></html>',
      }))
    await page.goto('/settings')
    await page.getByTestId('oauth-google').click()
    expect((await startRequest).url()).toContain('/api/auth/oauth/google/start')
  })

  test('ошибка OAuth из фрагмента URL показывается в настройках', async ({ page }) => {
    await page.goto('/settings#oauth-error=access_denied')
    await expect(page.locator('.cloud-error')).toContainText('Вход через Google отменён')
    // The fragment is stripped from the address bar after processing.
    await expect(page).toHaveURL(/\/settings$/)
  })
})
