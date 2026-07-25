from app.security import create_access_token, decode_token, hash_password, verify_password


def test_hash_and_verify_roundtrip():
    h = hash_password("secret-pass")
    assert verify_password("secret-pass", h)
    assert not verify_password("wrong", h)
    assert not verify_password("secret-pass", None)


def test_hash_long_password_over_72_bytes():
    long_pw = "x" * 200
    h = hash_password(long_pw)
    assert verify_password(long_pw, h)
    assert not verify_password(long_pw + "!", h)


def test_legacy_bcrypt_without_presha256():
    import bcrypt

    h = bcrypt.hashpw(b"demo", bcrypt.gensalt()).decode("ascii")
    assert verify_password("demo", h)


def test_portal_initial_random_password_roundtrip():
    from app.services.portal_credentials import portal_generate_initial_password

    initial = portal_generate_initial_password()
    assert len(initial) >= 16
    other = portal_generate_initial_password()
    assert initial != other
    stored = hash_password(initial)
    assert verify_password(initial, stored)


def test_hash_with_very_long_email_as_plain_input():
    """Simulates mistaken direct email hash — digest must keep bcrypt safe."""
    long_email = "a" * 300 + "@example.com"
    h = hash_password(long_email)
    assert verify_password(long_email, h)


def test_jwt_encode_decode():
    token = create_access_token("user-1", {"email": "u@test.com", "role": "admin"})
    payload = decode_token(token)
    assert payload is not None
    assert payload["sub"] == "user-1"
    assert payload["email"] == "u@test.com"
    assert payload["role"] == "admin"


def test_decode_invalid_returns_none():
    assert decode_token("not.a.jwt") is None
