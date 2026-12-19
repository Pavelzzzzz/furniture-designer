import process from 'node:process'
import { defineConfig } from '@playwright/test'

// E2E гоняется против production-билда (vite preview) и живого Rust-бэкенда:
// смета в тесте должна приходить из Postgres, а не из локального fallback.
// Задайте E2E_BASE_URL, чтобы прогнать против уже запущенных серверов.
const backendEnv = {
  DATABASE_URL:
    process.env.E2E_DATABASE_URL
    ?? 'postgres://postgres:devpass@127.0.0.1:5432/furniture',
  JWT_SECRET: 'e2e-jwt-secret-0123456789abcdef0123456789',
  BIND_ADDR: '127.0.0.1:3000',
  RUST_LOG: process.env.RUST_LOG ?? 'info',
  // Dev-only: return verification/reset codes in API responses for e2e.
  AUTH_DEV_EXPOSE_CODES: '1',
  PUBLIC_BASE_URL: 'http://localhost:4173',
  // Fake Google credentials: the start endpoint redirects to Google, and the
  // e2e test intercepts that navigation without contacting the real provider.
  OAUTH_GOOGLE_CLIENT_ID: 'e2e-google-client',
  OAUTH_GOOGLE_CLIENT_SECRET: 'e2e-google-secret',
}

export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  retries: process.env.CI ? 1 : 0,
  use: {
    baseURL: process.env.E2E_BASE_URL || 'http://localhost:4173',
    trace: 'on-first-retry',
  },
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : [
        {
          command: 'cargo run',
          cwd: '../../backend',
          env: backendEnv,
          url: 'http://127.0.0.1:3000/api/health',
          reuseExistingServer: !process.env.CI,
          timeout: 120_000,
        },
        {
          command: 'pnpm exec vite preview --port 4173 --strictPort',
          url: 'http://localhost:4173',
          reuseExistingServer: !process.env.CI,
          timeout: 60_000,
        },
      ],
})
