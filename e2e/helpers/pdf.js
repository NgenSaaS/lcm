// @ts-check
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { expect } from '@playwright/test'

/**
 * Click a control that triggers a browser download and assert a valid PDF.
 * @param {import('@playwright/test').Page} page
 * @param {() => Promise<void>} clickFn
 * @param {{ minBytes?: number }} [opts]
 * @returns {Promise<string>} saved file path
 */
export async function assertPdfDownload(page, clickFn, opts = {}) {
  const minBytes = opts.minBytes ?? 2000
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 90_000 }),
    clickFn(),
  ])
  const suggested = download.suggestedFilename() || `doc-${Date.now()}.pdf`
  const dest = path.join(os.tmpdir(), `lcm-e2e-${Date.now()}-${suggested}`)
  await download.saveAs(dest)
  const buf = fs.readFileSync(dest)
  expect(buf.byteLength, `PDF too small: ${dest}`).toBeGreaterThan(minBytes)
  expect(buf.subarray(0, 5).toString('utf8')).toBe('%PDF-')
  return dest
}
