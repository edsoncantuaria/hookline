import base64
import hmac
import hashlib
import time
from typing import Sequence


def _parse_secret(secret: str) -> bytes:
    raw = secret[len("whsec_"):] if secret.startswith("whsec_") else secret
    return base64.b64decode(raw)


def sign_webhook(secret: str, msg_id: str, timestamp: int, payload: str) -> str:
    key = _parse_secret(secret)
    content = f"{msg_id}.{timestamp}.{payload}".encode("utf-8")
    sig = base64.b64encode(hmac.new(key, content, hashlib.sha256).digest()).decode("utf-8")
    return f"v1,{sig}"


def verify_webhook_signature(
    secrets: Sequence[str],
    msg_id: str,
    timestamp: int,
    payload: str,
    signature_header: str,
    tolerance_seconds: int = 300,
    now_seconds: int | None = None,
) -> bool:
    now = int(time.time()) if now_seconds is None else now_seconds
    if not isinstance(timestamp, int):
        return False
    if abs(now - timestamp) > tolerance_seconds:
        return False
    candidates = []
    for part in signature_header.split(" "):
        part = part.strip()
        if not part:
            continue
        if "," in part:
            version, sig = part.split(",", 1)
        else:
            continue
        if version == "v1" and sig:
            candidates.append(sig)
    if not candidates:
        return False
    content = f"{msg_id}.{timestamp}.{payload}".encode("utf-8")
    for secret in secrets:
        try:
            key = _parse_secret(secret)
        except Exception:
            continue
        expected = base64.b64encode(hmac.new(key, content, hashlib.sha256).digest()).decode("utf-8")
        for cand in candidates:
            if hmac.compare_digest(expected, cand):
                return True
    return False


def build_webhook_headers(secret: str, msg_id: str, timestamp: int, payload: str) -> dict[str, str]:
    return {
        "webhook-id": msg_id,
        "webhook-timestamp": str(timestamp),
        "webhook-signature": sign_webhook(secret, msg_id, timestamp, payload),
        "content-type": "application/json",
    }
