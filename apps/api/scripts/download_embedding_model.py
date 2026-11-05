"""Download the local multilingual embedding model used by semantic retrieval.

The model is stored beside the library, never committed, and verified by
SHA-256. Run from ``apps/api``:

    uv run python scripts/download_embedding_model.py

For a desktop library, pass its directory:

    uv run python scripts/download_embedding_model.py --dest <library-dir>/models/paraphrase-multilingual-MiniLM-L12-v2
"""

from __future__ import annotations

import argparse
import hashlib
import sys
import urllib.request
from pathlib import Path

MODEL_ID = "paraphrase-multilingual-MiniLM-L12-v2"
BASE_URL = (
    "https://huggingface.co/sentence-transformers/"
    "paraphrase-multilingual-MiniLM-L12-v2/resolve/main"
)
FILES = {
    "model.onnx": (
        f"{BASE_URL}/onnx/model.onnx",
        "10f7a088420252b26caf819236ca2c9d2987afd0fc06fec7553b542a5655a05a",
        470_301_610,
    ),
    "tokenizer.json": (
        f"{BASE_URL}/tokenizer.json",
        "2c3387be76557bd40970cec13153b3bbf80407865484b209e655e5e4729076b8",
        9_081_518,
    ),
}
PROGRESS_STEP = 50 * 1024 * 1024


def _sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def _download(url: str, target: Path) -> None:
    request = urllib.request.Request(
        url,
        headers={"User-Agent": "fsrs-cards-model-downloader"},
    )
    downloaded = 0
    next_report = PROGRESS_STEP
    with urllib.request.urlopen(request, timeout=120) as response:
        with target.open("wb") as handle:
            while chunk := response.read(1024 * 1024):
                handle.write(chunk)
                downloaded += len(chunk)
                if downloaded >= next_report:
                    total = response.length
                    total_text = (
                        f" of {total // (1024 * 1024)} MB" if total else ""
                    )
                    print(
                        f"  {downloaded // (1024 * 1024)} MB{total_text}",
                        flush=True,
                    )
                    next_report += PROGRESS_STEP


def download(dest: Path) -> None:
    dest.mkdir(parents=True, exist_ok=True)
    for name, (url, expected, expected_size) in FILES.items():
        target = dest / name
        if target.is_file() and _sha256(target) == expected:
            print(f"{name}: already present")
            continue
        print(f"{name}: downloading…", flush=True)
        temporary = target.with_suffix(target.suffix + ".part")
        try:
            _download(url, temporary)
            actual_size = temporary.stat().st_size
            if actual_size != expected_size:
                raise SystemExit(
                    f"{name}: size mismatch "
                    f"(expected {expected_size}, got {actual_size})"
                )
            actual = _sha256(temporary)
            if actual != expected:
                raise SystemExit(
                    f"{name}: checksum mismatch "
                    f"(expected {expected}, got {actual})"
                )
            temporary.replace(target)
        except BaseException:
            temporary.unlink(missing_ok=True)
            raise
        print(f"{name}: {target.stat().st_size} bytes, sha256 verified")
    print(f"embedding model ready at {dest}")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--dest",
        type=Path,
        default=Path("data") / "models" / MODEL_ID,
        help="Directory for model.onnx and tokenizer.json.",
    )
    args = parser.parse_args(argv)
    try:
        download(args.dest)
    except OSError as exc:
        print(f"download failed: {exc}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
