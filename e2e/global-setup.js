// @ts-check

/**
 * Validate env for the selected E2E_MODE before any browser starts.
 * @param {import('@playwright/test').FullConfig} config
 */
export default function globalSetup(config) {
  const mode = String(process.env.E2E_MODE || 'local').toLowerCase()

  if (mode === 'staging') {
    const base = String(process.env.E2E_BASE_URL || '').trim()
    if (!base) {
      throw new Error(
        'E2E_MODE=staging requires E2E_BASE_URL (e.g. https://crm.staging.example.com)',
      )
    }
    const email = String(process.env.E2E_ADMIN_EMAIL || '').trim()
    const password = String(process.env.E2E_ADMIN_PASSWORD || '').trim()
    if (!email || !password) {
      throw new Error('Staging requires E2E_ADMIN_EMAIL and E2E_ADMIN_PASSWORD')
    }
  }

  if (mode === 'api') {
    // Soft check — webServer still starts Vite; backend must already be up for @api tests.
    console.log(
      '[e2e] API mode: ensure crm-api is listening on 127.0.0.1:8080 (Vite proxies /api).',
    )
  }

  void config
}
