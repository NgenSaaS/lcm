from fastapi import APIRouter

from app.api import (
    admin_demo,
    analytics,
    app_shell,
    audit_api,
    auth,
    billing,
    brevo,
    bulk_import,
    clients,
    crm_settings,
    email_templates,
    enquiries,
    health,
    invoices,
    onboarding,
    platform,
    portal_crm,
    portal_shipments,
    public,
    quotations,
    shipments,
    users,
)

api_router = APIRouter()
api_router.include_router(health.router, tags=["health"])
api_router.include_router(app_shell.router, prefix="/app", tags=["app"])
api_router.include_router(onboarding.router, prefix="/app", tags=["onboarding"])
api_router.include_router(analytics.router)
api_router.include_router(admin_demo.router, prefix="/admin", tags=["admin"])
api_router.include_router(auth.router, prefix="/auth", tags=["auth"])
api_router.include_router(platform.router, prefix="/platform", tags=["platform"])
api_router.include_router(billing.router, prefix="/billing", tags=["billing"])
# Platform checkout lives under /api/billing/platform/...
api_router.include_router(users.router, prefix="/users", tags=["users"])
api_router.include_router(bulk_import.router, prefix="/import-jobs", tags=["import-jobs"])
api_router.include_router(clients.router, prefix="/clients", tags=["clients"])
api_router.include_router(enquiries.router, prefix="/enquiries", tags=["enquiries"])
api_router.include_router(quotations.router, prefix="/quotations", tags=["quotations"])
api_router.include_router(invoices.router, prefix="/invoices", tags=["invoices"])
api_router.include_router(portal_shipments.router)
api_router.include_router(portal_crm.router)
api_router.include_router(shipments.router)
api_router.include_router(crm_settings.router, prefix="/settings", tags=["settings"])
api_router.include_router(audit_api.router, prefix="/settings", tags=["settings"])
api_router.include_router(email_templates.router, prefix="/email-templates", tags=["email-templates"])
api_router.include_router(brevo.router, prefix="/brevo", tags=["brevo"])

public_router = APIRouter()
public_router.include_router(public.router, tags=["public"])
