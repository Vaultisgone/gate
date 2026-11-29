"""Vault protect MCP - wraps local Themida and VMProtect installers.

The packer binaries are never bundled or downloaded. The server finds a local
licensed install, runs its command line, and verifies the output actually runs.
"""
from __future__ import annotations

import hashlib
import os
import re
import subprocess
import tempfile
import xml.sax.saxutils as xml_escape
from pathlib import Path

from mcp.server.fastmcp import FastMCP

mcp = FastMCP("vault-protect")

HERE = Path(__file__).resolve().parent
DEFAULT_PROJECT = HERE / "projects" / "themida-base.tmd"
DOWNLOADS = Path.home() / "Downloads"


def _first(paths: list[Path]) -> Path | None:
    for path in paths:
        if path.is_file():
            return path
    return None


def _themida_exe() -> Path | None:
    env = os.environ.get("THEMIDA_EXE")
    if env and Path(env).is_file():
        return Path(env)
    home = os.environ.get("THEMIDA_HOME")
    if home:
        candidate = Path(home) / "Themida64.exe"
        if candidate.is_file():
            return candidate
    return _first(sorted(DOWNLOADS.glob("Themida*/Themida64.exe"), reverse=True))


def _themida_project(project: str | None) -> Path:
    if project:
        return Path(project).expanduser().resolve()
    env = os.environ.get("THEMIDA_PROJECT")
    if env:
        return Path(env).expanduser().resolve()
    return DEFAULT_PROJECT


def _vmprotect_con() -> Path | None:
    env = os.environ.get("VMPROTECT_CON")
    if env and Path(env).is_file():
        return Path(env)
    home = os.environ.get("VMPROTECT_HOME")
    if home:
        candidate = Path(home) / "VMProtect_Con.exe"
        if candidate.is_file():
            return candidate
    direct = _first(sorted(DOWNLOADS.glob("VMProtect*/VMProtect_Con.exe"), reverse=True))
    if direct:
        return direct
    nested: list[Path] = []
    for folder in DOWNLOADS.iterdir():
        if not folder.is_dir():
            continue
        nested.extend(folder.glob("*/VMProtect_Con.exe"))
        nested.extend(folder.glob("*/*/VMProtect_Con.exe"))
    return _first(sorted(nested, reverse=True))


def _sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for block in iter(lambda: handle.read(1 << 20), b""):
            digest.update(block)
    return digest.hexdigest()


def _signature(path: Path) -> dict:
    script = (
        "$f=Get-Item -LiteralPath $env:VAULT_SIGN_TARGET; "
        "$v=$f.VersionInfo; $s=Get-AuthenticodeSignature -LiteralPath $f.FullName; "
        "Write-Output ($v.FileVersion + '|' + $s.Status + '|' + $s.SignerCertificate.Subject)"
    )
    env = dict(os.environ, VAULT_SIGN_TARGET=str(path))
    try:
        result = subprocess.run(
            ["powershell", "-NoProfile", "-NonInteractive", "-Command", script],
            capture_output=True,
            text=True,
            timeout=30,
            env=env,
        )
        parts = (result.stdout or "").strip().split("|", 2)
        return {
            "version": parts[0] if parts else "",
            "signature": parts[1] if len(parts) > 1 else "Unknown",
            "signer": parts[2] if len(parts) > 2 else "",
        }
    except Exception as error:  # signature metadata is advisory
        return {"version": "", "signature": "Unavailable", "signer": str(error)}


def _run(command: list[str], timeout: int) -> dict:
    try:
        result = subprocess.run(
            command,
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=timeout,
        )
        output = (result.stdout or "") + (result.stderr or "")
        return {
            "exit_code": result.returncode,
            "log_tail": output.strip().splitlines()[-30:],
        }
    except subprocess.TimeoutExpired:
        return {"exit_code": -1, "log_tail": [f"timeout after {timeout}s"]}


def _vmprotect_project(input_path: Path, output_path: Path, marker: str | None) -> str:
    procedures = ""
    if marker:
        escaped = xml_escape.escape(f'VMProtectMarker "{marker}"', {'"': "&quot;"})
        procedures = (
            "<Procedures>"
            f'<Procedure MapAddress="{escaped}" IncludedInCompilation="true" '
            'Options="1" CompilationType="0"/>'
            "</Procedures>"
        )
    else:
        procedures = "<Procedures/>"
    return f"""<?xml version="1.0" encoding="UTF-8"?>
<Document>
\t<Protection InputFileName="{xml_escape.escape(str(input_path))}" Options="32768" CheckKernelDebugger="false" CompressionMode="0" VMCodeSectionName=".vmp" VMExecutorCount="1" LicenseDataFileName="" OutputFileName="{xml_escape.escape(str(output_path))}" WaterMarkName="" RunParameters="">
\t\t<Folders/>
\t\t{procedures}
\t</Protection>
\t<DLLBox/>
\t<Script IncludedInCompilation="true"></Script>
</Document>
"""


def _sections(path: Path) -> list[str]:
    try:
        import pefile  # type: ignore

        pe = pefile.PE(str(path), fast_load=True)
        return [section.Name.rstrip(b"\x00").decode("ascii", "ignore") for section in pe.sections]
    except Exception:
        return []


@mcp.tool()
def detect_engines() -> dict:
    """Find local Themida and VMProtect installs and report their signer and version."""
    themida = _themida_exe()
    vmprotect = _vmprotect_con()
    project = _themida_project(None)
    report: dict = {
        "themida": {"found": False},
        "vmprotect": {"found": False},
    }
    if themida:
        report["themida"] = {
            "found": True,
            "exe": str(themida),
            "project": str(project),
            "project_exists": project.is_file(),
            **_signature(themida),
        }
    if vmprotect:
        banner = _run([str(vmprotect)], 20)
        first = banner["log_tail"][0] if banner["log_tail"] else ""
        match = re.search(r"v\s*([\d.]+).*?build\s*(\d+)", first)
        report["vmprotect"] = {
            "found": True,
            "exe": str(vmprotect),
            "version": f"{match.group(1)} build {match.group(2)}" if match else "",
            "registration": banner["log_tail"][1] if len(banner["log_tail"]) > 1 else "",
            **_signature(vmprotect),
        }
    report["ok"] = bool(themida or vmprotect)
    return report


@mcp.tool()
def protect(
    engine: str,
    input_path: str,
    output_path: str,
    project: str | None = None,
    marker: str = "license_check",
    timeout_seconds: int = 300,
) -> dict:
    """Protect a compiled executable with Themida or VMProtect.

    engine: "themida" or "vmprotect". The executable must already contain the
    matching SDK markers. Themida uses a local .tmd project plus input/output
    overrides. VMProtect gets a generated .vmp project for the named marker.
    """
    engine = engine.strip().lower()
    source = Path(input_path).expanduser().resolve()
    target = Path(output_path).expanduser().resolve()

    if engine not in {"themida", "vmprotect"}:
        return {"ok": False, "error": "engine must be themida or vmprotect"}
    if not source.is_file():
        return {"ok": False, "error": f"input not found: {source}"}
    if source.suffix.lower() != ".exe":
        return {"ok": False, "error": "input must be a .exe"}
    if source == target:
        return {"ok": False, "error": "output must differ from input"}
    target.parent.mkdir(parents=True, exist_ok=True)

    before = source.stat().st_size
    started = __import__("time").time()

    if engine == "themida":
        exe = _themida_exe()
        if not exe:
            return {"ok": False, "error": "Themida64.exe not found; set THEMIDA_EXE"}
        project_file = _themida_project(project)
        if not project_file.is_file():
            return {"ok": False, "error": f"Themida project not found: {project_file}"}
        command = [
            str(exe),
            "/protect",
            str(project_file),
            "/inputfile",
            str(source),
            "/outputfile",
            str(target),
            "/shareconsole",
        ]
    else:
        con = _vmprotect_con()
        if not con:
            return {"ok": False, "error": "VMProtect_Con.exe not found; set VMPROTECT_CON"}
        project_file = Path(project).expanduser().resolve() if project else None
        temp_project: Path | None = None
        if project_file is None:
            handle = tempfile.NamedTemporaryFile(
                "w", suffix=".vmp", delete=False, encoding="utf-8"
            )
            handle.write(_vmprotect_project(source, target, marker or None))
            handle.close()
            temp_project = Path(handle.name)
            project_file = temp_project
        command = [
            str(con),
            str(source),
            str(target),
            "-pf",
            str(project_file),
        ]

    run = _run(command, max(30, timeout_seconds))
    elapsed = round(__import__("time").time() - started, 1)
    if engine == "vmprotect" and "temp_project" in locals() and temp_project:
        temp_project.unlink(missing_ok=True)

    after = target.stat().st_size if target.is_file() else 0
    ok = run["exit_code"] == 0 and after > 0
    return {
        "ok": ok,
        "engine": engine,
        "exit_code": run["exit_code"],
        "input": str(source),
        "output": str(target),
        "project": str(project_file) if project_file else None,
        "size_before": before,
        "size_after": after,
        "ratio": round(after / before, 2) if before else 0,
        "sha256": _sha256(target) if target.is_file() else "",
        "elapsed_seconds": elapsed,
        "log_tail": run["log_tail"],
    }


@mcp.tool()
def verify(
    input_path: str,
    packed_path: str,
    good_args: list[str] | None = None,
    bad_args: list[str] | None = None,
    hidden_strings: list[str] | None = None,
) -> dict:
    """Run original and packed executables and compare behavior, size and strings."""
    source = Path(input_path).expanduser().resolve()
    packed = Path(packed_path).expanduser().resolve()
    if not source.is_file() or not packed.is_file():
        return {"ok": False, "error": "input or packed file missing"}

    good = good_args or ["VAULT-DEMO-2026"]
    bad = bad_args or ["WRONG-KEY"]

    def launch(path: Path, args: list[str]) -> dict:
        try:
            result = subprocess.run(
                [str(path), *args], capture_output=True, text=True, timeout=60
            )
            return {
                "exit_code": result.returncode,
                "stdout": result.stdout.strip().splitlines(),
                "stderr": result.stderr.strip().splitlines(),
            }
        except Exception as error:
            return {"exit_code": None, "stdout": [], "stderr": [str(error)]}

    original_good = launch(source, good)
    packed_good = launch(packed, good)
    original_bad = launch(source, bad)
    packed_bad = launch(packed, bad)

    data = packed.read_bytes()
    strings = {}
    for text in hidden_strings or []:
        strings[text] = data.count(text.encode("utf-8"))

    behavior_ok = (
        original_good["exit_code"] == packed_good["exit_code"]
        and original_bad["exit_code"] == packed_bad["exit_code"]
        and original_good["stdout"] == packed_good["stdout"]
    )
    return {
        "ok": behavior_ok,
        "behavior_matches": behavior_ok,
        "original": {"good": original_good, "bad": original_bad},
        "packed": {"good": packed_good, "bad": packed_bad},
        "size_before": source.stat().st_size,
        "size_after": packed.stat().st_size,
        "ratio": round(packed.stat().st_size / source.stat().st_size, 2),
        "sections": _sections(packed),
        "string_hits": strings,
        "sha256": _sha256(packed),
    }


if __name__ == "__main__":
    mcp.run()
