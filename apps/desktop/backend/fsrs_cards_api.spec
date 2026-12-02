# -*- mode: python ; coding: utf-8 -*-
"""PyInstaller one-dir build for the FSRS Cards desktop backend."""

from pathlib import Path

from PyInstaller.utils.hooks import (
    collect_all,
    collect_data_files,
    collect_submodules,
)

ROOT = Path(SPECPATH).resolve().parents[2]
API_ROOT = ROOT / "apps" / "api"
KUREMO = ROOT.parent / "Kuremo"
FSRS_FULL = KUREMO / "fsrs-full"
REVISION_PLANNER = ROOT.parent / "fsrs-exam-optimizer"

MIGRATIONS = API_ROOT / "migrations"
datas = [
    (
        str(path),
        str(Path("migrations") / path.relative_to(MIGRATIONS).parent),
    )
    for path in MIGRATIONS.rglob("*")
    if path.is_file()
    and "__pycache__" not in path.parts
    and path.suffix not in {".pyc", ".pyo"}
]
datas += collect_data_files("tzdata")
# The Revision Simulator reads its shipped defaults beside the adapter module.
datas.append(
    (
        str(
            API_ROOT
            / "src"
            / "fsrs_cards_api"
            / "infrastructure"
            / "exam_optimizer"
            / "revision_simulator.json"
        ),
        "fsrs_cards_api/infrastructure/exam_optimizer",
    )
)

# Local embedding runtime. The model asset itself is downloaded beside the
# library on first use; only the native runtime and tokenizer code are bundled.
ort_datas, ort_binaries, ort_hidden = collect_all("onnxruntime")
tokenizer_datas, tokenizer_binaries, tokenizer_hidden = collect_all("tokenizers")
# Local pronunciation runtime. It reuses the bundled ONNX Runtime and ships
# its own espeak-ng bridge/data; voices are downloaded separately.
piper_datas, piper_binaries, piper_hidden = collect_all("piper")
datas += ort_datas + tokenizer_datas + piper_datas
binaries = ort_binaries + tokenizer_binaries + piper_binaries

hiddenimports = (
    collect_submodules("fsrs_cards_api")
    # Includes fsrs_core._native, the Rust scheduler/optimizer extension.
    + collect_submodules(
        "fsrs_core",
        filter=lambda name: not name.endswith("reference_engine"),
    )
    + collect_submodules("revision_planner")
    + [
        "sqlalchemy.dialects.sqlite",
        "sqlalchemy.dialects.sqlite.pysqlite",
        "uvicorn.loops.asyncio",
        "uvicorn.protocols.http.h11_impl",
        "uvicorn.lifespan.off",
        "numpy",
    ]
    + ort_hidden
    + tokenizer_hidden
    + piper_hidden
)

excludes = [
    "psycopg",
    "psycopg2",
    "pytest",
    "mypy",
    "ruff",
    "tkinter",
    "uvloop",
    "httptools",
    "watchfiles",
    "websockets",
    "pandas",
    "torch",
]

a = Analysis(
    [str(API_ROOT / "src" / "fsrs_cards_api" / "desktop.py")],
    pathex=[
        str(API_ROOT / "src"),
        str(FSRS_FULL / "src"),
        str(REVISION_PLANNER / "src"),
    ],
    binaries=binaries,
    datas=datas,
    hiddenimports=hiddenimports,
    hookspath=[],
    hooksconfig={},
    runtime_hooks=[],
    excludes=excludes,
    noarchive=False,
)
pyz = PYZ(a.pure)

exe = EXE(
    pyz,
    a.scripts,
    [],
    exclude_binaries=True,
    name="fsrs-cards-api",
    debug=False,
    bootloader_ignore_signals=False,
    strip=False,
    upx=False,
    console=True,
    disable_windowed_traceback=False,
    argv_emulation=False,
    target_arch=None,
    codesign_identity=None,
    entitlements_file=None,
)
coll = COLLECT(
    exe,
    a.binaries,
    a.datas,
    strip=False,
    upx=False,
    upx_exclude=[],
    name="fsrs-cards-api",
)
