// @ts-check
export { resetLocalCrmStorage, prepareBrowserShell, dismissAppTourIfOpen } from './storage.js'
export { goToNav } from './nav.js'
export { loginAs, logout } from './auth.js'
export { pingApiHealth } from './api.js'
export {
  createClientNamed,
  createClientFull,
  fillEnquiryMultiLineWithAssignments,
  submitPricingOptions,
  createQuotationFromEnquiryL1,
  acceptQuotationPublic,
  createInvoiceFromAcceptedQuote,
  assertPdfDownload,
} from './crm.js'
export {
  prepareDemoShell,
  demoPause,
  demoHighlight,
  demoScrollIntoView,
  dismissToasts,
  dismissModals,
  loginAsDemo,
  logoutDemo,
  openFirstListRow,
  dwellOnHeading,
  waitForDemoReady,
  dwellOnTable,
} from './demo.js'
