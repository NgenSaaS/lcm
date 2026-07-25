"""HTML sanitization for staff-authored email template bodies."""
from __future__ import annotations

import bleach

# Prefer bleach's built-in allowlists; extend for email layout tags.
_ALLOWED_TAGS = list(
    set(bleach.ALLOWED_TAGS)
    | {
        "p",
        "br",
        "div",
        "span",
        "h1",
        "h2",
        "h3",
        "h4",
        "table",
        "thead",
        "tbody",
        "tr",
        "th",
        "td",
        "img",
        "hr",
        "strong",
        "em",
        "u",
        "ul",
        "ol",
        "li",
        "a",
    }
)
_ALLOWED_ATTRS = {
    "*": ["class", "style", "id"],
    "a": ["href", "title", "target", "rel"],
    "img": ["src", "alt", "width", "height"],
    "td": ["colspan", "rowspan", "align", "valign", "width"],
    "th": ["colspan", "rowspan", "align", "valign", "width"],
    "table": ["width", "border", "cellpadding", "cellspacing", "role"],
}


def sanitize_email_html(html: str | None) -> str | None:
    if html is None:
        return None
    cleaned = bleach.clean(
        str(html),
        tags=_ALLOWED_TAGS,
        attributes=_ALLOWED_ATTRS,
        protocols=["http", "https", "mailto"],
        strip=True,
    )
    return cleaned
