from fastapi import APIRouter

from app.api import (
    admin_demo,
    ai_doc_extract,
    analytics,
    api_v1,
    app_shell,
    audit_api,
    auth,
    billing,
    brevo,
    bulk_import,
    clients,
    compliance_api,
    crm_settings,
    customs_api,
    accounting_api,
    email_templates,
    enquiries,
    freight_payments_api,
    growth,
    health,
    inbound,
    carrier_intel,
    integrations_api,
    invoices,
    onboarding,
    platform,
    portal_crm,
    portal_shipments,
    public,
    public_signup,
    quotations,
    shipments,
    trust_settings,
    users,
)

api_router = APIRouter()
api_router.include_router(health.router, tags=["health"])
api_router.include_router(app_shell.router, prefix="/app", tags=["app"])
api_router.include_router(onboarding.router, prefix="/app", tags=["onboarding"])
api_router.include_router(inbound.router, prefix="/app", tags=["inbound"])
api_router.include_router(growth.router, prefix="/app", tags=["growth"])
api_router.include_router(analytics.router)
api_router.include_router(admin_demo.router, prefix="/admin", tags=["admin"])
api_router.include_router(auth.router, prefix="/auth", tags=["auth"])
api_router.include_router(platform.router, prefix="/platform", tags=["platform"])
api_router.include_router(billing.router, prefix="/billing", tags=["billing"])
api_router.include_router(users.router, prefix="/users", tags=["users"])
api_router.include_router(bulk_import.router, prefix="/import-jobs", tags=["import-jobs"])
api_router.include_router(clients.router, prefix="/clients", tags=["clients"])
api_router.include_router(enquiries.router, prefix="/enquiries", tags=["enquiries"])
api_router.include_router(quotations.router, prefix="/quotations", tags=["quotations"])
api_router.include_router(invoices.router, prefix="/invoices", tags=["invoices"])
api_router.include_router(
    freight_payments_api.router, prefix="/invoices", tags=["freight-payments"]
)
api_router.include_router(
    freight_payments_api.webhook_router, prefix="/payments", tags=["freight-payments"]
)
api_router.include_router(integrations_api.router)
api_router.include_router(carrier_intel.router)
api_router.include_router(carrier_intel.webhook_router)
api_router.include_router(customs_api.router)
api_router.include_router(customs_api.webhook_router)
api_router.include_router(compliance_api.router)
api_router.include_router(accounting_api.router)
api_router.include_router(accounting_api.oauth_callback_router)
api_router.include_router(ai_doc_extract.router)
api_router.include_router(portal_shipments.router)
api_router.include_router(portal_crm.router)
api_router.include_router(shipments.router)
api_router.include_router(crm_settings.router, prefix="/settings", tags=["settings"])
api_router.include_router(audit_api.router, prefix="/settings", tags=["settings"])
api_router.include_router(trust_settings.router, prefix="/settings", tags=["settings"])
api_router.include_router(email_templates.router, prefix="/email-templates", tags=["email-templates"])
api_router.include_router(brevo.router, prefix="/brevo", tags=["brevo"])

# External product API (API-key auth)
api_router.include_router(api_v1.router, prefix="/v1", tags=["api-v1"])

public_router = APIRouter()
public_router.include_router(public.router, tags=["public"])
public_router.include_router(public_signup.router, tags=["public-signup"])
