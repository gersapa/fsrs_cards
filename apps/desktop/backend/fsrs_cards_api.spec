# -*- mode: python ; coding: utf-8 -*-
"""PyInstaller one-dir build for the FSRS Cards desktop backend."""

from pathlib import Path

from PyInstaller.utils.hooks import collect_data_files, collect_submodules

ROOT = Path(SPECPATH).resolve().parents[2]
API_ROOT = ROOT / "apps" / "api"
KUREMO = ROOT.parent / "Kuremo"
FSRS_CORE = KUREMO / "fsrs-core"
EXAM_REVISION = KUREMO / "exam_revision"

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

hiddenimports = (
    collect_submodules("fsrs_cards_api")
    + collect_submodules("fsrs_core")
    + collect_submodules("exam_revision")
    + [
        "fsrs_rs_python",
        "sqlalchemy.dialects.sqlite",
        "sqlalchemy.dialects.sqlite.pysqlite",
        "uvicorn.loops.asyncio",
        "uvicorn.protocols.http.h11_impl",
        "uvicorn.lifespan.off",
    ]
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
        str(FSRS_CORE / "src"),
        str(EXAM_REVISION / "src"),
    ],
    binaries=[],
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
