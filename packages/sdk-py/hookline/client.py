import json
from urllib.request import Request, urlopen
from urllib.error import HTTPError
from typing import Any


class HooklineClient:
    def __init__(self, base_url: str, api_key: str):
        self.base_url = base_url.rstrip("/")
        self.api_key = api_key

    def send_message(self, application_uid: str, event_type: str, payload: Any, idempotency_key: str | None = None) -> dict[str, Any]:
        body = json.dumps({
            "application_uid": application_uid,
            "event_type": event_type,
            "payload": payload,
        }).encode("utf-8")
        headers = {
            "content-type": "application/json",
            "authorization": f"Bearer {self.api_key}",
        }
        if idempotency_key:
            headers["idempotency-key"] = idempotency_key
        req = Request(f"{self.base_url}/v1/messages", data=body, headers=headers, method="POST")
        try:
            with urlopen(req, timeout=15) as res:
                return json.loads(res.read().decode("utf-8"))
        except HTTPError as e:
            detail = e.read().decode("utf-8", errors="replace")
            raise RuntimeError(f"HTTP {e.code}: {detail}") from e
