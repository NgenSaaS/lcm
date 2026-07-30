// @ts-check
import { goToNav } from '../../helpers/nav.js'
import { dismissAppTourIfOpen } from '../../helpers/storage.js'
import { dismissModals } from '../../helpers/demo.js'

export class NavSidebar {
  /** @param {import('@playwright/test').Page} page */
  constructor(page) {
    this.page = page
  }

  async go(label) {
    await dismissModals(this.page)
    await goToNav(this.page, label)
  }

  link(label) {
    return this.page.getByRole('link', { name: label, exact: true })
  }

  async expectVisible(labels) {
    await dismissAppTourIfOpen(this.page)
    await dismissModals(this.page)
    for (const label of labels) {
      await this.link(label).waitFor({ state: 'visible', timeout: 10_000 })
    }
  }

  async expectHidden(labels) {
    for (const label of labels) {
      await this.link(label).waitFor({ state: 'hidden', timeout: 5_000 }).catch(async () => {
        const count = await this.link(label).count()
        if (count > 0) throw new Error(`Expected nav "${label}" to be hidden`)
      })
    }
  }
}
