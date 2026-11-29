# Vault protect MCP

Local MCP server that lets an agent run a real packer on a compiled binary and prove the output still works. It wraps the vendor command line; it never downloads or redistributes Themida or VMProtect.

## Requirements

- Python 3.10+
- `pip install mcp pefile`
- A local Themida or VMProtect install
- A build that already contains the matching SDK markers (`VM_START`/`VM_END` or `VMProtectBegin`/`VMProtectEnd`)

## Run

```bash
python server.py
```

Environment overrides:

| Variable | Meaning |
|---|---|
| `THEMIDA_EXE` | full path to `Themida64.exe` |
| `THEMIDA_HOME` | Themida install folder |
| `THEMIDA_PROJECT` | `.tmd` project used as the base |
| `VMPROTECT_CON` | full path to `VMProtect_Con.exe` |
| `VMPROTECT_HOME` | VMProtect install folder |

Without overrides the server looks in `~/Downloads` for `Themida*/Themida64.exe` and any nested `VMProtect_Con.exe`.

## Tools

### `detect_engines`

Returns the local executables, version, Authenticode signer, and whether the default Themida project exists.

### `protect`

```json
{
  "engine": "themida",
  "input_path": "build/app.exe",
  "output_path": "release/app.packed.exe"
}
```

```json
{
  "engine": "vmprotect",
  "input_path": "build/app.exe",
  "output_path": "release/app.packed.exe",
  "marker": "license_check"
}
```

Themida uses `projects/themida-base.tmd` plus `/inputfile` and `/outputfile` overrides, so one project works for every build. VMProtect generates a `.vmp` project for the named marker.

### `verify`

Runs the original and packed executables with a good and a bad argument, compares exit codes and stdout, reports PE sections, size ratio, SHA-256, and whether marker strings survived.

## OpenCode config

```json
"vault-protect": {
  "type": "local",
  "command": [
    "C:\\Users\\HV\\AppData\\Local\\Programs\\Python\\Python312\\python.exe",
    "C:\\Users\\HV\\wall\\sdk\\mcp\\protect\\server.py"
  ],
  "cwd": "C:\\Users\\HV\\wall\\sdk\\mcp\\protect",
  "environment": { "PYTHONIOENCODING": "utf-8" }
}
```

## Known failures

- **`Protection Macros: 0` in Themida file information.** The binary was compiled without `ThemidaSDK.h` on the include path, so `VM_START`/`VM_END` became no-ops. Rebuild with `/I "<Themida>\ThemidaSDK\Include\C"`.
- **VMProtect finishes but the marker is not virtualized.** The `marker` value does not match the string passed to `VMProtectBegin()`. Marker names are case-sensitive.
- **Themida exits 4.** The macros compiled but the packer rejected the marker layout; check that both `VM_START` and `VM_END` are present in the same function and rebuild Release.
- **Signer is not Oreans Technologies.** The local Themida is a repack, not a vendor build. The MCP reports the signer from `detect_engines`; do not ship builds produced by an unverified packer.

## Test target

The demo used during development:

```text
141,312 bytes original
Themida:   3,815,872 bytes, ratio 27.0, exit codes 0 / 2 preserved
VMProtect: 2,657,280 bytes, ratio 18.8, exit codes 0 / 2 preserved
```
