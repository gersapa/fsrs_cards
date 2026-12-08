"""Shared test helpers."""

from __future__ import annotations

import base64
import importlib.util
import sys
from pathlib import Path
from types import ModuleType

from alembic import command
from alembic.config import Config

API_ROOT = Path(__file__).resolve().parents[1]

PNG_1X1 = base64.b64decode(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII="
)
JPEG_1X1 = base64.b64decode(
    "/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRof"
    "Hh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAAB"
    "AAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q=="
)
WEBP_1X1 = base64.b64decode(
    "UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA"
)
SVG_DIAGRAM = (
    b'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 160">'
    b"<style>.box{fill:#fff;stroke:#888}</style>"
    b'<rect class="box" x="10" y="10" width="120" height="50"/>'
    b'<text x="20" y="40">Fed state</text>'
    b"</svg>"
)


def png_with_dimensions(width: int, height: int) -> bytes:
    header = (
        b"\x89PNG\r\n\x1a\n"
        + (13).to_bytes(4, "big")
        + b"IHDR"
        + width.to_bytes(4, "big")
        + height.to_bytes(4, "big")
        + b"\x08\x06\x00\x00\x00"
        + b"\x00\x00\x00\x00"
    )
    return header + (0).to_bytes(4, "big") + b"IEND" + b"\x00\x00\x00\x00"


def jpeg_with_dimensions(width: int, height: int) -> bytes:
    sof = (
        b"\xff\xc0"
        + (11).to_bytes(2, "big")
        + b"\x08"
        + height.to_bytes(2, "big")
        + width.to_bytes(2, "big")
        + b"\x01\x01\x11\x00"
    )
    return b"\xff\xd8" + sof + b"\xff\xd9"


def _riff(chunk: bytes) -> bytes:
    payload = chunk
    return (
        b"RIFF"
        + (4 + 8 + len(payload)).to_bytes(4, "little")
        + b"WEBP"
        + payload
    )


def webp_vp8_with_dimensions(width: int, height: int) -> bytes:
    payload = (
        b"\x00\x00\x00"
        + b"\x9d\x01\x2a"
        + width.to_bytes(2, "little")
        + height.to_bytes(2, "little")
    )
    return _riff(
        b"VP8 " + len(payload).to_bytes(4, "little") + payload
    )


def webp_vp8l_with_dimensions(width: int, height: int) -> bytes:
    bits = (width - 1) | ((height - 1) << 14)
    payload = b"\x2f" + bits.to_bytes(4, "little")
    return _riff(
        b"VP8L" + len(payload).to_bytes(4, "little") + payload
    )


def webp_vp8x_with_dimensions(width: int, height: int) -> bytes:
    payload = (
        b"\x00\x00\x00\x00"
        + (width - 1).to_bytes(3, "little")
        + (height - 1).to_bytes(3, "little")
    )
    return _riff(
        b"VP8X" + len(payload).to_bytes(4, "little") + payload
    )


def _box(kind: bytes, payload: bytes, *, large: bool = False) -> bytes:
    if large:
        return (
            (1).to_bytes(4, "big")
            + kind
            + (len(payload) + 16).to_bytes(8, "big")
            + payload
        )
    return (len(payload) + 8).to_bytes(4, "big") + kind + payload


def _ftyp(major: bytes, *compatible: bytes) -> bytes:
    payload = major + (0).to_bytes(4, "big") + b"".join(compatible)
    return _box(b"ftyp", payload)


def _mvhd(timescale: int, duration: int) -> bytes:
    payload = (
        b"\x00" * 4
        + b"\x00" * 4
        + b"\x00" * 4
        + timescale.to_bytes(4, "big")
        + duration.to_bytes(4, "big")
        + b"\x00" * 80
    )
    return _box(b"mvhd", payload)


def _tkhd(width: int, height: int) -> bytes:
    payload = (
        b"\x00" * 24
        + b"\x00" * 8
        + b"\x00" * 8
        + b"\x00" * 36
        + (width << 16).to_bytes(4, "big")
        + (height << 16).to_bytes(4, "big")
    )
    return _box(b"tkhd", payload)


def _mdhd(timescale: int, duration: int) -> bytes:
    payload = (
        b"\x00" * 4
        + b"\x00" * 4
        + b"\x00" * 4
        + timescale.to_bytes(4, "big")
        + duration.to_bytes(4, "big")
        + b"\x00" * 4
    )
    return _box(b"mdhd", payload)


def _hdlr(handler: bytes) -> bytes:
    return _box(b"hdlr", b"\x00" * 4 + b"\x00" * 4 + handler + b"\x00" * 12 + b"\x00")


def _avc1(width: int, height: int) -> bytes:
    payload = (
        b"\x00" * 6
        + b"\x00\x01"
        + b"\x00" * 16
        + width.to_bytes(2, "big")
        + height.to_bytes(2, "big")
        + b"\x00" * 16
    )
    return _box(b"avc1", payload)


def _video_trak(width: int, height: int, duration: int) -> bytes:
    stsd = _box(b"stsd", b"\x00" * 4 + (1).to_bytes(4, "big") + _avc1(width, height))
    stbl = _box(b"stbl", stsd)
    minf = _box(b"minf", stbl)
    mdia = _box(b"mdia", _hdlr(b"vide") + _mdhd(1000, duration) + minf)
    return _box(b"trak", _tkhd(width, height) + mdia)


def _audio_trak(duration: int) -> bytes:
    mdia = _box(b"mdia", _hdlr(b"soun") + _mdhd(1000, duration))
    return _box(b"trak", _tkhd(0, 0) + mdia)


def mp4_with_video(
    width: int = 640,
    height: int = 480,
    duration_ms: int = 2000,
    *,
    moov_last: bool = False,
    large_moov: bool = False,
) -> bytes:
    moov = _box(
        b"moov",
        _mvhd(1000, duration_ms) + _video_trak(width, height, duration_ms),
        large=large_moov,
    )
    header = _ftyp(b"isom", b"mp42")
    media = _box(b"mdat", b"\x00" * 16)
    return header + (media + moov if moov_last else moov + media)


def m4a_with_audio(duration_ms: int = 3000) -> bytes:
    moov = _box(
        b"moov",
        _mvhd(1000, duration_ms) + _audio_trak(duration_ms),
    )
    return _ftyp(b"M4A ", b"isom") + moov + _box(b"mdat", b"\x00" * 8)


def mp4_audio_only(duration_ms: int = 3000) -> bytes:
    moov = _box(
        b"moov",
        _mvhd(1000, duration_ms) + _audio_trak(duration_ms),
    )
    return _ftyp(b"isom", b"mp42") + moov


_MP3_HEADER = b"\xff\xfb\x90\x00"  # MPEG1 Layer III, 128 kbit/s, 44.1 kHz
_MP3_FRAME_BYTES = 417


def mp3_cbr(frames: int = 4) -> bytes:
    frame = _MP3_HEADER + b"\x00" * (_MP3_FRAME_BYTES - 4)
    return frame * max(1, frames)


def mp3_with_xing(frames: int = 100) -> bytes:
    tag = b"Xing" + (0x01).to_bytes(4, "big") + frames.to_bytes(4, "big")
    frame = _MP3_HEADER + tag + b"\x00" * (_MP3_FRAME_BYTES - 4 - len(tag))
    return frame


def mp3_with_id3(frames: int = 4) -> bytes:
    padding = b"\x00" * 64
    size = len(padding)
    syncsafe = (
        ((size >> 21) & 0x7F) << 24
        | ((size >> 14) & 0x7F) << 16
        | ((size >> 7) & 0x7F) << 8
        | (size & 0x7F)
    )
    return b"ID3\x04\x00\x00" + syncsafe.to_bytes(4, "big") + padding + mp3_cbr(frames)


def _wav_chunk(kind: bytes, payload: bytes) -> bytes:
    padding = b"\x00" if len(payload) % 2 else b""
    return kind + len(payload).to_bytes(4, "little") + payload + padding


def wav_pcm(
    data_bytes: int = 8820,
    *,
    sample_rate: int = 44100,
    channels: int = 1,
    bits: int = 16,
    junk: bool = False,
) -> bytes:
    byte_rate = sample_rate * channels * bits // 8
    fmt = (
        (1).to_bytes(2, "little")
        + channels.to_bytes(2, "little")
        + sample_rate.to_bytes(4, "little")
        + byte_rate.to_bytes(4, "little")
        + (channels * bits // 8).to_bytes(2, "little")
        + bits.to_bytes(2, "little")
    )
    chunks = _wav_chunk(b"fmt ", fmt)
    if junk:
        chunks += _wav_chunk(b"JUNK", b"abc")
    chunks += _wav_chunk(b"data", b"\x00" * data_bytes)
    return b"RIFF" + (4 + len(chunks)).to_bytes(4, "little") + b"WAVE" + chunks


def adts_aac(frames: int = 4, *, sample_rate_index: int = 4) -> bytes:
    length = 7
    header = bytearray(7)
    header[0] = 0xFF
    header[1] = 0xF1
    header[2] = (1 << 6) | (sample_rate_index << 2)
    header[3] = 0x80 | ((length >> 11) & 0x03)
    header[4] = (length >> 3) & 0xFF
    header[5] = ((length & 0x07) << 5) | 0x1F
    header[6] = 0xFC
    return bytes(header) * frames


def _ogg_page(payload: bytes, granule: int, sequence: int, header_type: int = 0) -> bytes:
    segments = bytes([len(payload)])
    return (
        b"OggS"
        + bytes([0, header_type])
        + granule.to_bytes(8, "little")
        + b"\x00" * 4
        + sequence.to_bytes(4, "little")
        + b"\x00" * 4
        + bytes([1])
        + segments
        + payload
    )


def ogg_vorbis(granule: int = 88200, *, sample_rate: int = 44100) -> bytes:
    packet = (
        b"\x01vorbis"
        + (0).to_bytes(4, "little")
        + bytes([2])
        + sample_rate.to_bytes(4, "little")
        + b"\x00" * 12
        + b"\x00\x01"
    )
    return _ogg_page(packet, 0, 0, 0x02) + _ogg_page(b"\x00", granule, 1, 0x04)


def ogg_opus(granule: int = 96000, *, pre_skip: int = 0) -> bytes:
    packet = (
        b"OpusHead"
        + bytes([1, 2])
        + pre_skip.to_bytes(2, "little")
        + (48000).to_bytes(4, "little")
        + b"\x00\x00\x00"
    )
    return _ogg_page(packet, 0, 0, 0x02) + _ogg_page(b"\x00", granule, 1, 0x04)


def flac_streaminfo(
    *,
    sample_rate: int = 44100,
    total_samples: int = 88200,
    channels: int = 2,
    bits: int = 16,
) -> bytes:
    packed = (
        (sample_rate << 44)
        | ((channels - 1) << 41)
        | ((bits - 1) << 36)
        | total_samples
    )
    streaminfo = b"\x00" * 10 + packed.to_bytes(8, "big") + b"\x00" * 16
    return b"fLaC" + bytes([0x80]) + (34).to_bytes(3, "big") + streaminfo


def sqlite_url(path: Path) -> str:
    return f"sqlite+pysqlite:///{path.as_posix()}"


def alembic_config(url: str) -> Config:
    config = Config(str(API_ROOT / "alembic.ini"))
    config.set_main_option("script_location", str(API_ROOT / "migrations"))
    config.set_main_option("sqlalchemy.url", url)
    return config


def upgrade(url: str) -> None:
    command.upgrade(alembic_config(url), "head")


def downgrade(url: str) -> None:
    command.downgrade(alembic_config(url), "base")


def load_splitter() -> ModuleType:
    """Load the stdlib-only ``scripts/split_fszc.py`` for tests."""
    return load_script("split_fszc.py")


def load_fszd_splitter() -> ModuleType:
    """Load the stdlib-only ``scripts/split_fszd.py`` for tests."""
    return load_script("split_fszd.py")


def load_script(name: str) -> ModuleType:
    path = API_ROOT.parents[1] / "scripts" / name
    spec = importlib.util.spec_from_file_location(path.stem, path)
    if spec is None or spec.loader is None:
        raise RuntimeError(f"The {name} script could not be loaded.")
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    return module
