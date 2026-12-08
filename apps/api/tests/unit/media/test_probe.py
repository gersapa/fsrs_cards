"""Unit tests for media signature probing and metadata extraction."""

from __future__ import annotations

from collections.abc import Callable

import pytest

from fsrs_cards_api.modules.media.errors import InvalidMedia, UnsupportedMediaType
from fsrs_cards_api.modules.media.probe import MAX_IMAGE_PIXELS, probe_media
from tests.support import (
    JPEG_1X1,
    PNG_1X1,
    WEBP_1X1,
    adts_aac,
    flac_streaminfo,
    jpeg_with_dimensions,
    m4a_with_audio,
    mp3_cbr,
    mp3_with_id3,
    mp3_with_xing,
    mp4_audio_only,
    mp4_with_video,
    ogg_opus,
    ogg_vorbis,
    png_with_dimensions,
    wav_pcm,
    webp_vp8_with_dimensions,
    webp_vp8l_with_dimensions,
    webp_vp8x_with_dimensions,
)


def test_valid_png_fixture() -> None:
    info = probe_media(PNG_1X1)
    assert (info.mime_type, info.width, info.height) == ("image/png", 1, 1)
    assert info.duration_ms is None


def test_valid_jpeg_fixture() -> None:
    info = probe_media(JPEG_1X1)
    assert (info.mime_type, info.width, info.height) == ("image/jpeg", 1, 1)


def test_valid_webp_fixture() -> None:
    info = probe_media(WEBP_1X1)
    assert (info.mime_type, info.width, info.height) == ("image/webp", 1, 1)


def test_svg_dimensions_come_from_viewbox() -> None:
    info = probe_media(
        b'<svg xmlns="http://www.w3.org/2000/svg" '
        b'viewBox="0 0 910 430"></svg>'
    )
    assert (info.mime_type, info.width, info.height) == (
        "image/svg+xml",
        910,
        430,
    )


def test_svg_uses_explicit_width_and_height() -> None:
    info = probe_media(
        b'<svg xmlns="http://www.w3.org/2000/svg" width="640px" '
        b'height="480"></svg>'
    )
    assert (info.width, info.height) == (640, 480)


def test_svg_percentage_width_falls_back_to_viewbox() -> None:
    info = probe_media(
        b'<svg xmlns="http://www.w3.org/2000/svg" width="100%" '
        b'height="100%" viewBox="0,0,320,240"></svg>'
    )
    assert (info.width, info.height) == (320, 240)


def test_svg_with_xml_prolog_comment_and_doctype_is_accepted() -> None:
    info = probe_media(
        b'<?xml version="1.0" encoding="UTF-8"?>\n'
        b"<!-- diagram -->\n"
        b'<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" '
        b'"http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd">\n'
        b'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"></svg>'
    )
    assert (info.width, info.height) == (10, 10)


@pytest.mark.parametrize(
    "payload",
    [
        b"<script>alert(1)</script>",
        b'<a href="javascript:alert(1)">x</a>',
        b'<a href="data:text/html,<script>alert(1)</script>">x</a>',
        b'<a href="data:text/javascript,alert(1)">x</a>',
        b'<use href="data:application/xhtml+xml,%3Cscript%3E">',
        b'<a href="data:application/javascript,alert(1)">x</a>',
    ],
)
def test_svg_with_active_content_is_rejected(payload: bytes) -> None:
    with pytest.raises(InvalidMedia):
        probe_media(
            b'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">'
            + payload
            + b"</svg>"
        )


def test_svg_without_dimensions_is_rejected() -> None:
    with pytest.raises(InvalidMedia):
        probe_media(b'<svg xmlns="http://www.w3.org/2000/svg"></svg>')


def test_svg_pixel_cap_is_enforced() -> None:
    side = int(MAX_IMAGE_PIXELS**0.5) + 1
    with pytest.raises(InvalidMedia):
        probe_media(
            (
                f'<svg xmlns="http://www.w3.org/2000/svg" '
                f'viewBox="0 0 {side} {side}"></svg>'
            ).encode()
        )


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
def test_image_dimensions_are_read(builder: Callable[[int, int], bytes]) -> None:
    info = probe_media(builder(640, 480))
    assert (info.width, info.height) == (640, 480)
    assert info.mime_type in {"image/png", "image/jpeg", "image/webp"}


@pytest.mark.parametrize("moov_last", [False, True])
def test_mp4_video_metadata(moov_last: bool) -> None:
    info = probe_media(
        mp4_with_video(640, 480, 2000, moov_last=moov_last)
    )
    assert (info.mime_type, info.width, info.height) == ("video/mp4", 640, 480)
    assert info.duration_ms == 2000


def test_mp4_with_64_bit_box_size() -> None:
    info = probe_media(mp4_with_video(320, 240, 1500, large_moov=True))
    assert (info.mime_type, info.width, info.height) == ("video/mp4", 320, 240)
    assert info.duration_ms == 1500


def test_m4a_is_audio_mp4() -> None:
    info = probe_media(m4a_with_audio(3000))
    assert (info.mime_type, info.width, info.height) == ("audio/mp4", None, None)
    assert info.duration_ms == 3000


def test_audio_only_mp4_is_audio() -> None:
    info = probe_media(mp4_audio_only(1200))
    assert (info.mime_type, info.width, info.height) == ("audio/mp4", None, None)
    assert info.duration_ms == 1200


def test_mp3_cbr_estimates_duration() -> None:
    info = probe_media(mp3_cbr(10))
    assert (info.mime_type, info.width, info.height) == ("audio/mpeg", None, None)
    assert info.duration_ms is not None and info.duration_ms > 0


def test_mp3_xing_frame_count_is_exact() -> None:
    info = probe_media(mp3_with_xing(100))
    assert info.mime_type == "audio/mpeg"
    assert info.duration_ms == round(100 * 1152 * 1000 / 44100)


def test_mp3_with_id3_prefix() -> None:
    info = probe_media(mp3_with_id3(2))
    assert info.mime_type == "audio/mpeg"
    assert info.duration_ms is not None


def test_wav_duration_from_data_chunk() -> None:
    info = probe_media(wav_pcm(8820))
    assert (info.mime_type, info.width, info.height) == ("audio/wav", None, None)
    assert info.duration_ms == 100


def test_wav_honours_odd_chunk_padding() -> None:
    info = probe_media(wav_pcm(8820, junk=True))
    assert info.mime_type == "audio/wav"
    assert info.duration_ms == 100


def test_adts_aac_frame_walk() -> None:
    info = probe_media(adts_aac(4))
    assert (info.mime_type, info.width, info.height) == ("audio/aac", None, None)
    assert info.duration_ms == round(4 * 1024 * 1000 / 44100)


def test_ogg_vorbis_granule() -> None:
    info = probe_media(ogg_vorbis(88200))
    assert (info.mime_type, info.width, info.height) == ("audio/ogg", None, None)
    assert info.duration_ms == 2000


def test_ogg_opus_uses_48_khz_granule() -> None:
    info = probe_media(ogg_opus(96000))
    assert info.mime_type == "audio/ogg"
    assert info.duration_ms == 2000


def test_flac_streaminfo_duration() -> None:
    info = probe_media(flac_streaminfo())
    assert (info.mime_type, info.width, info.height) == ("audio/flac", None, None)
    assert info.duration_ms == 2000


@pytest.mark.parametrize(
    "data",
    [
        b"",
        b"GIF89a" + b"\x00" * 20,
        b"<svg xmlns='http://www.w3.org/2000/svg'></svg>",
        b"not a media file at all",
        b"\x89PNG\r\n\x1a\n\x00\x00\x00\x0dIHDR",
    ],
)
def test_unsupported_or_truncated_input_is_rejected(data: bytes) -> None:
    with pytest.raises((UnsupportedMediaType, InvalidMedia)):
        probe_media(data)


def test_zero_image_dimensions_are_rejected() -> None:
    with pytest.raises(InvalidMedia):
        probe_media(png_with_dimensions(0, 10))


def test_image_pixel_cap_is_enforced() -> None:
    side = int(MAX_IMAGE_PIXELS**0.5) + 1
    with pytest.raises(InvalidMedia):
        probe_media(png_with_dimensions(side, side))


def test_bad_webp_chunk_is_rejected() -> None:
    with pytest.raises(InvalidMedia):
        probe_media(b"RIFF\x00\x00\x00\x00WEBPXXXX\x00\x00\x00\x00")


def test_bad_jpeg_segment_length_is_rejected() -> None:
    with pytest.raises(InvalidMedia):
        probe_media(b"\xff\xd8\xff\xe0\x00\x01")


def test_quicktime_brand_is_unsupported() -> None:
    # A QuickTime .mov shares the ISO-BMFF layout but is not MP4.
    data = mp4_with_video()
    data = data.replace(b"isom", b"qt  ", 1)
    with pytest.raises(UnsupportedMediaType):
        probe_media(data)


def test_mp4_without_moov_is_rejected() -> None:
    data = mp4_with_video()
    data = data.replace(b"moov", b"free", 1)
    with pytest.raises(InvalidMedia):
        probe_media(data)


def test_mp4_zero_video_dimensions_are_rejected() -> None:
    with pytest.raises(InvalidMedia):
        probe_media(mp4_with_video(0, 0))


def test_mp4_video_pixel_cap_is_enforced() -> None:
    with pytest.raises(InvalidMedia):
        probe_media(mp4_with_video(12000, 12000))


def test_bad_wav_is_rejected() -> None:
    with pytest.raises(InvalidMedia):
        probe_media(b"RIFF" + (4).to_bytes(4, "little") + b"WAVE")


def test_bad_flac_is_rejected() -> None:
    with pytest.raises(InvalidMedia):
        probe_media(b"fLaC" + b"\x00\x00\x00")


def test_adts_without_a_full_frame_is_rejected() -> None:
    with pytest.raises((InvalidMedia, UnsupportedMediaType)):
        probe_media(b"\xff\xf1\x50\x80\x00")
