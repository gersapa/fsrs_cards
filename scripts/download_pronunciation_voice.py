"""Download a pinned local pronunciation voice for FSRS Cards.

The application makes no network calls at runtime. Run this script once to put
a voice in the desktop models folder (or pass ``--dest``), then choose it in
Settings > Study > Pronunciation.

Only English (LibriTTS-R, CC BY 4.0) is pinned for the first slice. The archive
and model are verified by SHA-256; the voice's own license and attribution are
written to ``voice.json``.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import platform
import shutil
import sys
import tarfile
import tempfile
import urllib.request
from pathlib import Path

APP_ID = "app.fsrscards.workbench"
VOICES: dict[str, dict[str, str | int]] = {
    "en_US-libritts_r-medium": {
        "url": (
            "https://github.com/k2-fsa/sherpa-onnx/releases/download/"
            "tts-models/vits-piper-en_US-libritts_r-medium.tar.bz2"
        ),
        "archive_sha256": (
            "10dc268f3e371696d721486123e2705a9fc1faa113491979fde4d88dba1f1b1c"
        ),
        "archive_root": "vits-piper-en_US-libritts_r-medium",
        "name": "English (LibriTTS-R, medium)",
        "language": "en",
        "sample_rate": 22050,
        "speaker": 300,
        "license": "CC BY 4.0",
        "license_url": "https://creativecommons.org/licenses/by/4.0/",
        "attribution": (
            "Piper voice fine-tuned on LibriTTS-R (OpenSLR 141), "
            "CC BY 4.0. Piper is MIT-licensed; its espeak-ng bridge is "
            "GPL-3.0."
        ),
        "piper_version": "1.8.0",
    }
}
DEFAULT_VOICE = "en_US-libritts_r-medium"


def default_destination() -> Path:
    system = platform.system()
    if system == "Windows":
        base = os.environ.get("LOCALAPPDATA")
        root = Path(base) if base else Path.home() / "AppData" / "Local"
    elif system == "Darwin":
        root = Path.home() / "Library" / "Application Support"
    else:
        base = os.environ.get("XDG_DATA_HOME")
        root = Path(base) if base else Path.home() / ".local" / "share"
    return root / APP_ID / "models" / "pronunciation"


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def safe_extract(archive: Path, destination: Path) -> None:
    with tarfile.open(archive, "r:bz2") as tar:
        for member in tar.getmembers():
            member_path = Path(member.name)
            if member_path.is_absolute() or ".." in member_path.parts:
                raise SystemExit(f"Refusing unsafe archive member: {member.name}")
        tar.extractall(destination)


def download(url: str, target: Path) -> None:
    print(f"Downloading {url}")
    request = urllib.request.Request(
        url,
        headers={"User-Agent": "fsrs-cards-pronunciation-setup/1"},
    )
    with urllib.request.urlopen(request, timeout=120) as response:
        length = response.headers.get("Content-Length")
        total = int(length) if length else 0
        received = 0
        with target.open("wb") as handle:
            while True:
                chunk = response.read(1024 * 1024)
                if not chunk:
                    break
                handle.write(chunk)
                received += len(chunk)
                if total:
                    print(
                        f"\r  {received * 100 // total:3d}% "
                        f"({received // (1024 * 1024)} / {total // (1024 * 1024)} MB)",
                        end="",
                        flush=True,
                    )
        print()


def install(voice_id: str, destination: Path, *, force: bool) -> Path:
    voice = VOICES[voice_id]
    target = destination / voice_id
    if target.exists() and not force:
        raise SystemExit(
            f"{target} already exists. Pass --force to replace it."
        )

    with tempfile.TemporaryDirectory(prefix="fsrs-voice-") as temp:
        temp_dir = Path(temp)
        archive = temp_dir / "voice.tar.bz2"
        download(str(voice["url"]), archive)

        digest = sha256_file(archive)
        expected = str(voice["archive_sha256"])
        if digest != expected:
            raise SystemExit(
                f"Checksum mismatch: expected {expected}, got {digest}."
            )
        print("Archive checksum verified.")

        extracted = temp_dir / "extracted"
        extracted.mkdir()
        safe_extract(archive, extracted)
        source = extracted / str(voice["archive_root"])
        if not source.is_dir():
            raise SystemExit("The archive did not contain the expected voice.")

        model = next(source.glob("*.onnx"), None)
        if (
            model is None
            or not (source / "tokens.txt").is_file()
            or not (source / "espeak-ng-data").is_dir()
        ):
            raise SystemExit("The voice is missing its model or espeak data.")

        staging = destination / f".{voice_id}.installing"
        if staging.exists():
            shutil.rmtree(staging)
        staging.parent.mkdir(parents=True, exist_ok=True)
        shutil.copytree(source, staging)
        manifest = {
            "id": voice_id,
            "name": voice["name"],
            "language": voice["language"],
            "sample_rate": voice["sample_rate"],
            "speaker": voice["speaker"],
            "engine": "piper",
            "version": sha256_file(staging / model.name),
            "license": voice["license"],
            "license_url": voice["license_url"],
            "attribution": voice["attribution"],
            "source_url": voice["url"],
            "piper_tts_version": voice["piper_version"],
        }
        (staging / "voice.json").write_text(
            json.dumps(manifest, indent=2),
            encoding="utf-8",
        )
        if target.exists():
            shutil.rmtree(target)
        staging.rename(target)
    return target


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--voice",
        default=DEFAULT_VOICE,
        choices=sorted(VOICES),
        help="Pinned voice to install.",
    )
    parser.add_argument(
        "--dest",
        type=Path,
        default=None,
        help="Models folder (defaults to the desktop app data folder).",
    )
    parser.add_argument(
        "--list",
        action="store_true",
        help="List pinned voices and the default destination.",
    )
    parser.add_argument(
        "--accept-license",
        action="store_true",
        help="Confirm that you accept the voice's license.",
    )
    parser.add_argument(
        "--force",
        action="store_true",
        help="Replace an already installed voice.",
    )
    args = parser.parse_args(argv)

    destination = (args.dest or default_destination()).expanduser()
    if args.list:
        for voice_id, voice in sorted(VOICES.items()):
            print(
                f"{voice_id}: {voice['name']} - {voice['license']} - "
                f"{voice['url']}"
            )
        print(f"Default destination: {destination}")
        return 0

    voice = VOICES[args.voice]
    if not args.accept_license:
        print(f"Voice: {voice['name']}")
        print(f"License: {voice['license']} - {voice['license_url']}")
        print(f"Attribution: {voice['attribution']}")
        raise SystemExit("Re-run with --accept-license to install.")

    target = install(args.voice, destination, force=args.force)
    print(f"Installed {args.voice} at {target}")
    print(
        "Start or restart FSRS Cards, then enable Pronunciation in "
        "Settings > Study."
    )
    print(
        "For a dev server, set FSRS_PRONUNCIATION_MODEL_DIR to the parent "
        "folder above."
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
