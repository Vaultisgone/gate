// Vault Auth SDK — JavaScript (browser + Node 18+)
// v1.0.0 · wraps the Vault license API. No dependencies.
const VERSION = "1.0.0";

function configError(message) {
  throw new TypeError(`VaultAuth: ${message}`);
}

export class VaultAuth {
  constructor({ baseUrl, apiKey, hwid, timeoutMs = 15000, fetchImpl = fetch } = {}) {
    if (typeof baseUrl !== "string" || !baseUrl) configError("baseUrl is required");
    let parsed;
    try {
      parsed = new URL(baseUrl);
    } catch {
      configError("baseUrl is not a valid URL");
    }
    const local = ["localhost", "127.0.0.1", "[::1]"].includes(parsed.hostname);
    if (parsed.protocol !== "https:" && !(parsed.protocol === "http:" && local)) {
      configError("baseUrl must use HTTPS (HTTP is allowed only on localhost)");
    }
    if (typeof apiKey !== "string" || !apiKey.startsWith("gt_live_")) configError("apiKey must be a gt_live_ key");
    if (typeof hwid !== "string" || !hwid.trim() || hwid.length > 200) configError("hwid must be 1–200 characters");
    if (typeof fetchImpl !== "function") configError("fetchImpl must be a function");

    this.baseUrl = baseUrl.replace(/\/+$/, "");
    this.apiKey = apiKey;
    this.hwid = hwid.trim();
    this.timeoutMs = Number.isFinite(timeoutMs) && timeoutMs > 0 ? timeoutMs : 15000;
    this.fetchImpl = fetchImpl;
  }

  async _post(action, licenseKey) {
    if (typeof licenseKey !== "string" || !licenseKey.trim()) {
      return { ok: false, status: 0, error: "missing_license", message: "A license key is required.", retryAfter: null, raw: null };
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const response = await this.fetchImpl(`${this.baseUrl}/license/${action}`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${this.apiKey}`,
          "x-vault-sdk": `js/${VERSION}`,
        },
        body: JSON.stringify({ key: licenseKey.trim(), hwid: this.hwid }),
        signal: controller.signal,
      });

      let data = null;
      try {
        data = await response.json();
      } catch {
        /* non-JSON error body */
      }

      if (!response.ok) {
        return {
          ok: false,
          status: response.status,
          error: data?.error ?? `http_${response.status}`,
          message: data?.error ?? response.statusText ?? "Request failed.",
          retryAfter: response.headers?.get?.("retry-after") ?? null,
          raw: data,
        };
      }

      const source = data?.license ?? null;
      const license = source ? {
        plan: source.plan,
        email: source.email,
        maxActivations: source.max_activations,
        expiresAt: source.expires_at,
      } : null;

      return {
        ok: true,
        status: response.status,
        license,
        activation: data?.activation ?? null,
        rate: data?.rate ?? null,
        raw: data,
      };
    } catch (error) {
      const timeout = error?.name === "AbortError";
      return {
        ok: false,
        status: 0,
        error: timeout ? "timeout" : "network_error",
        message: timeout ? "The license server timed out." : "Could not reach the license server.",
        retryAfter: null,
        raw: null,
      };
    } finally {
      clearTimeout(timer);
    }
  }

  /** Bind this machine to the license, or refresh an existing binding. */
  activate(licenseKey) {
    return this._post("activate", licenseKey);
  }

  /** Heartbeat check. Call every few minutes while the app is open. */
  validate(licenseKey) {
    return this._post("validate", licenseKey);
  }

  /** Free this machine's slot without banning it. */
  deactivate(licenseKey) {
    return this._post("deactivate", licenseKey);
  }
}

export { VERSION };
