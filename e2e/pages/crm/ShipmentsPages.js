// @ts-check
/**
 * Staff Shipments admin list (admin/boss). No create/delete UI — rows from invoicing.
 */
import { expect } from '@playwright/test'
import { goToNav } from '../../helpers/nav.js'
import { DataTableControls } from '../../helpers/dataTableList.js'

export class ShipmentsListPage {
  /** @param {import('@playwright/test').Page} page */
  constructor(page) {
    this.page = page
    this.table = new DataTableControls(page, {
      viewTitle: /Update status \/ location/i,
      editTitle: /Update status \/ location/i,
      detailsHeading: /./,
    })
  }

  async open() {
    await goToNav(this.page, 'Shipments')
    await expect(this.page).toHaveURL(/\/shipments/)
  }

  async openUpdateModal(rowText) {
    if (rowText) {
      await this.table.rowMatching(rowText).getByTitle(/Update status \/ location/i).click()
    } else {
      await this.page.getByTitle(/Update status \/ location/i).first().click()
    }
    await expect(this.page.getByRole('dialog')).toBeVisible({ timeout: 15_000 })
  }

  async saveUpdateModal() {
    await this.page.getByRole('dialog').getByRole('button', { name: /^Save$/i }).click()
  }

  async closeUpdateModal() {
    await this.table.closeModal()
  }
}
