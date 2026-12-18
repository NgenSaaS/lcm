// @ts-check
import { expect } from '@playwright/test'
import { goToNav } from '../../helpers/nav.js'
import { EnquiryFormPage } from './EnquiriesPages.js'

const TINY_PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n')

export class IngestPage {
  /** @param {import('@playwright/test').Page} page */
  constructor(page) {
    this.page = page
    this.dropzone = page.getByTestId('ingest-dropzone')
    this.fileInput = page.getByTestId('ingest-file-input')
    this.fileList = page.getByTestId('ingest-file-list')
    this.extractBtn = page.getByTestId('ingest-extract')
  }

  async open() {
    await goToNav(this.page, 'Doc ingest')
    await expect(this.page).toHaveURL(/\/ingest(?!\/)/)
    await expect(this.page.getByRole('heading', { name: /Document ingest|Upload documents/i })).toBeVisible({
      timeout: 20_000,
    })
  }

  /**
   * @param {{ name: string, mimeType?: string, buffer?: Buffer }[]} files
   */
  async dropFiles(files) {
    await this.fileInput.setInputFiles(
      files.map((f) => ({
        name: f.name,
        mimeType: f.mimeType || 'application/pdf',
        buffer: f.buffer || TINY_PDF,
      })),
    )
  }

  async extract() {
    await this.extractBtn.click()
  }
}

export class IngestReviewPage {
  /** @param {import('@playwright/test').Page} page */
  constructor(page) {
    this.page = page
    this.commitBtn = page.getByTestId('ingest-commit')
    this.discardBtn = page.getByTestId('ingest-discard')
    this.enquiryForm = new EnquiryFormPage(page)
  }

  async waitReady() {
    await expect(this.page).toHaveURL(/\/ingest\//, { timeout: 40_000 })
    await expect(this.page.getByRole('heading', { name: /Verify extract/i })).toBeVisible({
      timeout: 20_000,
    })
  }

  async selectFile(filename) {
    await this.page.getByTestId('ingest-file-tab').filter({ hasText: filename }).click()
  }

  async commit() {
    await this.commitBtn.click()
  }

  async discard() {
    await this.discardBtn.click()
  }
}

export { TINY_PDF }
