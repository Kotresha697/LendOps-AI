import jwt
import datetime
import hashlib
import hmac
import os
import secrets
from fastapi import HTTPException, Security
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from dotenv import load_dotenv

load_dotenv()

SECRET_KEY = os.environ.get("JWT_SECRET") or secrets.token_urlsafe(48)
ALGORITHM = "HS256"
ACCESS_TOKEN_EXPIRE_MINUTES = 60 * 24 # 24 hours

security = HTTPBearer(auto_error=False)

def hash_password(password: str) -> str:
    """Hash a password with a unique random salt and PBKDF2."""
    salt = secrets.token_bytes(16)
    iterations = 310000
    digest = hashlib.pbkdf2_hmac(
        "sha256", password.encode("utf-8"), salt, iterations
    )
    return "pbkdf2_sha256${}${}${}".format(
        iterations, salt.hex(), digest.hex()
    )

def verify_password(plain_password: str, hashed_password: str) -> bool:
    """Verify new salted hashes and existing legacy hashes."""
    if hashed_password.startswith("pbkdf2_sha256$"):
        try:
            _, iterations, salt_hex, digest_hex = hashed_password.split("$")
            digest = hashlib.pbkdf2_hmac(
                "sha256",
                plain_password.encode("utf-8"),
                bytes.fromhex(salt_hex),
                int(iterations),
            )
            return hmac.compare_digest(digest.hex(), digest_hex)
        except (ValueError, TypeError):
            return False

    # Compatibility with accounts created before per-password salts were used.
    legacy_salt = b"bizfiz_salt_key_987654"
    legacy_digest = hashlib.pbkdf2_hmac(
        "sha256", plain_password.encode("utf-8"), legacy_salt, 100000
    ).hex()
    return hmac.compare_digest(legacy_digest, hashed_password)

def create_access_token(data: dict) -> str:
    """Generate JWT access token with role and user identifiers."""
    to_encode = data.copy()
    expire = datetime.datetime.utcnow() + datetime.timedelta(minutes=ACCESS_TOKEN_EXPIRE_MINUTES)
    to_encode.update({"exp": expire})
    encoded_jwt = jwt.encode(to_encode, SECRET_KEY, algorithm=ALGORITHM)
    return encoded_jwt

def decode_access_token(token: str) -> dict:
    """Decode JWT token, validate expiration and signature."""
    try:
        payload = jwt.decode(
            token, SECRET_KEY, algorithms=[ALGORITHM],
            options={"require": ["exp", "sub", "role"]},
        )
        if not isinstance(payload["sub"], str) or not payload["sub"].strip():
            raise jwt.InvalidTokenError()
        return payload
    except jwt.ExpiredSignatureError:
        raise HTTPException(status_code=401, detail="Token has expired. Please login again.")
    except (jwt.InvalidTokenError, TypeError, ValueError, OverflowError):
        raise HTTPException(status_code=401, detail="Invalid authorization token.")

def get_current_user(credentials: HTTPAuthorizationCredentials = Security(security)) -> dict:
    """FastAPI dependency to extract current authenticated user."""
    if not credentials:
        raise HTTPException(status_code=401, detail="Authentication credentials required.")
    token = credentials.credentials
    payload = decode_access_token(token)
    return payload

def get_admin_user(credentials: HTTPAuthorizationCredentials = Security(security)) -> dict:
    """FastAPI dependency enforcing Bank Admin authorization."""
    payload = get_current_user(credentials)
    if payload.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Forbidden: Bank Admin access required.")
    return payload

def get_client_user(credentials: HTTPAuthorizationCredentials = Security(security)) -> dict:
    """FastAPI dependency enforcing Client / Borrower authorization."""
    payload = get_current_user(credentials)
    if payload.get("role") != "client":
        raise HTTPException(status_code=403, detail="Forbidden: Client access required.")
    return payload
