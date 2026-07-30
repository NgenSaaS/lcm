"""Resolve SaaS tenant from Host / dev header."""
from __future__ import annotations

import re
from dataclasses import asdict

from fastapi import HTTPException, Request, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import get_settings
from app.models import Tenant
from app.redis_cache import cache_get, cache_set
from app.tenant_context import TenantInfo, set_tenant_context

_SLUG_RE = re.compile(r"^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$")
_RESERVED = frozenset(
    {
        "www",
        "app",
        "api",
        "admin",
        "platform",
        "mail",
        "smtp",
        "ftp",
        "static",
        "assets",
        "cdn",
    }
)


def is_valid_tenant_slug(slug: str) -> bool:
    s = (slug or "").strip().lower()
    return bool(s) and bool(_SLUG_RE.match(s)) and s not in _RESERVED


def _host_without_port(host: str) -> str:
    h = (host or "").strip().lower()
    if not h:
        return ""
    if h.startswith("["):  # IPv6
        return h.split("%")[0]
    return h.split(":")[0]


def extract_tenant_slug_from_host(host: str, root_domain: str) -> str | None:
    """
    Return tenant slug from ``{slug}.{root_domain}``.
    Apex / www / reserved → None (platform or default-tenant mode).
    """
    hostname = _host_without_port(host)
    root = (root_domain or "").strip().lower().lstrip(".")
    if not hostname:
        return None
    if hostname in ("localhost", "127.0.0.1", "::1") or hostname.replace(".", "").isdigit():
        return None
    if not root:
        # No root configured: treat first label as slug when multi-label host
        parts = hostname.split(".")
        if len(parts) >= 3:
            return parts[0]
        return None
    if hostname == root or hostname == f"www.{root}":
        return None
    suffix = f".{root}"
    if hostname.endswith(suffix):
        sub = hostname[: -len(suffix)]
        if not sub or "." in sub:
            # nested subdomains not supported in v1
            return None
        if sub in _RESERVED:
            return None
        return sub
    return None


def load_tenant_by_slug(db: Session, slug: str) -> TenantInfo | None:
    slug_n = (slug or "").strip().lower()
    if not slug_n:
        return None
    cache_key = f"crm:tenant:slug:{slug_n}"
    hit = cache_get(cache_key)
    if isinstance(hit, dict) and hit.get("id"):
        return TenantInfo(
            id=str(hit["id"]),
            slug=str(hit["slug"]),
            name=str(hit.get("name") or ""),
            status=str(hit.get("status") or "active"),
        )
    row = db.scalar(select(Tenant).where(Tenant.slug == slug_n))
    if not row:
        return None
    info = TenantInfo(id=row.id, slug=row.slug, name=row.name, status=row.status)
    cache_set(cache_key, asdict(info), ttl=60)
    return info


def load_tenant_by_id(db: Session, tenant_id: str) -> TenantInfo | None:
    row = db.get(Tenant, tenant_id)
    if not row:
        return None
    return TenantInfo(id=row.id, slug=row.slug, name=row.name, status=row.status)


def resolve_request_tenant(request: Request, db: Session) -> TenantInfo | None:
    """
    Resolve tenant for a request.

    Priority:
    1. Custom verified domain on Host
    2. Bearer JWT ``tenant_id`` / ``tenant_slug`` claims (mobile / API clients)
    3. Subdomain of ROOT_DOMAIN
    4. ``X-Tenant-Slug`` in development/test **or** when Bearer auth is present (mobile)
    5. DEFAULT_TENANT_SLUG
    """
    settings = get_settings()
    host = request.headers.get("host") or ""
    root = settings.root_domain

    # Custom domain (verified) — checked before subdomain slug
    hostname = _host_without_port(host)
    if hostname and hostname not in ("localhost", "127.0.0.1", "::1"):
        custom = db.scalar(
            select(Tenant).where(
                Tenant.custom_domain == hostname,
                Tenant.domain_verified_at.is_not(None),
            )
        )
        if custom:
            if custom.status == "suspended":
                raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Workspace is suspended")
            info = TenantInfo(id=custom.id, slug=custom.slug, name=custom.name, status=custom.status)
            set_tenant_context(tenant_id=info.id, tenant_slug=info.slug, platform=False)
            request.state.tenant = info
            return info

    # Explicit platform hosts
    if hostname.startswith("admin.") or hostname.startswith("platform."):
        set_tenant_context(platform=True)
        return None

    # Mobile / API: prefer tenant claims from Bearer access token
    auth = (request.headers.get("Authorization") or "").strip()
    bearer_present = auth.lower().startswith("bearer ")
    if bearer_present:
        from app.security import decode_token

        raw = auth.split(" ", 1)[1].strip()
        payload = decode_token(raw) or {}
        if payload.get("typ") == "access":
            tid = str(payload.get("tenant_id") or "").strip()
            tslug = str(payload.get("tenant_slug") or "").strip().lower()
            if tid:
                info = load_tenant_by_id(db, tid)
                if info:
                    if info.status == "suspended":
                        raise HTTPException(
                            status_code=status.HTTP_403_FORBIDDEN, detail="Workspace is suspended"
                        )
                    set_tenant_context(tenant_id=info.id, tenant_slug=info.slug, platform=False)
                    request.state.tenant = info
                    return info
            if tslug and is_valid_tenant_slug(tslug):
                info = load_tenant_by_slug(db, tslug)
                if info:
                    if info.status == "suspended":
                        raise HTTPException(
                            status_code=status.HTTP_403_FORBIDDEN, detail="Workspace is suspended"
                        )
                    set_tenant_context(tenant_id=info.id, tenant_slug=info.slug, platform=False)
                    request.state.tenant = info
                    return info

    slug = extract_tenant_slug_from_host(host, root)

    env = (settings.environment or "").lower()
    allow_header = env in ("development", "test") or settings.testing or bearer_present
    if slug is None and allow_header:
        hdr = (request.headers.get("X-Tenant-Slug") or "").strip().lower()
        if hdr:
            slug = hdr

    if slug is None:
        slug = (settings.default_tenant_slug or "default").strip().lower()

    if not is_valid_tenant_slug(slug) and slug not in (settings.default_tenant_slug, "default"):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Workspace not found")

    info = load_tenant_by_slug(db, slug)
    if not info:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Workspace not found")
    if info.status == "suspended":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Workspace is suspended")
    if info.status == "provisioning":
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="Workspace is provisioning")

    set_tenant_context(tenant_id=info.id, tenant_slug=info.slug, platform=False)
    request.state.tenant = info
    return info
