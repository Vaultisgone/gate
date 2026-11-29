"""Vault Auth SDK — Python 3.9+ (standard library only) v1.0.0."""

from __future__ import annotations

import json
import urllib.error
import urllib.parse
import urllib.request
from dataclasses import dataclass
from typing import Any, Optional

VERSION = "1.0.0"


@dataclass
class VaultResult:
    ok: bool
    status: int
    error: Optional[str] = None
    message: Optional[str] = None
    retry_after: Optional[str] = None
    license: Optional[dict[str, Any]] = None
    activation: Optional[dict[str, Any]] = None
    rate: Optional[dict[str, Any]] = None
    raw: Any = None


class VaultAuth:
    def __init__(
        self,
        base_url: str,
        api_key: str,
        hwid: str,
        timeout: float = 15.0,
        opener: Optional[Any] = None,
    ) -> None:
        parsed = urllib.parse.urlparse(base_url)
        local = parsed.hostname in ("localhost", "127.0.0.1", "::1")
        if parsed.scheme not in ("https", "http") or (parsed.scheme == "http" and not local):
            raise ValueError("VaultAuth: base_url must use HTTPS (HTTP is allowed only on localhost)")
        if not api_key.startswith("gt_live_"):
            raise ValueError("VaultAuth: api_key must be a gt_live_ key")
        hwid = hwid.strip()
        if not hwid or len(hwid) > 200:
            raise ValueError("VaultAuth: hwid must be 1-200 characters")
        self.base_url = base_url.rstrip("/")
        self.api_key = api_key
        self.hwid = hwid
        self.timeout = timeout if timeout > 0 else 15.0
        self._opener = opener or urllib.request.build_opener()

    def _post(self, action: str, license_key: str) -> VaultResult:
        if not license_key or not license_key.strip():
            return VaultResult(False, 0, error="missing_license", message="A license key is required.")

        request = urllib.request.Request(
            f"{self.base_url}/license/{action}",
            data=json.dumps({"key": license_key.strip(), "hwid": self.hwid}).encode("utf-8"),
            headers={
                "Content-Type": "application/json",
                "Authorization": f"Bearer {self.api_key}",
                "x-vault-sdk": f"python/{VERSION}",
            },
            method="POST",
        )

        try:
            with self._opener.open(request, timeout=self.timeout) as response:
                status = response.status
                headers = response.headers
                body = response.read().decode("utf-8", "replace")
        except urllib.error.HTTPError as exc:
            status = exc.code
            headers = exc.headers
            body = exc.read().decode("utf-8", "replace")
        except (urllib.error.URLError, TimeoutError, OSError):
            return VaultResult(False, 0, error="network_error", message="Could not reach the license server.")

        try:
            data = json.loads(body) if body else None
        except json.JSONDecodeError:
            data = None

        if not 200 <= status < 300:
            return VaultResult(
                False,
                status,
                error=(data or {}).get("error", f"http_{status}"),
                message=(data or {}).get("error", "Request failed."),
                retry_after=headers.get("Retry-After") if headers else None,
                raw=data,
            )

        data = data or {}
        return VaultResult(
            True,
            status,
            license=data.get("license"),
            activation=data.get("activation"),
            rate=data.get("rate"),
            raw=data,
        )

    def activate(self, license_key: str) -> VaultResult:
        """Bind this machine to the license, or refresh an existing binding."""
        return self._post("activate", license_key)

    def validate(self, license_key: str) -> VaultResult:
        """Heartbeat check. Call every few minutes while the app is open."""
        return self._post("validate", license_key)

    def deactivate(self, license_key: str) -> VaultResult:
        """Free this machine's slot without banning it."""
        return self._post("deactivate", license_key)
