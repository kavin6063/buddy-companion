# PyInstaller spec for the sidecar: one self-contained executable, `dist/buddy-server`.
# Build with `npm run sidecar:build` (scripts/build-sidecar.sh), which also names it for Tauri.
from pathlib import Path

from PyInstaller.utils.hooks import collect_submodules

here = Path(SPECPATH)  # noqa: F821 - provided by PyInstaller

# Data files the package reads relative to its own modules (migrations, the line bank, the settings defaults).
datas = [
    (str(here / "buddy/infrastructure/db/migrations"), "buddy/infrastructure/db/migrations"),
    (str(here / "buddy/domain/lines/lines.json"), "buddy/domain/lines"),
    (str(here / "buddy/domain/config/defaults.json"), "buddy/domain/config"),
]

# uvicorn picks its event loop, HTTP and WebSocket implementations by importing them by name at run time,
# which PyInstaller's static analysis can't see.
hiddenimports = collect_submodules("uvicorn") + collect_submodules("websockets")

a = Analysis(  # noqa: F821
    ["buddy_server.py"],
    pathex=[str(here)],
    datas=datas,
    hiddenimports=hiddenimports,
    excludes=["pytest", "mypy", "ruff", "tkinter"],
)
pyz = PYZ(a.pure)  # noqa: F821
exe = EXE(  # noqa: F821
    pyz,
    a.scripts,
    a.binaries,
    a.datas,
    [],
    name="buddy-server",
    console=True,
    upx=False,
)
