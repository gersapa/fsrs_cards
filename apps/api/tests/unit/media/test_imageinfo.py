"""Unit tests for header-only image detection."""

from __future__ import annotations

from collections.abc import Callable

import pytest

from fsrs_cards_api.modules.media.errors import InvalidMedia, UnsupportedMediaType
from fsrs_cards_api.modules.media.imageinfo import MAX_IMAGE_PIXELS, parse_image
from tests.support import (
    JPEG_1X1,
    PNG_1X1,
    WEBP_1X1,
    jpeg_with_dimensions,
    png_with_dimensions,
    webp_vp8_with_dimensions,
    webp_vp8l_with_dimensions,
    webp_vp8x_with_dimensions,
)


def test_valid_png_fixture() -> None:
    info = parse_image(PNG_1X1)
    assert (info.mime_type, info.width, info.height) == ("image/png", 1, 1)


def test_valid_jpeg_fixture() -> None:
    info = parse_image(JPEG_1X1)
    assert (info.mime_type, info.width, info.height) == ("image/jpeg", 1, 1)


def test_valid_webp_fixture() -> None:
    info = parse_image(WEBP_1X1)
    assert (info.mime_type, info.width, info.height) == ("image/webp", 1, 1)


@pytest.mark.parametrize(
    "builder",
    [
        png_with_dimensions,
        jpeg_with_dimensions,
        webp_vp8_with_dimensions,
        webp_vp8l_with_dimensions,
        webp_vp8x_with_dimensions,
    ],
)
def test_dimensions_are_read(builder: Callable[[int, int], bytes]) -> None:
    data = builder(640, 480)
    info = parse_image(data)
    assert (info.width, info.height) == (640, 480)
    assert info.mime_type in {"image/png", "image/jpeg", "image/webp"}


@pytest.mark.parametrize(
    "data",
    [
        b"",
        b"GIF89a" + b"\x00" * 20,
        b"<svg xmlns='http://www.w3.org/2000/svg'></svg>",
        b"not an image at all",
        b"\x89PNG\r\n\x1a\n\x00\x00\x00\x0dIHDR",
    ],
)
def test_unsupported_or_truncated_input_is_rejected(data: bytes) -> None:
    with pytest.raises((UnsupportedMediaType, InvalidMedia)):
        parse_image(data)


def test_zero_dimensions_are_rejected() -> None:
    with pytest.raises(InvalidMedia):
        parse_image(png_with_dimensions(0, 10))


def test_pixel_cap_is_enforced() -> None:
    side = int(MAX_IMAGE_PIXELS**0.5) + 1
    with pytest.raises(InvalidMedia):
        parse_image(png_with_dimensions(side, side))


def test_bad_webp_chunk_is_rejected() -> None:
    with pytest.raises(InvalidMedia):
        parse_image(b"RIFF\x00\x00\x00\x00WEBPXXXX\x00\x00\x00\x00")


def test_bad_jpeg_segment_length_is_rejected() -> None:
    with pytest.raises(InvalidMedia):
        parse_image(b"\xff\xd8\xff\xe0\x00\x01")
