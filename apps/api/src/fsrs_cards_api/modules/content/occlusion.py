"""Image Occlusion mask documents.

The ``occlusion`` field stores a small versioned JSON document rather than
rendered mask images. Coordinates are normalized fractions of the image so the
same masks render at any size. One card exists per group of shapes; an
ungrouped shape is its own group. See ``docs/architecture/image-occlusion.md``.
"""

from __future__ import annotations

import json
import math
import re
from dataclasses import dataclass
from typing import Any

from .errors import InvalidNote

OCCLUSION_VERSION = 1

MODE_HIDE_ALL_GUESS_ONE = "hide_all_guess_one"
MODE_HIDE_ONE_GUESS_ONE = "hide_one_guess_one"
MODE_HIDE_ALL_REVEAL_ALL = "hide_all_reveal_all"
OCCLUSION_MODES = frozenset(
    {
        MODE_HIDE_ALL_GUESS_ONE,
        MODE_HIDE_ONE_GUESS_ONE,
        MODE_HIDE_ALL_REVEAL_ALL,
    }
)

SHAPE_RECT = "rect"
SHAPE_ELLIPSE = "ellipse"
SHAPE_POLYGON = "polygon"
SHAPE_FREEHAND = "freehand"
SHAPE_TEXT = "text"
SHAPE_ARROW = "arrow"
OCCLUSION_SHAPE_KINDS = frozenset(
    {
        SHAPE_RECT,
        SHAPE_ELLIPSE,
        SHAPE_POLYGON,
        SHAPE_FREEHAND,
        SHAPE_TEXT,
        SHAPE_ARROW,
    }
)
# Text and arrows are annotations: they render on the card but never create
# cards of their own.
ANNOTATION_KINDS = frozenset({SHAPE_TEXT, SHAPE_ARROW})

DEFAULT_MASK_COLOR = "#ffeba2"
DEFAULT_MASK_OPACITY = 1.0
_MASK_COLOR = re.compile(r"^#[0-9a-fA-F]{6}$")

MAX_SHAPES = 300
MAX_POINTS = 500


@dataclass(frozen=True, slots=True)
class OcclusionShape:
    shape_id: str
    kind: str
    group_id: str | None
    points: tuple[tuple[float, float], ...]
    text: str | None = None
    angle: float = 0.0
    fill: str | None = None
    font_size: float | None = None

    @property
    def target_group(self) -> str:
        """The card group this shape belongs to; ungrouped shapes stand alone."""
        return self.group_id or self.shape_id

    @property
    def is_mask(self) -> bool:
        return self.kind not in ANNOTATION_KINDS


@dataclass(frozen=True, slots=True)
class OcclusionDocument:
    version: int
    mode: str
    shapes: tuple[OcclusionShape, ...]
    mask_color: str = DEFAULT_MASK_COLOR
    mask_opacity: float = DEFAULT_MASK_OPACITY


def _invalid(message: str) -> InvalidNote:
    return InvalidNote(f"image occlusion: {message}")


def _point(value: object) -> tuple[float, float]:
    if not isinstance(value, (list, tuple)) or len(value) != 2:
        raise _invalid("every point must be [x, y]")
    x, y = value
    if not isinstance(x, (int, float)) or not isinstance(y, (int, float)):
        raise _invalid("point coordinates must be numbers")
    fx, fy = float(x), float(y)
    if not (0.0 <= fx <= 1.0 and 0.0 <= fy <= 1.0):
        raise _invalid("point coordinates must be between 0 and 1")
    return (fx, fy)


def _shape(data: object, index: int) -> OcclusionShape:
    if not isinstance(data, dict):
        raise _invalid(f"shape {index} must be an object")
    shape_id = data.get("id")
    if not isinstance(shape_id, str) or not shape_id.strip():
        raise _invalid(f"shape {index} needs an id")
    kind = data.get("kind")
    if kind not in OCCLUSION_SHAPE_KINDS:
        raise _invalid(f"shape {index} has an unknown kind")
    group = data.get("group")
    if group is not None and (not isinstance(group, str) or not group.strip()):
        raise _invalid(f"shape {index} has an invalid group")
    raw_points = data.get("points")
    if not isinstance(raw_points, list) or not raw_points:
        raise _invalid(f"shape {index} needs points")
    if len(raw_points) > MAX_POINTS:
        raise _invalid(f"shape {index} has too many points")
    points = tuple(_point(point) for point in raw_points)
    if kind in (SHAPE_RECT, SHAPE_ELLIPSE) and len(points) != 2:
        raise _invalid(f"{kind} shapes need exactly two corner points")
    if kind == SHAPE_ARROW and len(points) != 2:
        raise _invalid("arrow shapes need a start and an end point")
    if kind == SHAPE_POLYGON and len(points) < 3:
        raise _invalid("polygon shapes need at least three points")
    if kind == SHAPE_FREEHAND and len(points) < 2:
        raise _invalid("freehand shapes need at least two points")
    text = data.get("text")
    if kind == SHAPE_TEXT:
        if len(points) != 1:
            raise _invalid("text shapes need exactly one point")
        if not isinstance(text, str) or not text.strip():
            raise _invalid("text shapes need text")
        text = text.strip()
    elif text is not None and not isinstance(text, str):
        raise _invalid(f"shape {index} has invalid text")
    raw_angle = data.get("angle", 0.0)
    if (
        not isinstance(raw_angle, (int, float))
        or isinstance(raw_angle, bool)
        or not math.isfinite(float(raw_angle))
    ):
        raise _invalid(f"shape {index} has an invalid angle")
    angle = float(raw_angle) % 360.0
    raw_fill = data.get("fill")
    if raw_fill is None:
        fill = None
    elif not isinstance(raw_fill, str) or _MASK_COLOR.match(raw_fill) is None:
        raise _invalid(f"shape {index} has an invalid fill")
    else:
        fill = raw_fill.lower()
    raw_font_size = data.get("font_size")
    if raw_font_size is None:
        font_size = None
    elif (
        not isinstance(raw_font_size, (int, float))
        or isinstance(raw_font_size, bool)
        or not math.isfinite(float(raw_font_size))
        or not 0.001 <= float(raw_font_size) <= 1.0
    ):
        raise _invalid(f"shape {index} has an invalid font size")
    else:
        font_size = float(raw_font_size)
    return OcclusionShape(
        shape_id=shape_id.strip(),
        kind=str(kind),
        group_id=group.strip() if isinstance(group, str) else None,
        points=points,
        text=text if isinstance(text, str) else None,
        angle=angle,
        fill=fill,
        font_size=font_size,
    )


def parse_occlusion(raw: str) -> OcclusionDocument:
    """Parse and validate the stored occlusion document."""
    try:
        data: Any = json.loads(raw)
    except (TypeError, ValueError) as error:
        raise _invalid("the mask document is not valid JSON") from error
    if not isinstance(data, dict):
        raise _invalid("the mask document must be an object")
    version = data.get("version", OCCLUSION_VERSION)
    if version != OCCLUSION_VERSION:
        raise _invalid(f"unsupported mask document version {version!r}")
    mode = data.get("mode", MODE_HIDE_ALL_GUESS_ONE)
    if mode not in OCCLUSION_MODES:
        raise _invalid(f"unknown mask mode {mode!r}")
    mask_color = data.get("mask_color", DEFAULT_MASK_COLOR)
    if not isinstance(mask_color, str) or not _MASK_COLOR.fullmatch(mask_color):
        raise _invalid("mask color must be a #rrggbb value")
    mask_opacity = data.get("mask_opacity", DEFAULT_MASK_OPACITY)
    if (
        not isinstance(mask_opacity, (int, float))
        or isinstance(mask_opacity, bool)
        or not 0.0 <= float(mask_opacity) <= 1.0
    ):
        raise _invalid("mask opacity must be between 0 and 1")
    raw_shapes = data.get("shapes")
    if not isinstance(raw_shapes, list) or not raw_shapes:
        raise _invalid("at least one mask shape is required")
    if len(raw_shapes) > MAX_SHAPES:
        raise _invalid(f"at most {MAX_SHAPES} shapes are supported")
    shapes = tuple(_shape(shape, index) for index, shape in enumerate(raw_shapes))
    ids = [shape.shape_id for shape in shapes]
    if len(set(ids)) != len(ids):
        raise _invalid("shape ids must be unique")
    if all(shape.kind in ANNOTATION_KINDS for shape in shapes):
        raise _invalid("at least one mask shape is required")
    return OcclusionDocument(
        version=version,
        mode=str(mode),
        shapes=shapes,
        mask_color=mask_color.lower(),
        mask_opacity=float(mask_opacity),
    )


def card_groups(document: OcclusionDocument) -> tuple[str, ...]:
    """Ordered card groups: first appearance in draw order.

    ``hide_all_reveal_all`` presents one card for the whole image, so it has a
    single empty target group.
    """
    if document.mode == MODE_HIDE_ALL_REVEAL_ALL:
        return ("",)
    groups: list[str] = []
    for shape in document.shapes:
        if not shape.is_mask:
            continue
        group = shape.target_group
        if group not in groups:
            groups.append(group)
    return tuple(groups)


def shapes_in_group(
    document: OcclusionDocument, group_id: str
) -> tuple[OcclusionShape, ...]:
    if group_id == "":
        return tuple(shape for shape in document.shapes if shape.is_mask)
    return tuple(
        shape
        for shape in document.shapes
        if shape.is_mask and shape.target_group == group_id
    )
