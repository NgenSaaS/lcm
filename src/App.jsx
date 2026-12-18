import { Routes, Route, Navigate, useLocation } from 'react-router'
import { useEffect } from 'react'
import { useAppStore } from './store/useAppStore'
import { settleMarketingSurface } from './theme/applyTheme'
import { ProtectedRoute } from './components/ProtectedRoute'
import { PlatformAdminRoute } from './components/PlatformAdminRoute'
import { RoleRoute, SalesPipelineRoute, SettingsRoute, BulkImportRoute, StaffOnlyRoute, ClientPortalRoute } from './components/RoleRoute'
import { ModuleRoute, PortalModuleGate } from './components/ModuleRoute'
import { MainLayout } from './layouts/MainLayout'
import { RootRedirect } from './pages/RootRedirect'
import { RegisterPage } from './pages/marketing/RegisterPage'
import { VerifyEmailPage } from './pages/marketing/VerifyEmailPage'
import { RequestAuditPage } from './pages/marketing/RequestAuditPage'
import { RequestDemoPage } from './pages/marketing/RequestDemoPage'
import { ThankYouPage } from './pages/marketing/ThankYouPage'
import { ContactPage } from './pages/marketing/ContactPage'
import { PrivacyPage } from './pages/marketing/PrivacyPage'
import { TermsPage } from './pages/marketing/TermsPage'
import { MarketingResourcePage } from './pages/marketing/MarketingResourcePage'
import { LoginPage } from './pages/Login'
import { ImpersonatePage } from './pages/ImpersonatePage'
import { WorkspaceNotFoundPage } from './pages/WorkspaceNotFound'
import { ActivatePage } from './pages/Activate'
import { PlatformPage } from './pages/Platform'
import { DashboardPage } from './pages/Dashboard'
import { ClientsList } from './pages/clients/ClientsList'
import { ClientsCreate } from './pages/clients/ClientsCreate'
import { ClientsEdit } from './pages/clients/ClientsEdit'
import { ClientsView } from './pages/clients/ClientsView'
import { EnquiriesList } from './pages/enquiries/EnquiriesList'
import { EnquiriesCreate } from './pages/enquiries/EnquiriesCreate'
import { EnquiriesEdit } from './pages/enquiries/EnquiriesEdit'
import { EnquiriesView } from './pages/enquiries/EnquiriesView'
import { EnquiryPricing } from './pages/enquiries/EnquiryPricing'
import { QuotationsList } from './pages/quotations/QuotationsList'
import { QuotationsCreate } from './pages/quotations/QuotationsCreate'
import { QuotationsEdit } from './pages/quotations/QuotationsEdit'
import { QuotationsView } from './pages/quotations/QuotationsView'
import { InvoicesList } from './pages/invoices/InvoicesList'
import { InvoicesCreate } from './pages/invoices/InvoicesCreate'
import { InvoicesEdit } from './pages/invoices/InvoicesEdit'
import { InvoicesView } from './pages/invoices/InvoicesView'
import { UsersList } from './pages/users/UsersList'
import { UsersCreate } from './pages/users/UsersCreate'
import { UsersEdit } from './pages/users/UsersEdit'
import { SettingsPage } from './pages/Settings'
import { SecurityPage } from './pages/security/SecurityPage'
import { AuditLogsPage } from './pages/audit/AuditLogsPage'
import { RecentlyDeletedPage } from './pages/recentlyDeleted/RecentlyDeletedPage'
import { TargetsPage } from './pages/targets/TargetsPage'
import { CustomsJobsList } from './pages/customs/CustomsJobsList'
import { CustomsJobDetail } from './pages/customs/CustomsJobDetail'
import { CustomsPartnerSettingsPage } from './pages/customs/CustomsPartnerSettingsPage'
import { AccountingSyncSettingsPage } from './pages/accounting/AccountingSyncSettingsPage'
import { ComplianceHub } from './pages/compliance/ComplianceHub'
import { ReportsPage } from './pages/reports/ReportsPage'
import { EmailTemplatesPage } from './pages/templates/EmailTemplatesPage'
import { QuoteRespondPage } from './pages/public/QuoteRespondPage'
import { PortalLayout } from './layouts/PortalLayout'
import { PortalShipmentsList } from './pages/portal/PortalShipmentsList'
import { PortalShipmentDetail } from './pages/portal/PortalShipmentDetail'
import { PortalEnquiriesList } from './pages/portal/PortalEnquiriesList'
import { PortalEnquiryDetail } from './pages/portal/PortalEnquiryDetail'
import { PortalQuotationsList } from './pages/portal/PortalQuotationsList'
import { PortalQuotationDetail } from './pages/portal/PortalQuotationDetail'
import { PortalInvoicesList } from './pages/portal/PortalInvoicesList'
import { PortalInvoiceDetail } from './pages/portal/PortalInvoiceDetail'
import { PortalReportsPage } from './pages/portal/PortalReportsPage'
import { PortalChangePassword } from './pages/portal/PortalChangePassword'
import { PortalPasswordGate } from './components/PortalPasswordGate'
import { PortalChangePasswordRedirect } from './components/PortalChangePasswordRedirect'
import { ShipmentsAdminList } from './pages/shipments/ShipmentsAdminList'
import { BulkImportPage } from './pages/import/BulkImportPage'
import { ImportJobsPage } from './pages/import/ImportJobsPage'
import { IngestPage } from './pages/ingest/IngestPage'
import { EnquiryInboxPage } from './pages/automation/EnquiryInboxPage'
import { SalesChannelsPage } from './pages/automation/SalesChannelsPage'
import { AutomationPoliciesPage } from './pages/automation/AutomationPoliciesPage'
import { IngestReviewPage } from './pages/ingest/IngestReviewPage'
import { ThemeProvider } from './theme/ThemeProvider'
import { BrandingHead } from './components/branding/BrandingHead'
import { PublicBrandingBootstrap } from './components/branding/PublicBrandingBootstrap'
import { AppRequestLoader } from './components/loading/AppRequestLoader'
import { HelpPage } from './pages/help/HelpPage'
import { AppTourHost } from './components/appTour/AppTourHost'
import { QuickEnquiryFab } from './components/quickEnquiry/QuickEnquiryFab'
import { isDemoMode, isStagingSoftHide } from './utils/demoMode'

/** Restore role on old persisted sessions missing `role`. */
function UsersJsonHydrate() {
  useEffect(() => {
    useAppStore.getState().hydrateUsersFromJson()
  }, [])
  return null
}

/**
 * Rendered after <Routes>, so its effect runs after the page's: the marketing look stays on only
 * while a MarketingLayout is shown (e.g. it is dropped when "/" redirects a signed-in user).
 */
function MarketingSurfaceSettle() {
  const { pathname } = useLocation()
  useEffect(() => {
    settleMarketingSurface()
  }, [pathname])
  return null
}

export default function App() {
  const demo = isDemoMode()
  const softHide = isStagingSoftHide()
  return (
    <>
      <ThemeProvider />
      <BrandingHead />
      <PublicBrandingBootstrap />
      <AppRequestLoader />
      <UsersJsonHydrate />
      {!demo ? <AppTourHost /> : null}
      {!demo ? <QuickEnquiryFab /> : null}
      <Routes>
        <Route path="/" element={<RootRedirect />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/impersonate" element={<ImpersonatePage />} />
        <Route
          path="/register"
          element={softHide ? <Navigate to="/login" replace /> : <RegisterPage />}
        />
        <Route path="/verify-email" element={<VerifyEmailPage />} />
        <Route path="/request-demo" element={<RequestDemoPage />} />
        <Route path="/thank-you" element={<ThankYouPage />} />
        <Route path="/pricing" element={<Navigate to="/#pricing" replace />} />
        <Route path="/contact" element={<ContactPage />} />
        <Route path="/privacy" element={<PrivacyPage />} />
        <Route path="/terms" element={<TermsPage />} />
        <Route path="/resources/:slug" element={<MarketingResourcePage />} />
        <Route path="/request-audit" element={<Navigate to="/request-demo" replace />} />
        {/* legacy form kept for deep links during transition */}
        <Route path="/request-audit-legacy" element={<RequestAuditPage />} />
        <Route path="/activate" element={<ActivatePage />} />
        <Route path="/workspace-not-found" element={<WorkspaceNotFoundPage />} />
        <Route path="/respond/quotation/:id" element={<QuoteRespondPage />} />
        {/* Platform console — platform-admin only (never fall through to tenant CRM) */}
        <Route path="/console" element={<Navigate to="/platform" replace />} />
        <Route element={<PlatformAdminRoute />}>
          <Route element={<MainLayout />}>
            <Route path="platform" element={<PlatformPage />} />
          </Route>
        </Route>

        <Route element={<ProtectedRoute />}>
          <Route element={<StaffOnlyRoute />}>
            <Route element={<MainLayout />}>
            <Route path="dashboard" element={<DashboardPage />} />
            <Route element={<RoleRoute roles={['admin', 'boss']} />}>
              <Route element={<ModuleRoute module="reports" />}>
                <Route path="reports" element={<ReportsPage />} />
              </Route>
              <Route element={<ModuleRoute module="shipments" />}>
                <Route path="shipments" element={<ShipmentsAdminList />} />
              </Route>
            </Route>

            <Route element={<RoleRoute roles={['admin', 'sales', 'boss']} />}>
              <Route element={<ModuleRoute module="customs_partner" />}>
                <Route path="customs" element={<CustomsJobsList />} />
                <Route path="customs/settings" element={<CustomsPartnerSettingsPage />} />
                <Route path="customs/:id" element={<CustomsJobDetail />} />
              </Route>
              <Route element={<ModuleRoute module="compliance_toolkit" />}>
                <Route path="compliance" element={<ComplianceHub />} />
              </Route>
            </Route>

            <Route element={<SalesPipelineRoute />}>
              <Route element={<ModuleRoute module="clients" />}>
                <Route path="clients" element={<ClientsList />} />
                <Route path="clients/new" element={<ClientsCreate />} />
                <Route path="clients/:id/edit" element={<ClientsEdit />} />
                <Route path="clients/:id" element={<ClientsView />} />
              </Route>
              <Route element={<ModuleRoute module="enquiries" />}>
                <Route path="enquiries/new" element={<EnquiriesCreate />} />
                <Route path="enquiries/:id/edit" element={<EnquiriesEdit />} />
              </Route>
              <Route element={<ModuleRoute module="quotations" />}>
                <Route path="quotations" element={<QuotationsList />} />
                <Route path="quotations/new" element={<QuotationsCreate />} />
                <Route path="quotations/:id/edit" element={<QuotationsEdit />} />
                <Route path="quotations/:id" element={<QuotationsView />} />
              </Route>
              <Route element={<ModuleRoute module="invoices" />}>
                <Route path="invoices" element={<InvoicesList />} />
                <Route path="invoices/new" element={<InvoicesCreate />} />
                <Route path="invoices/:id/edit" element={<InvoicesEdit />} />
                <Route path="invoices/:id" element={<InvoicesView />} />
              </Route>
              <Route element={<ModuleRoute module="accounting_sync" />}>
                <Route path="accounting/settings" element={<AccountingSyncSettingsPage />} />
              </Route>
            </Route>

            <Route element={<RoleRoute roles={['admin', 'sales', 'boss']} />}>
              <Route element={<ModuleRoute module="enquiries" />}>
                <Route path="automation" element={<Navigate to="/automation/inbox" replace />} />
                <Route path="automation/inbox" element={<EnquiryInboxPage />} />
                <Route path="automation/channels" element={<SalesChannelsPage />} />
              </Route>
            </Route>
            <Route element={<RoleRoute roles={['admin', 'boss']} />}>
              <Route element={<ModuleRoute module="enquiries" />}>
                <Route path="automation/policies" element={<AutomationPoliciesPage />} />
              </Route>
            </Route>
            <Route element={<RoleRoute roles={['admin', 'sales', 'boss']} />}>
              <Route element={<ModuleRoute module="doc_ingest" />}>
                <Route path="ingest" element={<IngestPage />} />
                <Route path="ingest/:jobId" element={<IngestReviewPage />} />
              </Route>
            </Route>

            <Route element={<BulkImportRoute />}>
              <Route element={<ModuleRoute module="bulk_import" />}>
                <Route path="import/upload" element={<BulkImportPage />} />
                <Route path="import/jobs" element={<ImportJobsPage />} />
              </Route>
            </Route>

            <Route element={<RoleRoute roles={['admin', 'sales', 'pricing', 'boss']} />}>
              <Route path="recently-deleted" element={<RecentlyDeletedPage />} />
            </Route>

            <Route element={<RoleRoute roles={['admin', 'sales', 'pricing', 'boss']} />}>
              <Route element={<ModuleRoute module="enquiries" />}>
                <Route path="enquiries" element={<EnquiriesList />} />
                <Route path="enquiries/:id/pricing" element={<EnquiryPricing />} />
                <Route path="enquiries/:id" element={<EnquiriesView />} />
              </Route>
            </Route>

            <Route element={<RoleRoute roles={['admin', 'boss']} />}>
              <Route path="targets" element={<TargetsPage />} />
              <Route path="users" element={<UsersList />} />
              <Route path="users/new" element={<UsersCreate />} />
              <Route path="users/:id/edit" element={<UsersEdit />} />
              <Route element={<ModuleRoute module="email_templates" />}>
                <Route path="email-templates" element={<EmailTemplatesPage />} />
              </Route>
            </Route>

            <Route path="help" element={<HelpPage />} />
            <Route element={<SettingsRoute />}>
              <Route path="settings" element={<SettingsPage />} />
              <Route path="security" element={<SecurityPage />} />
              <Route path="audit-logs" element={<AuditLogsPage />} />
            </Route>
            </Route>
          </Route>
          <Route element={<ClientPortalRoute />}>
            <Route
              path="portal/change-password"
              element={
                <PortalChangePasswordRedirect>
                  <PortalChangePassword />
                </PortalChangePasswordRedirect>
              }
            />
            <Route
              path="portal"
              element={
                <PortalModuleGate>
                  <PortalLayout />
                </PortalModuleGate>
              }
            >
              <Route element={<PortalPasswordGate />}>
              <Route index element={<Navigate to="enquiries" replace />} />
              <Route path="enquiries" element={<PortalEnquiriesList />} />
              <Route path="enquiries/:id" element={<PortalEnquiryDetail />} />
              <Route path="quotations" element={<PortalQuotationsList />} />
              <Route path="quotations/:id" element={<PortalQuotationDetail />} />
              <Route path="invoices" element={<PortalInvoicesList />} />
              <Route path="invoices/:id" element={<PortalInvoiceDetail />} />
              <Route path="shipments" element={<PortalShipmentsList />} />
              <Route path="shipments/:trackingPublicId" element={<PortalShipmentDetail />} />
              <Route path="reports" element={<PortalReportsPage />} />
              <Route path="help" element={<HelpPage />} />
              </Route>
            </Route>
          </Route>
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      <MarketingSurfaceSettle />
    </>
  )
}
