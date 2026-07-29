"""Disposable / high-abuse email domains for self-serve signup."""

# Small static starter list — extend operationally as needed.
DISPOSABLE_EMAIL_DOMAINS = frozenset(
    {
        "mailinator.com",
        "guerrillamail.com",
        "guerrillamail.de",
        "10minutemail.com",
        "tempmail.com",
        "temp-mail.org",
        "yopmail.com",
        "trashmail.com",
        "sharklasers.com",
        "discard.email",
        "getnada.com",
        "maildrop.cc",
    }
)


def is_disposable_email(email: str) -> bool:
    parts = (email or "").strip().lower().rsplit("@", 1)
    if len(parts) != 2:
        return True
    return parts[1] in DISPOSABLE_EMAIL_DOMAINS
