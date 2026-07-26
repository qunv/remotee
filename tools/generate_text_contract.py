#!/usr/bin/env python3
from __future__ import annotations

import json
import subprocess
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parents[1]
SPEC = PROJECT_ROOT / "internal/files/text_contract.json"
OUTPUT = PROJECT_ROOT / "internal/files/text_contract_generated.go"


def go_quote(value: str) -> str:
    return "`" + value.replace("`", "") + "`"


def emit_map(lines: list[str], name: str, values: list[str]) -> None:
    lines.append(f"var {name} = map[string]struct{{}}{{")
    for value in values:
        lines.append(f"\t{go_quote(value)}: {{}},")
    lines.extend(["}", ""])


def emit_slice(lines: list[str], name: str, values: list[str]) -> None:
    lines.append(f"var {name} = []string{{")
    for value in values:
        lines.append(f"\t{go_quote(value)},")
    lines.extend(["}", ""])


def main() -> None:
    with SPEC.open(encoding="utf-8") as source:
        spec = json.load(source)

    lines = [
        "// Code generated from internal/files/text_contract.json; DO NOT EDIT.",
        "package files",
        "",
    ]
    emit_map(lines, "legacyEditableTextExtensions", spec["editableExtensions"])
    emit_map(lines, "legacyEditableTextNames", spec["editableNames"])
    emit_slice(lines, "legacyTextGetResponseKeys", spec["getResponseKeys"])
    emit_slice(lines, "legacyTextPutResponseKeys", spec["putResponseKeys"])

    OUTPUT.write_text("\n".join(lines), encoding="utf-8")
    subprocess.run(["gofmt", "-w", str(OUTPUT)], check=True)


if __name__ == "__main__":
    main()
