"""Signature validation and metadata probing for every supported media type.

Only container and frame headers are read; the browser remains the decoder. The
server's job is to reject mislabeled files and absurd values before bytes are
stored, and to fill the metadata the Media Library shows (dimensions and
duration). Durations are best-effort for formats without a reliable index and
become ``None`` rather than an error.
"""

from __future__ import annotations

import math
import re
from dataclasses import dataclass

from .errors import InvalidMedia, UnsupportedMediaType

MAX_IMAGE_BYTES = 10 * 1024 * 1024
MAX_AUDIO_BYTES = 80 * 1024 * 1024
MAX_VIDEO_BYTES = 250 * 1024 * 1024
MAX_UPLOAD_BYTES = MAX_VIDEO_BYTES
MAX_IMAGE_PIXELS = 50_000_000
MAX_VIDEO_PIXELS = 100_000_000
MAX_DURATION_MS = 24 * 60 * 60 * 1000

IMAGE_MIME_TYPES = ("image/png", "image/jpeg", "image/webp", "image/svg+xml")
VIDEO_MIME_TYPES = ("video/mp4",)
AUDIO_MIME_TYPES = (
    "audio/mpeg",
    "audio/wav",
    "audio/mp4",
    "audio/aac",
    "audio/ogg",
    "audio/flac",
)
SUPPORTED_MIME_TYPES = IMAGE_MIME_TYPES + VIDEO_MIME_TYPES + AUDIO_MIME_TYPES

_PNG_SIGNATURE = b"\x89PNG\r\n\x1a\n"
_JPEG_SOF_MARKERS = frozenset(
    {0xC0, 0xC1, 0xC2, 0xC3, 0xC5, 0xC6, 0xC7, 0xC9, 0xCA, 0xCB, 0xCD, 0xCE, 0xCF}
)

_MP4_BRANDS = frozenset(
    {
        b"isom",
        b"iso2",
        b"iso3",
        b"iso4",
        b"iso5",
        b"iso6",
        b"mp41",
        b"mp42",
        b"avc1",
        b"dash",
        b"M4V ",
        b"MSNV",
    }
)
_M4A_BRANDS = frozenset({b"M4A ", b"M4B "})
_VIDEO_SAMPLE_ENTRIES = frozenset(
    {b"avc1", b"avc3", b"hvc1", b"hev1", b"vp09", b"av01", b"mp4v", b"s263"}
)
_AUDIO_SAMPLE_ENTRIES = frozenset({b"mp4a", b"Opus", b"fLaC", b"alac", b"ac-3", b"ec-3"})
_ISO_LEADING_BOXES = frozenset({b"free", b"skip", b"wide"})

_ADTS_SAMPLE_RATES = (
    96000,
    88200,
    64000,
    48000,
    44100,
    32000,
    24000,
    22050,
    16000,
    12000,
    11025,
    8000,
    7350,
)
# MPEG audio bitrates in kbit/s, indexed by [version][layer][bitrate index].
_MP3_BITRATES = {
    # MPEG 1, Layer I, II, III
    1: {
        1: (0, 32, 64, 96, 128, 160, 192, 224, 256, 288, 320, 352, 384, 416, 448),
        2: (0, 32, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 384),
        3: (0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320),
    },
    # MPEG 2 and 2.5, Layer I, II, III
    2: {
        1: (0, 32, 48, 56, 64, 80, 96, 112, 128, 144, 160, 176, 192, 224, 256),
        2: (0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160),
        3: (0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160),
    },
}
_MP3_SAMPLE_RATES = {
    1: (44100, 48000, 32000),
    2: (22050, 24000, 16000),
    3: (11025, 12000, 8000),  # MPEG 2.5
}


@dataclass(frozen=True, slots=True)
class MediaInfo:
    mime_type: str
    width: int | None
    height: int | None
    duration_ms: int | None = None


def size_limit_for(mime_type: str) -> int:
    if mime_type.startswith("video/"):
        return MAX_VIDEO_BYTES
    if mime_type.startswith("audio/"):
        return MAX_AUDIO_BYTES
    return MAX_IMAGE_BYTES


def probe_media(data: bytes) -> MediaInfo:
    """Return the canonical type and metadata, or raise a media domain error."""
    if not data:
        raise InvalidMedia()
    if data.startswith(_PNG_SIGNATURE):
        return _parse_png(data)
    if data.startswith(b"\xff\xd8"):
        return _parse_jpeg(data)
    if data.startswith(b"RIFF") and data[8:12] == b"WEBP":
        return _parse_webp(data)
    if data.startswith(b"RIFF") and data[8:12] == b"WAVE":
        return _parse_wav(data)
    if data.startswith(b"OggS"):
        return _parse_ogg(data)
    if data.startswith(b"fLaC"):
        return _parse_flac(data)
    if _has_ftyp(data):
        return _parse_iso_bmff(data)
    if data.startswith(b"ID3"):
        # ID3 can prefix MP3 or raw AAC; the first frame decides.
        if _is_adts_frame(data, _skip_id3(data)):
            return _parse_adts(data)
        return _parse_mp3(data)
    if _is_mpeg_frame(data, 0):
        return _parse_mp3(data)
    if _is_adts_frame(data, 0):
        return _parse_adts(data)
    if _looks_like_svg(data):
        return _parse_svg(data)
    raise UnsupportedMediaType()


# --- Images ---------------------------------------------------------------

_SVG_PREFIX_RE = re.compile(
    r"^\ufeff?\s*(?:<\?[^>]*\?>\s*)*(?:<!--.*?-->\s*)*"
    r"(?:<!DOCTYPE[^>]*>\s*)?(?:<!--.*?-->\s*)*<svg\b",
    re.IGNORECASE | re.DOTALL,
)
_SVG_ROOT_RE = re.compile(r"<svg\b[^>]*>", re.IGNORECASE | re.DOTALL)
_SVG_ATTRIBUTE_RE = re.compile(
    r"""([A-Za-z_:][-A-Za-z0-9_:.]*)\s*=\s*(?:"([^"]*)"|'([^']*)')"""
)
_SVG_LENGTH_RE = re.compile(
    r"^\s*([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?)\s*(?:px)?\s*$"
)
_SVG_VIEWBOX_SPLIT_RE = re.compile(r"[\s,]+")
# Stored SVGs are rendered only through ``<img>`` and served under a script
# blocking CSP. Rejecting active markup here keeps imported packages honest.
_SVG_ACTIVE_RE = re.compile(
    r"<\s*script\b|\bjavascript\s*:|\bdata:text/(?:html|javascript)"
    r"|\bdata:application/(?:xhtml\+xml|javascript|ecmascript)",
    re.IGNORECASE,
)


def _checked_image(mime_type: str, width: int, height: int) -> MediaInfo:
    if width <= 0 or height <= 0 or width * height > MAX_IMAGE_PIXELS:
        raise InvalidMedia()
    return MediaInfo(mime_type=mime_type, width=width, height=height)


def _decode_svg(data: bytes) -> str:
    """Decode SVG markup best-effort; only ASCII metadata is inspected."""
    if data.startswith((b"\xff\xfe", b"\xfe\xff")):
        try:
            return data.decode("utf-16")
        except UnicodeDecodeError as exc:
            raise InvalidMedia() from exc
    return data.decode("utf-8-sig", errors="ignore")


def _looks_like_svg(data: bytes) -> bool:
    return _SVG_PREFIX_RE.match(_decode_svg(data[:65536])) is not None


def _svg_length(value: str | None) -> float | None:
    if value is None:
        return None
    match = _SVG_LENGTH_RE.match(value)
    if match is None:
        return None
    try:
        number = float(match.group(1))
    except ValueError:
        return None
    return number if math.isfinite(number) else None


def _svg_viewbox(value: str | None) -> tuple[float, float] | None:
    if value is None:
        return None
    parts = [part for part in _SVG_VIEWBOX_SPLIT_RE.split(value.strip()) if part]
    if len(parts) != 4:
        return None
    try:
        numbers = [float(part) for part in parts]
    except ValueError:
        return None
    if not all(math.isfinite(number) for number in numbers):
        return None
    width, height = numbers[2], numbers[3]
    if width <= 0 or height <= 0:
        return None
    return width, height


def _parse_svg(data: bytes) -> MediaInfo:
    # Anything larger than the image cap is refused by the service; decoding
    # only that prefix keeps a mislabeled 250 MB upload cheap to reject.
    text = _decode_svg(data[: MAX_IMAGE_BYTES + 1])
    if _SVG_ACTIVE_RE.search(text):
        raise InvalidMedia()
    match = _SVG_ROOT_RE.search(text[:65536])
    if match is None:
        raise InvalidMedia()
    attributes: dict[str, str] = {}
    for attribute in _SVG_ATTRIBUTE_RE.finditer(match.group(0)):
        value = attribute.group(2)
        if value is None:
            value = attribute.group(3)
        attributes[attribute.group(1).lower()] = value or ""
    viewbox = _svg_viewbox(attributes.get("viewbox"))
    width = _svg_length(attributes.get("width"))
    height = _svg_length(attributes.get("height"))
    if viewbox is not None and (width is None or height is None):
        width, height = viewbox
    if width is None or height is None:
        raise InvalidMedia()
    width = int(round(width))
    height = int(round(height))
    return _checked_image("image/svg+xml", width, height)


def _parse_png(data: bytes) -> MediaInfo:
    if len(data) < 24:
        raise InvalidMedia()
    if int.from_bytes(data[8:12], "big") != 13 or data[12:16] != b"IHDR":
        raise InvalidMedia()
    width = int.from_bytes(data[16:20], "big")
    height = int.from_bytes(data[20:24], "big")
    return _checked_image("image/png", width, height)


def _parse_jpeg(data: bytes) -> MediaInfo:
    index = 2
    length = len(data)
    while index < length:
        if data[index] != 0xFF:
            index += 1
            continue
        while index < length and data[index] == 0xFF:
            index += 1
        if index >= length:
            break
        marker = data[index]
        index += 1
        if marker in (0x01, 0xD8, 0xD9) or 0xD0 <= marker <= 0xD7:
            continue
        if index + 2 > length:
            raise InvalidMedia()
        segment_length = int.from_bytes(data[index : index + 2], "big")
        if segment_length < 2:
            raise InvalidMedia()
        segment_end = index + segment_length
        if segment_end > length:
            raise InvalidMedia()
        if marker in _JPEG_SOF_MARKERS:
            if segment_length < 7:
                raise InvalidMedia()
            height = int.from_bytes(data[index + 3 : index + 5], "big")
            width = int.from_bytes(data[index + 5 : index + 7], "big")
            return _checked_image("image/jpeg", width, height)
        if marker == 0xDA:  # Start of scan: no frame header was found.
            break
        index = segment_end
    raise InvalidMedia()


def _parse_webp(data: bytes) -> MediaInfo:
    if len(data) < 20:
        raise InvalidMedia()
    chunk = data[12:16]
    chunk_size = int.from_bytes(data[16:20], "little")
    payload_start = 20
    payload_end = payload_start + chunk_size
    if payload_end > len(data):
        raise InvalidMedia()
    payload = data[payload_start:payload_end]

    if chunk == b"VP8 ":
        if len(payload) < 10 or payload[3:6] != b"\x9d\x01\x2a":
            raise InvalidMedia()
        width = int.from_bytes(payload[6:8], "little") & 0x3FFF
        height = int.from_bytes(payload[8:10], "little") & 0x3FFF
        return _checked_image("image/webp", width, height)

    if chunk == b"VP8L":
        if len(payload) < 5 or payload[0] != 0x2F:
            raise InvalidMedia()
        bits = int.from_bytes(payload[1:5], "little")
        width = (bits & 0x3FFF) + 1
        height = ((bits >> 14) & 0x3FFF) + 1
        return _checked_image("image/webp", width, height)

    if chunk == b"VP8X":
        if len(payload) < 10:
            raise InvalidMedia()
        width = int.from_bytes(payload[4:7], "little") + 1
        height = int.from_bytes(payload[7:10], "little") + 1
        return _checked_image("image/webp", width, height)

    raise InvalidMedia()


# --- ISO base media (MP4 / M4A) -------------------------------------------


def _has_ftyp(data: bytes) -> bool:
    if len(data) < 12:
        return False
    if data[4:8] == b"ftyp":
        return True
    # Some writers place a free/skip/wide box before ftyp.
    offset = 0
    for _ in range(4):
        if offset + 8 > len(data):
            return False
        size = int.from_bytes(data[offset : offset + 4], "big")
        kind = data[offset + 4 : offset + 8]
        if kind == b"ftyp":
            return True
        if kind not in _ISO_LEADING_BOXES or size < 8:
            return False
        offset += size
    return False


def _boxes(data: bytes, start: int, end: int) -> list[tuple[bytes, int, int]]:
    """Return ``(type, payload_start, box_end)`` for the boxes in a range."""
    boxes: list[tuple[bytes, int, int]] = []
    position = start
    while position + 8 <= end:
        size = int.from_bytes(data[position : position + 4], "big")
        kind = data[position + 4 : position + 8]
        header = 8
        if size == 1:
            if position + 16 > end:
                raise InvalidMedia()
            size = int.from_bytes(data[position + 8 : position + 16], "big")
            header = 16
        elif size == 0:
            size = end - position
        if size < header or position + size > end:
            raise InvalidMedia()
        boxes.append((kind, position + header, position + size))
        position += size
        if len(boxes) > 10_000:
            raise InvalidMedia()
    return boxes


def _child(data: bytes, start: int, end: int, kind: bytes) -> tuple[int, int] | None:
    for box_type, payload, box_end in _boxes(data, start, end):
        if box_type == kind:
            return payload, box_end
    return None


def _parse_iso_bmff(data: bytes) -> MediaInfo:
    boxes = _boxes(data, 0, len(data))
    ftyp = next((box for box in boxes if box[0] == b"ftyp"), None)
    if ftyp is None:
        raise InvalidMedia()
    brand = data[ftyp[1] : ftyp[1] + 4]
    if brand == b"qt  ":
        raise UnsupportedMediaType()
    brands = {brand}
    payload_end = ftyp[2]
    cursor = ftyp[1] + 4
    if cursor + 4 <= payload_end:
        cursor += 4  # minor version
    while cursor + 4 <= payload_end:
        brands.add(data[cursor : cursor + 4])
        cursor += 4
    if not (brands & (_MP4_BRANDS | _M4A_BRANDS)):
        raise UnsupportedMediaType()

    moov = next((box for box in boxes if box[0] == b"moov"), None)
    if moov is None:
        raise InvalidMedia()
    moov_start, moov_end = moov[1], moov[2]
    mvhd = _child(data, moov_start, moov_end, b"mvhd")
    movie_duration = _mvhd_duration(data, *mvhd) if mvhd is not None else None

    video: tuple[int, int] | None = None  # (width, height)
    audio_track = False
    audio_duration: int | None = None
    for box_type, track_start, track_end in _boxes(data, moov_start, moov_end):
        if box_type != b"trak":
            continue
        media = _child(data, track_start, track_end, b"mdia")
        if media is None:
            continue
        handler = _child(data, media[0], media[1], b"hdlr")
        if handler is None:
            continue
        if handler[0] + 12 > handler[1]:
            raise InvalidMedia()
        handler_type = data[handler[0] + 8 : handler[0] + 12]
        if handler_type == b"vide":
            dims = _tkhd_dimensions(data, track_start, track_end)
            if dims is None or dims[0] == 0 or dims[1] == 0:
                dims = _stsd_dimensions(data, media[0], media[1], video=True)
            if dims is None or dims[0] == 0 or dims[1] == 0:
                raise InvalidMedia()
            if dims[0] * dims[1] > MAX_VIDEO_PIXELS:
                raise InvalidMedia()
            video = dims
        elif handler_type == b"soun":
            audio_track = True
            mdhd = _child(data, media[0], media[1], b"mdhd")
            if mdhd is not None:
                audio_duration = _mdhd_duration(data, *mdhd)

    if video is not None:
        return MediaInfo(
            mime_type="video/mp4",
            width=video[0],
            height=video[1],
            duration_ms=movie_duration,
        )
    if audio_track:
        return MediaInfo(
            mime_type="audio/mp4",
            width=None,
            height=None,
            duration_ms=movie_duration if movie_duration is not None else audio_duration,
        )
    raise UnsupportedMediaType()


def _mvhd_duration(data: bytes, payload_start: int, payload_end: int) -> int | None:
    if payload_start + 4 > payload_end:
        return None
    version = data[payload_start]
    if version == 1:
        if payload_start + 32 > payload_end:
            return None
        timescale = int.from_bytes(data[payload_start + 20 : payload_start + 24], "big")
        duration = int.from_bytes(data[payload_start + 24 : payload_start + 32], "big")
    else:
        if payload_start + 20 > payload_end:
            return None
        timescale = int.from_bytes(data[payload_start + 12 : payload_start + 16], "big")
        duration = int.from_bytes(data[payload_start + 16 : payload_start + 20], "big")
    return _to_milliseconds(timescale, duration)


def _mdhd_duration(data: bytes, payload_start: int, payload_end: int) -> int | None:
    if payload_start + 4 > payload_end:
        return None
    version = data[payload_start]
    if version == 1:
        if payload_start + 32 > payload_end:
            return None
        timescale = int.from_bytes(data[payload_start + 20 : payload_start + 24], "big")
        duration = int.from_bytes(data[payload_start + 24 : payload_start + 32], "big")
    else:
        if payload_start + 20 > payload_end:
            return None
        timescale = int.from_bytes(data[payload_start + 12 : payload_start + 16], "big")
        duration = int.from_bytes(data[payload_start + 16 : payload_start + 20], "big")
    return _to_milliseconds(timescale, duration)


def _to_milliseconds(timescale: int, duration: int) -> int | None:
    if timescale <= 0 or duration <= 0 or duration == 0xFFFFFFFF:
        return None
    milliseconds = round(duration * 1000 / timescale)
    if milliseconds > MAX_DURATION_MS:
        return None
    return milliseconds


def _tkhd_dimensions(
    data: bytes, track_start: int, track_end: int
) -> tuple[int, int] | None:
    tkhd = _child(data, track_start, track_end, b"tkhd")
    if tkhd is None or tkhd[1] - tkhd[0] < 8:
        return None
    width = int.from_bytes(data[tkhd[1] - 8 : tkhd[1] - 4], "big") >> 16
    height = int.from_bytes(data[tkhd[1] - 4 : tkhd[1]], "big") >> 16
    return width, height


def _stsd_dimensions(
    data: bytes, media_start: int, media_end: int, *, video: bool
) -> tuple[int, int] | None:
    minf = _child(data, media_start, media_end, b"minf")
    if minf is None:
        return None
    stbl = _child(data, minf[0], minf[1], b"stbl")
    if stbl is None:
        return None
    stsd = _child(data, stbl[0], stbl[1], b"stsd")
    if stsd is None or stsd[1] - stsd[0] < 8:
        return None
    entry_start = stsd[0] + 8
    entries = _boxes(data, entry_start, stsd[1])
    allowed = _VIDEO_SAMPLE_ENTRIES if video else _AUDIO_SAMPLE_ENTRIES
    for entry_type, payload_start, payload_end in entries:
        if entry_type not in allowed or not video:
            continue
        if payload_start + 28 > payload_end:
            continue
        width = int.from_bytes(data[payload_start + 24 : payload_start + 26], "big")
        height = int.from_bytes(data[payload_start + 26 : payload_start + 28], "big")
        return width, height
    return None


# --- MP3 ------------------------------------------------------------------


def _skip_id3(data: bytes) -> int:
    """Return the offset after a leading ID3v2 tag (or 0 when absent)."""
    if not data.startswith(b"ID3") or len(data) < 10:
        return 0
    size_bytes = data[6:10]
    if any(byte & 0x80 for byte in size_bytes):
        raise InvalidMedia()
    size = (size_bytes[0] << 21) | (size_bytes[1] << 14) | (size_bytes[2] << 7) | size_bytes[3]
    footer = 10 if data[5] & 0x10 else 0
    end = 10 + size + footer
    if end > len(data):
        raise InvalidMedia()
    return end


def _is_mpeg_frame(data: bytes, offset: int) -> bool:
    if offset + 4 > len(data):
        return False
    first, second, third = data[offset], data[offset + 1], data[offset + 2]
    if first != 0xFF or (second & 0xE0) != 0xE0:
        return False
    version_bits = (second >> 3) & 0x03
    layer_bits = (second >> 1) & 0x03
    bitrate_index = (third >> 4) & 0x0F
    sample_rate_index = (third >> 2) & 0x03
    return (
        version_bits != 0x01
        and layer_bits != 0
        and bitrate_index not in (0, 0x0F)
        and sample_rate_index != 0x03
    )


def _mp3_frame_length(header: int, version: int, layer: int) -> int:
    bitrate_index = (header >> 12) & 0x0F
    sample_rate_index = (header >> 10) & 0x03
    padding = (header >> 9) & 0x01
    bitrate_table = _MP3_BITRATES[1 if version == 1 else 2][layer]
    bitrate = bitrate_table[bitrate_index] * 1000
    sample_rate = _MP3_SAMPLE_RATES[version][sample_rate_index]
    if bitrate <= 0:
        return 0
    if layer == 1:
        return (12 * bitrate // sample_rate + padding) * 4
    if layer == 2:
        return 144 * bitrate // sample_rate + padding
    samples = 1152 if version == 1 else 576
    return samples // 8 * bitrate // sample_rate + padding


def _parse_mp3(data: bytes) -> MediaInfo:
    offset = _skip_id3(data)
    limit = min(len(data), offset + 64 * 1024)
    while offset + 4 <= limit and not _is_mpeg_frame(data, offset):
        if data[offset] == 0 and data[offset + 1] == 0:
            offset += 1
            continue
        offset += 1
    if offset + 4 > len(data) or not _is_mpeg_frame(data, offset):
        raise InvalidMedia()

    header = int.from_bytes(data[offset : offset + 4], "big")
    version_bits = (header >> 19) & 0x03
    if version_bits == 0:
        version = 3  # MPEG 2.5, using the MPEG 2 bitrate table
    elif version_bits == 2:
        version = 2
    elif version_bits == 3:
        version = 1
    else:
        raise InvalidMedia()
    layer_bits = (header >> 17) & 0x03
    layer = {1: 3, 2: 2, 3: 1}.get(layer_bits)
    if layer is None:
        raise InvalidMedia()
    sample_rate_index = (header >> 10) & 0x03
    bitrate_index = (header >> 12) & 0x0F
    if sample_rate_index == 3 or bitrate_index in (0, 0x0F):
        raise InvalidMedia()
    sample_rate = _MP3_SAMPLE_RATES[version][sample_rate_index]
    frame_length = _mp3_frame_length(header, version, layer)
    if frame_length <= 0 or offset + frame_length > len(data):
        raise InvalidMedia()

    samples_per_frame = (
        384 if layer == 1 else (1152 if layer == 2 else (1152 if version == 1 else 576))
    )
    frame_end = min(offset + frame_length, len(data))
    search_end = min(frame_end, offset + 4096)
    for tag in (b"Xing", b"Info"):
        position = data.find(tag, offset, search_end)
        if position != -1 and position + 12 <= len(data):
            flags = int.from_bytes(data[position + 4 : position + 8], "big")
            if flags & 0x01:
                frames = int.from_bytes(data[position + 8 : position + 12], "big")
                if frames > 0:
                    return MediaInfo(
                        mime_type="audio/mpeg",
                        width=None,
                        height=None,
                        duration_ms=_clamp_duration(round(frames * samples_per_frame * 1000 / sample_rate)),
                    )
    bitrate = _MP3_BITRATES[1 if version == 1 else 2][layer][bitrate_index] * 1000
    if bitrate <= 0:
        raise InvalidMedia()
    milliseconds = round((len(data) - offset) * 8 * 1000 / bitrate)
    return MediaInfo(
        mime_type="audio/mpeg",
        width=None,
        height=None,
        duration_ms=_clamp_duration(milliseconds),
    )


# --- WAV ------------------------------------------------------------------


def _parse_wav(data: bytes) -> MediaInfo:
    if len(data) < 12:
        raise InvalidMedia()
    position = 12
    fmt: tuple[int, int, int, int, int, int] | None = None
    data_size: int | None = None
    while position + 8 <= len(data):
        chunk_id = data[position : position + 4]
        size = int.from_bytes(data[position + 4 : position + 8], "little")
        payload_start = position + 8
        payload_end = payload_start + size
        if chunk_id == b"fmt ":
            if size < 16 or payload_end > len(data):
                raise InvalidMedia()
            audio_format = int.from_bytes(data[payload_start : payload_start + 2], "little")
            channels = int.from_bytes(data[payload_start + 2 : payload_start + 4], "little")
            sample_rate = int.from_bytes(data[payload_start + 4 : payload_start + 8], "little")
            byte_rate = int.from_bytes(data[payload_start + 8 : payload_start + 12], "little")
            bits = int.from_bytes(data[payload_start + 14 : payload_start + 16], "little")
            fmt = (audio_format, channels, sample_rate, byte_rate, bits, 0)
        elif chunk_id == b"data":
            if size == 0xFFFFFFFF or payload_end > len(data):
                data_size = len(data) - payload_start
            else:
                data_size = size
        position = payload_end + (size & 1)
    if fmt is None or data_size is None or data_size <= 0:
        raise InvalidMedia()
    _audio_format, channels, sample_rate, byte_rate, bits, _ = fmt
    if channels <= 0 or sample_rate <= 0:
        raise InvalidMedia()
    if byte_rate <= 0:
        byte_rate = sample_rate * channels * bits // 8
    if byte_rate <= 0:
        return MediaInfo(mime_type="audio/wav", width=None, height=None)
    return MediaInfo(
        mime_type="audio/wav",
        width=None,
        height=None,
        duration_ms=_clamp_duration(round(data_size * 1000 / byte_rate)),
    )


# --- AAC (ADTS) -----------------------------------------------------------


def _is_adts_frame(data: bytes, offset: int) -> bool:
    if offset + 7 > len(data):
        return False
    if data[offset] != 0xFF or (data[offset + 1] & 0xF6) != 0xF0:
        return False
    sample_rate_index = (data[offset + 2] >> 2) & 0x0F
    return sample_rate_index < len(_ADTS_SAMPLE_RATES)


def _parse_adts(data: bytes) -> MediaInfo:
    offset = _skip_id3(data)
    if not _is_adts_frame(data, offset):
        raise InvalidMedia()
    sample_rate_index = (data[offset + 2] >> 2) & 0x0F
    sample_rate = _ADTS_SAMPLE_RATES[sample_rate_index]
    samples = 0
    position = offset
    frames = 0
    limit = 2_000_000
    while position + 7 <= len(data) and _is_adts_frame(data, position):
        frame_length = (
            ((data[position + 3] & 0x03) << 11)
            | (data[position + 4] << 3)
            | (data[position + 5] >> 5)
        )
        if frame_length < 7 or position + frame_length > len(data):
            break
        blocks = (data[position + 6] & 0x03) + 1
        samples += 1024 * blocks
        position += frame_length
        frames += 1
        if frames > limit:
            return MediaInfo(mime_type="audio/aac", width=None, height=None)
    if frames == 0:
        raise InvalidMedia()
    return MediaInfo(
        mime_type="audio/aac",
        width=None,
        height=None,
        duration_ms=_clamp_duration(round(samples * 1000 / sample_rate)),
    )


# --- Ogg ------------------------------------------------------------------


def _ogg_pages(data: bytes, *, limit: int | None = None) -> list[tuple[int, int, int]]:
    """Return ``(granule, payload_start, payload_end)`` for each page."""
    pages: list[tuple[int, int, int]] = []
    position = 0
    while position + 27 <= len(data):
        if data[position : position + 4] != b"OggS":
            break
        if data[position + 4] != 0:
            raise InvalidMedia()
        granule = int.from_bytes(data[position + 6 : position + 14], "little", signed=False)
        segments = data[position + 26]
        table_start = position + 27
        payload_start = table_start + segments
        if payload_start > len(data):
            raise InvalidMedia()
        payload_size = sum(data[table_start:payload_start])
        payload_end = payload_start + payload_size
        if payload_end > len(data):
            raise InvalidMedia()
        pages.append((granule, payload_start, payload_end))
        position = payload_end
        if limit is not None and len(pages) >= limit:
            break
    return pages


def _parse_ogg(data: bytes) -> MediaInfo:
    pages = _ogg_pages(data, limit=8)
    if not pages:
        raise InvalidMedia()
    first_granule, payload_start, payload_end = pages[0]
    del first_granule
    packet = data[payload_start:payload_end]
    sample_rate: int | None = None
    pre_skip = 0
    if packet.startswith(b"\x01vorbis") and len(packet) >= 16:
        sample_rate = int.from_bytes(packet[12:16], "little")
    elif packet.startswith(b"OpusHead") and len(packet) >= 12:
        sample_rate = 48000
        pre_skip = int.from_bytes(packet[10:12], "little")
    if sample_rate is None or sample_rate <= 0:
        return MediaInfo(mime_type="audio/ogg", width=None, height=None)

    tail_start = max(0, len(data) - 128 * 1024)
    position = len(data) - 27
    granule: int | None = None
    while position >= tail_start:
        found = data.rfind(b"OggS", tail_start, position + 4)
        if found == -1:
            break
        if found + 27 <= len(data) and data[found + 4] == 0:
            candidate = int.from_bytes(data[found + 6 : found + 14], "little", signed=False)
            segments = data[found + 26]
            table_start = found + 27
            payload_start = table_start + segments
            if payload_start <= len(data):
                payload_size = sum(data[table_start:payload_start])
                if payload_start + payload_size <= len(data):
                    granule = candidate
                    break
        position = found - 1
    if granule is None or granule == 0xFFFFFFFFFFFFFFFF:
        return MediaInfo(mime_type="audio/ogg", width=None, height=None)
    samples = max(0, granule - pre_skip)
    return MediaInfo(
        mime_type="audio/ogg",
        width=None,
        height=None,
        duration_ms=_clamp_duration(round(samples * 1000 / sample_rate)),
    )


# --- FLAC -----------------------------------------------------------------


def _parse_flac(data: bytes) -> MediaInfo:
    if len(data) < 42:
        raise InvalidMedia()
    position = 4
    stream_info: bytes | None = None
    for _ in range(128):
        if position + 4 > len(data):
            break
        header = data[position]
        block_type = header & 0x7F
        length = int.from_bytes(data[position + 1 : position + 4], "big")
        payload_start = position + 4
        payload_end = payload_start + length
        if payload_end > len(data):
            raise InvalidMedia()
        if block_type == 0:
            if length != 34:
                raise InvalidMedia()
            stream_info = data[payload_start:payload_end]
        position = payload_end
        if header & 0x80:
            break
    if stream_info is None:
        raise InvalidMedia()
    packed = int.from_bytes(stream_info[10:18], "big")
    sample_rate = (packed >> 44) & 0xFFFFF
    total_samples = packed & 0xFFFFFFFFF
    if sample_rate <= 0 or total_samples <= 0:
        return MediaInfo(mime_type="audio/flac", width=None, height=None)
    return MediaInfo(
        mime_type="audio/flac",
        width=None,
        height=None,
        duration_ms=_clamp_duration(round(total_samples * 1000 / sample_rate)),
    )


def _clamp_duration(milliseconds: int) -> int | None:
    if milliseconds <= 0 or milliseconds > MAX_DURATION_MS:
        return None
    return milliseconds
