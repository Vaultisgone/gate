# Vault CLI / agent access

Vault gives a developer a **delegated token** instead of sharing their Discord login or password.

1. Sign in to the console as a developer.
2. Open **Development → Agent access**.
3. Create a token, choose scopes and expiry, copy it once.
4. Give that token to the CLI or agent.

Tokens are hashed with SHA-256, scoped, expiring and revocable. Every action is logged as an agent request.

## Install

```bash
curl -L https://vault-studio-tau.vercel.app/sdk/cli/vault.mjs -o vault.mjs
node vault.mjs login --token vt_agent_…
```

The token is stored in `~/.vault/config.json` with restricted permissions. `VAULT_AGENT_TOKEN` overrides it.

## Commands

```bash
node vault.mjs apps list
node vault.mjs apps create "Fortnite external"

node vault.mjs licenses list
node vault.mjs licenses list --app APP_ID
node vault.mjs licenses issue --app APP_ID --email buyer@example.com --days 30 --devices 1
node vault.mjs licenses revoke LICENSE_ID
node vault.mjs licenses restore LICENSE_ID
node vault.mjs licenses reset LICENSE_ID
node vault.mjs licenses reset LICENSE_ID --hwid DEVICE

node vault.mjs blocks list
node vault.mjs blocks add --app APP_ID --hwid DEVICE --reason "chargeback"
node vault.mjs blocks add --app APP_ID --ip 203.0.113.9 --reason "abuse"
node vault.mjs blocks remove BLOCK_ID

node vault.mjs sdk pull --dir vendor
```

Add `--json` anywhere for machine-readable output:

```bash
node vault.mjs licenses list --json
```

## Scopes

| Scope | Allows |
|---|---|
| `apps:read` | list apps |
| `apps:write` | create apps |
| `licenses:read` | list licenses |
| `licenses:write` | issue, revoke, restore, reset |
| `blocks:read` | list blocks |
| `blocks:write` | add and remove blocks |

An agent can never exceed its token scopes. Revoke the token in **Agent access** to stop it immediately.

## Agent pattern

```bash
vault apps list --json
vault licenses list --json
vault licenses issue --app "$APP_ID" --email "$EMAIL" --days 30 --json
```

The CLI prints JSON and exits non-zero on errors. That is enough for an AI agent to call it as a tool.

## Build protection

The bundle also ships `mcp/protect`, a local MCP for Themida and VMProtect:

```text
protect("themida", "build/app.exe", "release/app.packed.exe")
protect("vmprotect", "build/app.exe", "release/app.packed.exe", marker="license_check")
verify("build/app.exe", "release/app.packed.exe")
```

It runs the vendor command line and checks the packed binary still behaves. Setup: [mcp/protect/README.md](mcp/protect/README.md).

## Security

- Do not put a human password in an agent config.
- Do not commit `~/.vault/config.json`.
- Use the smallest scope and shortest expiry that works.
- Revoke unused tokens.
- A token can issue real licenses; treat it like a developer credential.
