import json
import unittest
from vault_auth import VaultAuth, VERSION


class FakeResponse:
    def __init__(self, status, payload, headers=None):
        self.status = status
        self.headers = headers or {}
        self._body = json.dumps(payload).encode()

    def read(self):
        return self._body

    def __enter__(self):
        return self

    def __exit__(self, *args):
        return False


class FakeOpener:
    def __init__(self, response):
        self.response = response
        self.request = None

    def open(self, request, timeout):
        self.request = request
        return self.response


class VaultAuthTests(unittest.TestCase):
    def test_version_and_config(self):
        self.assertEqual(VERSION, "1.0.0")
        with self.assertRaises(ValueError):
            VaultAuth("http://example.com/api", "gt_live_x", "machine")
        with self.assertRaises(ValueError):
            VaultAuth("https://example.com/api", "bad", "machine")
        with self.assertRaises(ValueError):
            VaultAuth("https://example.com/api", "gt_live_x", "")

    def test_activate(self):
        opener = FakeOpener(FakeResponse(200, {
            "ok": True,
            "license": {"plan": "pro", "max_activations": 2, "expires_at": "2027-01-01T00:00:00Z"},
            "activation": {"hwid": "machine"},
        }))
        auth = VaultAuth("https://example.com/api/", "gt_live_x", "machine", opener=opener)
        result = auth.activate("GT-TEST")
        self.assertTrue(result.ok)
        self.assertEqual(result.license["plan"], "pro")
        self.assertTrue(opener.request.full_url.endswith("/license/activate"))
        self.assertEqual(opener.request.headers.get("Authorization"), "Bearer gt_live_x")
        self.assertEqual(opener.request.headers.get("X-vault-sdk"), "python/1.0.0")
        self.assertEqual(json.loads(opener.request.data), {"key": "GT-TEST", "hwid": "machine"})

    def test_error(self):
        opener = FakeOpener(FakeResponse(429, {"ok": False, "error": "rate_limited"}, {"Retry-After": "60"}))
        auth = VaultAuth("https://example.com/api", "gt_live_x", "machine", opener=opener)
        result = auth.validate("GT-TEST")
        self.assertFalse(result.ok)
        self.assertEqual(result.status, 429)
        self.assertEqual(result.error, "rate_limited")
        self.assertEqual(result.retry_after, "60")

    def test_missing_license(self):
        auth = VaultAuth("https://example.com/api", "gt_live_x", "machine")
        result = auth.deactivate("")
        self.assertFalse(result.ok)
        self.assertEqual(result.error, "missing_license")


if __name__ == "__main__":
    unittest.main()
