"""Verification suite for EvalOS MVP (syntax, invariants, LF/UTF-8, DOM refs, zero-leak)."""

from __future__ import annotations

import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
REQUIRED_FILES = [
    "index.html",
    "styles.css",
    "engine.js",
    "app.js",
    "README.md",
    "verify_engine.js",
    "verify_engine.py",
]

FORBIDDEN_TOKENS = [
    "51146" + "1658",
    "31710" + "2395",
    "151484" + "7714",
    "6121" + "606",
    "_mis" + "sion",
    "_sta" + "ged",
    "algo" + "v01",
    "pil" + "lar 1",
    "3-bar disp" + "lacement",
    "Zarat" + "tini",
    "ER" + "20",
    "c:\\" + "users",
    "c:/" + "users",
    "sk" + "-",
    "ghp" + "_",
    "AK" + "IA",
]


def check_files_and_line_endings() -> list[str]:
    errors: list[str] = []
    for name in REQUIRED_FILES:
        p = ROOT / name
        if not p.is_file():
            errors.append(f"Missing required file: {name}")
            continue
        raw = p.read_bytes()
        if b"\r\n" in raw:
            errors.append(f"CRLF detected in {name} (must be Unix LF)")
        try:
            text = raw.decode("utf-8")
        except UnicodeDecodeError as exc:
            errors.append(f"Invalid UTF-8 in {name}: {exc}")
            continue
        if name != "verify_engine.py":
            lower = text.lower()
            for tok in FORBIDDEN_TOKENS:
                if tok.lower() in lower:
                    errors.append(f"Forbidden token found in {name}: {tok}")
    return errors


def check_dom_references() -> list[str]:
    errors: list[str] = []
    html = (ROOT / "index.html").read_text(encoding="utf-8")
    app_js = (ROOT / "app.js").read_text(encoding="utf-8")

    for ref in ("styles.css", "engine.js", "app.js"):
        if ref not in html:
            errors.append(f"index.html missing reference to {ref}")

    html_ids = set(re.findall(r'id="([^"]+)"', html))
    app_ids = set(re.findall(r'\$\("([^"]+)"\)', app_js))
    missing = sorted(app_ids - html_ids)
    if missing:
        errors.append(f"app.js references missing HTML IDs: {missing}")

    for snippet in (
        "Sample TradingView CSV",
        "Sample MT5 CSV",
        "Copy Share Link",
        "Copy X / Reddit Summary",
    ):
        if snippet not in html:
            errors.append(f"index.html missing v1.1 UI control: {snippet}")

    readme = (ROOT / "README.md").read_text(encoding="utf-8")
    for url in (
        "https://kaloyan052.github.io/evalos/",
        "https://github.com/kaloyan052/prereg-quant",
    ):
        if url not in readme:
            errors.append(f"README.md missing required live link: {url}")
    return errors


def run_node_checks() -> list[str]:
    errors: list[str] = []
    for js_file in ("engine.js", "app.js", "verify_engine.js"):
        proc = subprocess.run(
            ["node", "--check", str(ROOT / js_file)],
            capture_output=True,
            text=True,
            check=False,
        )
        if proc.returncode != 0:
            errors.append(f"node --check {js_file} failed:\n{proc.stderr}")

    proc = subprocess.run(
        ["node", str(ROOT / "verify_engine.js")],
        capture_output=True,
        text=True,
        check=False,
    )
    print(proc.stdout.strip())
    if proc.returncode != 0:
        errors.append(f"verify_engine.js failed:\n{proc.stderr}")
    return errors


def main() -> int:
    all_errors: list[str] = []
    all_errors.extend(check_files_and_line_endings())
    all_errors.extend(check_dom_references())
    all_errors.extend(run_node_checks())

    if all_errors:
        print("VERIFICATION FAILED:")
        for err in all_errors:
            print(" -", err)
        return 1

    print(f"PASS: {len(REQUIRED_FILES)} files verified (UTF-8, LF, zero-leak, DOM refs, Node syntax + invariants)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
