"""Generate the supplementary theme blocks for tokens.css.

One-off authoring helper, not part of the build. Each palette declares its
surfaces and brand hues; the script solves the text and status tokens so every
pair the token test checks reaches WCAG AA, then writes CSS ready to paste into
``apps/workbench/src/styles/tokens.css``.
"""

from __future__ import annotations

import colorsys
import sys

THEMES: dict[str, dict[str, object]] = {
    # ---------------------------------------------------------------- dark
    "midnight-ocean": {
        "tone": "dark",
        "s0": "#0b1b2b",
        "s1": "#081521",
        "s2": "#132a3f",
        "s3": "#1c3a54",
        "title": "#081521",
        "activity": "#06111b",
        "text": "#dce8f5",
        "secondary": "#c0d0e2",
        "muted": "#9fb4c9",
        "accent": "#38bdf8",
        "soft": "#14314a",
        "focus": "#38bdf8",
        "blue": "#38bdf8",
        "green": "#4ade80",
        "yellow": "#fbbf24",
        "orange": "#fb923c",
        "red": "#f87171",
        "teal": "#2dd4bf",
        "purple": "#a78bfa",
        "grey": "#64748b",
    },
    "emerald-grove": {
        "tone": "dark",
        "s0": "#0c1f18",
        "s1": "#081712",
        "s2": "#133026",
        "s3": "#1b4235",
        "title": "#081712",
        "activity": "#06130e",
        "text": "#d9f0e4",
        "secondary": "#b6d8c5",
        "muted": "#92b8a3",
        "accent": "#34d399",
        "soft": "#14382b",
        "focus": "#34d399",
        "blue": "#5eead4",
        "green": "#4ade80",
        "yellow": "#fde047",
        "orange": "#fdba74",
        "red": "#fca5a5",
        "teal": "#2dd4bf",
        "purple": "#c4b5fd",
        "grey": "#6b8f7c",
    },
    "royal-violet": {
        "tone": "dark",
        "s0": "#1a1230",
        "s1": "#140d26",
        "s2": "#261a45",
        "s3": "#33245c",
        "title": "#140d26",
        "activity": "#100a1f",
        "text": "#e8defa",
        "secondary": "#cdbce8",
        "muted": "#ab97c7",
        "accent": "#c084fc",
        "soft": "#2c1f52",
        "focus": "#c084fc",
        "blue": "#818cf8",
        "green": "#86efac",
        "yellow": "#fde68a",
        "orange": "#fdba74",
        "red": "#fda4af",
        "teal": "#67e8f9",
        "purple": "#d8b4fe",
        "grey": "#7c7196",
    },
    "sunset-ember": {
        "tone": "dark",
        "s0": "#2a1218",
        "s1": "#1f0c11",
        "s2": "#3a1a21",
        "s3": "#4d242c",
        "title": "#1f0c11",
        "activity": "#190a0e",
        "text": "#f6e0d8",
        "secondary": "#e4c2b6",
        "muted": "#c59c90",
        "accent": "#ff8a4c",
        "soft": "#40202a",
        "focus": "#ff8a4c",
        "blue": "#7dd3fc",
        "green": "#86efac",
        "yellow": "#fcd34d",
        "orange": "#fdba74",
        "red": "#fca5a5",
        "teal": "#5eead4",
        "purple": "#d8b4fe",
        "grey": "#9a7b72",
    },
    "sakura-night": {
        "tone": "dark",
        "s0": "#241522",
        "s1": "#1b0f1a",
        "s2": "#342031",
        "s3": "#482d43",
        "title": "#1b0f1a",
        "activity": "#160c15",
        "text": "#f3deee",
        "secondary": "#dfc2d6",
        "muted": "#be9db3",
        "accent": "#f472b6",
        "soft": "#3d2439",
        "focus": "#f472b6",
        "blue": "#93c5fd",
        "green": "#86efac",
        "yellow": "#fde68a",
        "orange": "#fdba74",
        "red": "#fda4af",
        "teal": "#5eead4",
        "purple": "#d8b4fe",
        "grey": "#8f7185",
    },
    "catppuccin-macchiato": {
        "tone": "dark",
        "s0": "#24273a",
        "s1": "#1e2030",
        "s2": "#363a4f",
        "s3": "#42465e",
        "title": "#1e2030",
        "activity": "#181926",
        "text": "#cad3f5",
        "secondary": "#b8c0e0",
        "muted": "#a5adcb",
        "accent": "#8aadf4",
        "soft": "#363a4f",
        "focus": "#8aadf4",
        "blue": "#8aadf4",
        "green": "#a6da95",
        "yellow": "#eed49f",
        "orange": "#f5a97f",
        "red": "#ed8796",
        "teal": "#8bd5ca",
        "purple": "#c6a0f6",
        "grey": "#8087a2",
    },
    "catppuccin-frappe": {
        "tone": "dark",
        "s0": "#303446",
        "s1": "#292c3c",
        "s2": "#414559",
        "s3": "#4b5068",
        "title": "#292c3c",
        "activity": "#232634",
        "text": "#c6d0f5",
        "secondary": "#b5bfe2",
        "muted": "#a5adce",
        "accent": "#8caaee",
        "soft": "#414559",
        "focus": "#8caaee",
        "blue": "#8caaee",
        "green": "#a6d189",
        "yellow": "#e5c890",
        "orange": "#ef9f76",
        "red": "#e78284",
        "teal": "#81c8be",
        "purple": "#ca9ee6",
        "grey": "#838ba7",
    },
    "rose-pine-moon": {
        "tone": "dark",
        "s0": "#232136",
        "s1": "#1f1d2e",
        "s2": "#2a273f",
        "s3": "#393552",
        "title": "#1f1d2e",
        "activity": "#191724",
        "text": "#e0def4",
        "secondary": "#c8c5e0",
        "muted": "#908caa",
        "accent": "#c4a7e7",
        "soft": "#393552",
        "focus": "#ebbcba",
        "blue": "#3e8fb0",
        "green": "#9ccfd8",
        "yellow": "#f6c177",
        "orange": "#ea9a97",
        "red": "#eb6f92",
        "teal": "#9ccfd8",
        "purple": "#c4a7e7",
        "grey": "#6e6a86",
    },
    "everforest-dark": {
        "tone": "dark",
        "s0": "#2d353b",
        "s1": "#272e33",
        "s2": "#343f44",
        "s3": "#3d484d",
        "title": "#272e33",
        "activity": "#232a2e",
        "text": "#d3c6aa",
        "secondary": "#b9c0a0",
        "muted": "#9da9a0",
        "accent": "#a7c080",
        "soft": "#3d484d",
        "focus": "#a7c080",
        "blue": "#7fbbb3",
        "green": "#a7c080",
        "yellow": "#dbbc7f",
        "orange": "#e69875",
        "red": "#e67e80",
        "teal": "#83c092",
        "purple": "#d699b6",
        "grey": "#859289",
    },
    "kanagawa": {
        "tone": "dark",
        "s0": "#1f1f28",
        "s1": "#16161d",
        "s2": "#2a2a37",
        "s3": "#363646",
        "title": "#16161d",
        "activity": "#16161d",
        "text": "#dcd7ba",
        "secondary": "#c8c093",
        "muted": "#a6a28c",
        "accent": "#7e9cd8",
        "soft": "#2a2a37",
        "focus": "#7fb4ca",
        "blue": "#7e9cd8",
        "green": "#98bb6c",
        "yellow": "#e6c384",
        "orange": "#ffa066",
        "red": "#e46876",
        "teal": "#7aa89f",
        "purple": "#957fb8",
        "grey": "#727169",
    },
    "night-owl": {
        "tone": "dark",
        "s0": "#011627",
        "s1": "#01111d",
        "s2": "#0b2942",
        "s3": "#1d3b53",
        "title": "#01111d",
        "activity": "#01111d",
        "text": "#d6deeb",
        "secondary": "#a8c0d8",
        "muted": "#8fb0c9",
        "accent": "#82aaff",
        "soft": "#1d3b53",
        "focus": "#82aaff",
        "blue": "#82aaff",
        "green": "#22da6e",
        "yellow": "#ecc48d",
        "orange": "#f78c6c",
        "red": "#ef5350",
        "teal": "#21c7a8",
        "purple": "#c792ea",
        "grey": "#637777",
    },
    "ayu-mirage": {
        "tone": "dark",
        "s0": "#1f2430",
        "s1": "#1a1e29",
        "s2": "#232834",
        "s3": "#2d3444",
        "title": "#1a1e29",
        "activity": "#1a1e29",
        "text": "#cccac2",
        "secondary": "#b0b4bd",
        "muted": "#9aa3b2",
        "accent": "#73d0ff",
        "soft": "#2d3444",
        "focus": "#73d0ff",
        "blue": "#73d0ff",
        "green": "#bae67e",
        "yellow": "#ffd173",
        "orange": "#ffcc66",
        "red": "#f28779",
        "teal": "#95e6cb",
        "purple": "#d2a6ff",
        "grey": "#707a8c",
    },
    "solarized-dark": {
        "tone": "dark",
        "s0": "#002b36",
        "s1": "#073642",
        "s2": "#0b3f4c",
        "s3": "#14495a",
        "title": "#073642",
        "activity": "#002b36",
        "text": "#93a1a1",
        "secondary": "#a9b5b0",
        "muted": "#b1bba6",
        "accent": "#268bd2",
        "soft": "#0b3f4c",
        "focus": "#268bd2",
        "blue": "#268bd2",
        "green": "#859900",
        "yellow": "#b58900",
        "orange": "#cb4b16",
        "red": "#dc322f",
        "teal": "#2aa198",
        "purple": "#6c71c4",
        "grey": "#586e75",
    },
    "github-dark": {
        "tone": "dark",
        "s0": "#0d1117",
        "s1": "#161b22",
        "s2": "#21262d",
        "s3": "#30363d",
        "title": "#161b22",
        "activity": "#010409",
        "text": "#c9d1d9",
        "secondary": "#b1bac4",
        "muted": "#9ba3ae",
        "accent": "#58a6ff",
        "soft": "#21262d",
        "focus": "#58a6ff",
        "blue": "#58a6ff",
        "green": "#3fb950",
        "yellow": "#d29922",
        "orange": "#db6d28",
        "red": "#f85149",
        "teal": "#39c5cf",
        "purple": "#bc8cff",
        "grey": "#8b949e",
    },
    "monokai": {
        "tone": "dark",
        "s0": "#272822",
        "s1": "#1e1f1c",
        "s2": "#3e3d32",
        "s3": "#49483e",
        "title": "#1e1f1c",
        "activity": "#1e1f1c",
        "text": "#f8f8f2",
        "secondary": "#d9d9cf",
        "muted": "#b8b8ae",
        "accent": "#66d9ef",
        "soft": "#3e3d32",
        "focus": "#66d9ef",
        "blue": "#66d9ef",
        "green": "#a6e22e",
        "yellow": "#e6db74",
        "orange": "#fd971f",
        "red": "#f92672",
        "teal": "#66d9ef",
        "purple": "#ae81ff",
        "grey": "#75715e",
    },
    # --------------------------------------------------------------- light
    "sky-breeze": {
        "tone": "light",
        "s0": "#f2f9ff",
        "s1": "#e6f3ff",
        "s2": "#d8ebfc",
        "s3": "#c2ddf5",
        "title": "#dcecfb",
        "activity": "#123a5c",
        "text": "#0f2c44",
        "secondary": "#21425c",
        "muted": "#33566f",
        "accent": "#0369a1",
        "soft": "#d3e9fb",
        "focus": "#0284c7",
        "blue": "#0369a1",
        "green": "#15803d",
        "yellow": "#a16207",
        "orange": "#c2410c",
        "red": "#b91c1c",
        "teal": "#0f766e",
        "purple": "#7e22ce",
        "grey": "#476579",
    },
    "mint-meadow": {
        "tone": "light",
        "s0": "#f3fbf5",
        "s1": "#e7f6ec",
        "s2": "#d9efe0",
        "s3": "#c0e3cd",
        "title": "#dff1e5",
        "activity": "#123d2a",
        "text": "#10331f",
        "secondary": "#234a33",
        "muted": "#365f48",
        "accent": "#047857",
        "soft": "#d2f0de",
        "focus": "#059669",
        "blue": "#0369a1",
        "green": "#166534",
        "yellow": "#a16207",
        "orange": "#c2410c",
        "red": "#b91c1c",
        "teal": "#0f766e",
        "purple": "#7e22ce",
        "grey": "#476b55",
    },
    "lavender-mist": {
        "tone": "light",
        "s0": "#f8f5ff",
        "s1": "#efeafc",
        "s2": "#e4dcf7",
        "s3": "#cec1ee",
        "title": "#e9e2f9",
        "activity": "#33225a",
        "text": "#261942",
        "secondary": "#3e2d60",
        "muted": "#58467c",
        "accent": "#6d28d9",
        "soft": "#e2d8f8",
        "focus": "#7c3aed",
        "blue": "#1d4ed8",
        "green": "#15803d",
        "yellow": "#a16207",
        "orange": "#c2410c",
        "red": "#be123c",
        "teal": "#0f766e",
        "purple": "#6d28d9",
        "grey": "#6f6191",
    },
    "peach-sunrise": {
        "tone": "light",
        "s0": "#fff8f1",
        "s1": "#ffefe0",
        "s2": "#fde3cd",
        "s3": "#f6ccab",
        "title": "#fde9d6",
        "activity": "#5a2a12",
        "text": "#3d1f0f",
        "secondary": "#5b3320",
        "muted": "#774a33",
        "accent": "#c2410c",
        "soft": "#fbe0c8",
        "focus": "#ea580c",
        "blue": "#0369a1",
        "green": "#15803d",
        "yellow": "#a16207",
        "orange": "#c2410c",
        "red": "#b91c1c",
        "teal": "#0f766e",
        "purple": "#7e22ce",
        "grey": "#8a6a58",
    },
    "cherry-blossom": {
        "tone": "light",
        "s0": "#fff5f8",
        "s1": "#ffeaf0",
        "s2": "#fbdce6",
        "s3": "#f3c2d3",
        "title": "#fce6ed",
        "activity": "#5b1f3a",
        "text": "#3f1426",
        "secondary": "#5d263f",
        "muted": "#7b3f59",
        "accent": "#be185d",
        "soft": "#fbdbe7",
        "focus": "#db2777",
        "blue": "#0369a1",
        "green": "#15803d",
        "yellow": "#a16207",
        "orange": "#c2410c",
        "red": "#be123c",
        "teal": "#0f766e",
        "purple": "#7e22ce",
        "grey": "#8a6174",
    },
    "rose-pine-dawn": {
        "tone": "light",
        "s0": "#faf4ed",
        "s1": "#fffaf3",
        "s2": "#f2e9e1",
        "s3": "#e4dcd3",
        "title": "#f2e9e1",
        "activity": "#575279",
        "text": "#575279",
        "secondary": "#6b6585",
        "muted": "#797593",
        "accent": "#907aa9",
        "soft": "#efe4ee",
        "focus": "#907aa9",
        "blue": "#286983",
        "green": "#56949f",
        "yellow": "#ea9d34",
        "orange": "#d7827e",
        "red": "#b4637a",
        "teal": "#56949f",
        "purple": "#907aa9",
        "grey": "#9893a5",
    },
    "everforest-light": {
        "tone": "light",
        "s0": "#fdf6e3",
        "s1": "#f4f0d9",
        "s2": "#efebd4",
        "s3": "#e6e2cc",
        "title": "#efebd4",
        "activity": "#5c6a72",
        "text": "#5c6a72",
        "secondary": "#6b7a72",
        "muted": "#7d8a7a",
        "accent": "#8da101",
        "soft": "#e8ecd7",
        "focus": "#8da101",
        "blue": "#3a94c5",
        "green": "#8da101",
        "yellow": "#dfa000",
        "orange": "#f57d26",
        "red": "#f85552",
        "teal": "#35a77c",
        "purple": "#df69ba",
        "grey": "#829181",
    },
    "ayu-light": {
        "tone": "light",
        "s0": "#fafafa",
        "s1": "#f3f4f5",
        "s2": "#eceff1",
        "s3": "#e1e5e9",
        "title": "#eceff1",
        "activity": "#5c6166",
        "text": "#5c6166",
        "secondary": "#6a7076",
        "muted": "#787f86",
        "accent": "#399ee6",
        "soft": "#e3eef9",
        "focus": "#399ee6",
        "blue": "#399ee6",
        "green": "#86b300",
        "yellow": "#f2ae49",
        "orange": "#fa8d3e",
        "red": "#f07171",
        "teal": "#4cbf99",
        "purple": "#a37acc",
        "grey": "#8a9199",
    },
    "atom-one-light": {
        "tone": "light",
        "s0": "#fafafa",
        "s1": "#f0f0f1",
        "s2": "#eaeaeb",
        "s3": "#dbdbdc",
        "title": "#eaeaeb",
        "activity": "#383a42",
        "text": "#383a42",
        "secondary": "#4b4d56",
        "muted": "#5c5f68",
        "accent": "#4078f2",
        "soft": "#e8edff",
        "focus": "#4078f2",
        "blue": "#4078f2",
        "green": "#50a14f",
        "yellow": "#c18401",
        "orange": "#d75f00",
        "red": "#e45649",
        "teal": "#0184bc",
        "purple": "#a626a4",
        "grey": "#696c77",
    },
    "gruvbox-light": {
        "tone": "light",
        "s0": "#fbf1c7",
        "s1": "#f4eccd",
        "s2": "#ebdbb2",
        "s3": "#d5c4a1",
        "title": "#ebdbb2",
        "activity": "#3c3836",
        "text": "#3c3836",
        "secondary": "#4f4a44",
        "muted": "#605a4f",
        "accent": "#076678",
        "soft": "#e8dfc0",
        "focus": "#076678",
        "blue": "#076678",
        "green": "#79740e",
        "yellow": "#b57614",
        "orange": "#af3a03",
        "red": "#9d0006",
        "teal": "#427b58",
        "purple": "#8f3f71",
        "grey": "#7c6f64",
    },
    "nord-light": {
        "tone": "light",
        "s0": "#eceff4",
        "s1": "#e5e9f0",
        "s2": "#d8dee9",
        "s3": "#c8d0e0",
        "title": "#e5e9f0",
        "activity": "#2e3440",
        "text": "#2e3440",
        "secondary": "#3d4656",
        "muted": "#4c566a",
        "accent": "#5e81ac",
        "soft": "#dce3ee",
        "focus": "#5e81ac",
        "blue": "#5e81ac",
        "green": "#6b8f5a",
        "yellow": "#a37d2f",
        "orange": "#bf7a52",
        "red": "#bf616a",
        "teal": "#4c7a7f",
        "purple": "#8b6f97",
        "grey": "#6b7283",
    },
    "quiet-light": {
        "tone": "light",
        "s0": "#f5f5f5",
        "s1": "#efefef",
        "s2": "#e8e8e8",
        "s3": "#dedede",
        "title": "#e8e8e8",
        "activity": "#333333",
        "text": "#333333",
        "secondary": "#474747",
        "muted": "#595959",
        "accent": "#4b83cd",
        "soft": "#e3ebf6",
        "focus": "#4b83cd",
        "blue": "#4b83cd",
        "green": "#448c27",
        "yellow": "#9a6b00",
        "orange": "#cc7a0a",
        "red": "#aa3731",
        "teal": "#2f8c8c",
        "purple": "#7a3e9d",
        "grey": "#6b6b6b",
    },
    "material-lighter": {
        "tone": "light",
        "s0": "#fafafa",
        "s1": "#f0f0f0",
        "s2": "#e7e7e8",
        "s3": "#d6d6d7",
        "title": "#e7e7e8",
        "activity": "#37474f",
        "text": "#2e3c43",
        "secondary": "#41525a",
        "muted": "#52646c",
        "accent": "#1e88e5",
        "soft": "#dce7f5",
        "focus": "#1e88e5",
        "blue": "#1e88e5",
        "green": "#43a047",
        "yellow": "#9a7400",
        "orange": "#fb8c00",
        "red": "#e53935",
        "teal": "#00897b",
        "purple": "#8e24aa",
        "grey": "#5f6a6d",
    },
    "blue-topaz": {
        "tone": "light",
        "s0": "#f7f9fc",
        "s1": "#eef2f8",
        "s2": "#e3eaf5",
        "s3": "#d3deee",
        "title": "#e3eaf5",
        "activity": "#24324a",
        "text": "#24324a",
        "secondary": "#34455f",
        "muted": "#445a78",
        "accent": "#2f6fb3",
        "soft": "#d9e6f7",
        "focus": "#2f6fb3",
        "blue": "#2f6fb3",
        "green": "#2e7d4f",
        "yellow": "#8a6600",
        "orange": "#b26a00",
        "red": "#c0392b",
        "teal": "#127c8c",
        "purple": "#6a4fb3",
        "grey": "#5b6b85",
    },
    "things": {
        "tone": "light",
        "s0": "#fbfaf7",
        "s1": "#f5f2ec",
        "s2": "#ece8df",
        "s3": "#ddd7ca",
        "title": "#f0ece4",
        "activity": "#3d3a33",
        "text": "#2b2a26",
        "secondary": "#403e38",
        "muted": "#55524a",
        "accent": "#2f6fd0",
        "soft": "#e8eef9",
        "focus": "#2f6fd0",
        "blue": "#2f6fd0",
        "green": "#3a6b3a",
        "yellow": "#8c6d00",
        "orange": "#a85a12",
        "red": "#b3261e",
        "teal": "#2a6a6a",
        "purple": "#6b4fa0",
        "grey": "#6b675f",
    },
}

LABELS = {
    "midnight-ocean": "Midnight Ocean",
    "emerald-grove": "Emerald Grove",
    "royal-violet": "Royal Violet",
    "sunset-ember": "Sunset Ember",
    "sakura-night": "Sakura Night",
    "sky-breeze": "Sky Breeze",
    "mint-meadow": "Mint Meadow",
    "lavender-mist": "Lavender Mist",
    "peach-sunrise": "Peach Sunrise",
    "cherry-blossom": "Cherry Blossom",
    "catppuccin-macchiato": "Catppuccin Macchiato",
    "catppuccin-frappe": "Catppuccin Frappé",
    "rose-pine-moon": "Rosé Pine Moon",
    "everforest-dark": "Everforest Dark",
    "kanagawa": "Kanagawa",
    "night-owl": "Night Owl",
    "ayu-mirage": "Ayu Mirage",
    "solarized-dark": "Solarized Dark",
    "github-dark": "GitHub Dark",
    "monokai": "Monokai",
    "rose-pine-dawn": "Rosé Pine Dawn",
    "everforest-light": "Everforest Light",
    "ayu-light": "Ayu Light",
    "atom-one-light": "Atom One Light",
    "gruvbox-light": "Gruvbox Light",
    "nord-light": "Nord Light",
    "quiet-light": "Quiet Light",
    "material-lighter": "Material Lighter",
    "blue-topaz": "Blue Topaz",
    "things": "Things",
}

AA = 4.55


def rgb(value: str) -> tuple[float, float, float]:
    raw = value.lstrip("#")
    return tuple(int(raw[index : index + 2], 16) / 255 for index in (0, 2, 4))  # type: ignore[return-value]


def hexc(color: tuple[float, float, float]) -> str:
    return "#%02x%02x%02x" % tuple(round(max(0.0, min(1.0, c)) * 255) for c in color)


def luminance(color: tuple[float, float, float]) -> float:
    def channel(value: float) -> float:
        return value / 12.92 if value <= 0.03928 else ((value + 0.055) / 1.055) ** 2.4

    return 0.2126 * channel(color[0]) + 0.7152 * channel(color[1]) + 0.0722 * channel(color[2])


def contrast(first: tuple[float, float, float], second: tuple[float, float, float]) -> float:
    low, high = sorted((luminance(first), luminance(second)))
    return (high + 0.05) / (low + 0.05)


def shift(value: str, amount: float, saturation: float | None = None) -> str:
    red, green, blue = rgb(value)
    hue, lightness, sat = colorsys.rgb_to_hls(red, green, blue)
    sat = sat if saturation is None else saturation
    return hexc(colorsys.hls_to_rgb(hue, max(0, min(1, lightness + amount)), sat))


def worst(value: str, backgrounds: list[str]) -> float:
    color = rgb(value)
    return min(contrast(color, rgb(background)) for background in backgrounds)


def solve(value: str, backgrounds: list[str], direction: float, target: float = AA) -> str:
    if worst(value, backgrounds) >= target:
        return value
    for step in range(1, 101):
        candidate = shift(value, direction * step / 100)
        if worst(candidate, backgrounds) >= target:
            return candidate
    return value


def mix(first: str, second: str, weight: float) -> str:
    a, b = rgb(first), rgb(second)
    return hexc(tuple(a[i] * (1 - weight) + b[i] * weight for i in range(3)))


def on_accent(accent: str, mode: str) -> tuple[str, str, str]:
    """Pick the button/status foreground and a hover shade that keep 4.5:1.

    Light themes follow the existing light palettes: white text on a dark
    accent. Dark themes use near-black text on the light accent.
    """
    if mode == "light":
        foreground = "#ffffff"
        usable = accent
        depth = 0.0
        while contrast(rgb(foreground), rgb(usable)) < AA and depth < 0.6:
            depth += 0.03
            usable = shift(accent, -depth)
        hover = shift(usable, -0.07)
        if contrast(rgb(foreground), rgb(hover)) < AA:
            hover = shift(usable, -0.1)
        return usable, hover, foreground
    foreground = "#16161d"
    usable = accent
    lift = 0.0
    while contrast(rgb(foreground), rgb(usable)) < AA and lift < 0.6:
        lift += 0.03
        usable = shift(accent, lift)
    hover = shift(usable, 0.05)
    if contrast(rgb(foreground), rgb(hover)) < AA:
        hover = shift(usable, -0.05)
    return usable, hover, foreground


def block(theme_id: str, spec: dict[str, object]) -> tuple[str, list[str]]:
    mode = str(spec["tone"])
    dark = mode == "dark"
    direction = 1 if dark else -1
    surfaces = [str(spec[key]) for key in ("s0", "s1", "s2", "s3")]
    sidebar = surfaces[1]
    title = str(spec["title"])
    soft = str(spec["soft"])
    accent_soft_bgs = [*surfaces, sidebar, title, soft]

    primary = solve(str(spec["text"]), accent_soft_bgs, direction, 4.6)
    secondary = solve(str(spec["secondary"]), accent_soft_bgs, direction, 4.7)
    muted = solve(str(spec["muted"]), accent_soft_bgs, direction, 4.6)
    # Keep the three levels ordered: primary most prominent, muted least.
    if dark:
        while luminance(rgb(secondary)) <= luminance(rgb(muted)) + 0.02:
            secondary = shift(secondary, 0.02)
        while luminance(rgb(primary)) <= luminance(rgb(secondary)) + 0.02:
            primary = shift(primary, 0.02)
    else:
        while luminance(rgb(secondary)) >= luminance(rgb(muted)) - 0.02:
            secondary = shift(secondary, -0.02)
        while luminance(rgb(primary)) >= luminance(rgb(secondary)) - 0.02:
            primary = shift(primary, -0.02)

    surface_bgs = surfaces[:3]
    success = solve(str(spec["green"]), surface_bgs, direction)
    warning = solve(str(spec["yellow"]), surface_bgs, direction)
    danger = solve(str(spec["red"]), surface_bgs, direction)
    accent_text = solve(str(spec["accent"]), surfaces, direction)
    accent, accent_hover, accent_fg = on_accent(str(spec["accent"]), mode)
    accent_text = solve(accent_text, surfaces, direction)
    # Status bar: the same accent/foreground pair as the primary buttons, so
    # shared components that paint --status-text on --accent stay readable.
    status_bg = accent
    status_text = accent_fg

    chart_soft = lambda color: mix(str(color), surfaces[0], 0.45)  # noqa: E731
    lines = [f'[data-theme="{theme_id}"] {{', f"  color-scheme: {mode};", ""]
    lines.append(f"  --surface-0: {surfaces[0]};")
    lines.append(f"  --surface-1: {surfaces[1]};")
    lines.append(f"  --surface-2: {surfaces[2]};")
    lines.append(f"  --surface-3: {surfaces[3]};")
    lines.append(f"  --title-bar-bg: {title};")
    lines.append(f"  --activity-bar-bg: {spec['activity']};")
    lines.append(f"  --sidebar-bg: {sidebar};")
    lines.append(f"  --status-bg: {status_bg};")
    lines.append(f"  --status-text: {status_text};")
    lines.append("")
    if dark:
        lines.append(f"  --border: {surfaces[2]};")
        lines.append(f"  --border-strong: {surfaces[3]};")
    else:
        lines.append(f"  --border: {shift(surfaces[3], -0.08)};")
        lines.append(f"  --border-strong: {shift(surfaces[3], -0.2)};")
    lines.append("")
    lines.append(f"  --text-primary: {primary};")
    lines.append(f"  --text-secondary: {secondary};")
    lines.append(f"  --text-muted: {muted};")
    lines.append("")
    lines.append(f"  --accent: {accent};")
    lines.append(f"  --accent-hover: {accent_hover};")
    lines.append(f"  --accent-soft: {soft};")
    lines.append(f"  --accent-text: {accent_text};")
    lines.append(f"  --on-accent: {accent_fg};")
    if not dark:
        activity_bg = str(spec["activity"])
        bar_fg = solve("#c1c3d1", [activity_bg], 1)
        bar_hover = shift(bar_fg, 0.12)
        bar_accent = solve(str(spec["accent"]), [activity_bg], 1, 3.0)
        lines.append(f"  --activity-bar-fg: {bar_fg};")
        lines.append(f"  --activity-bar-fg-hover: {bar_hover};")
        lines.append(f"  --activity-bar-accent: {bar_accent};")
        lines.append("  --activity-bar-border: rgb(255 255 255 / 15%);")
    lines.append(f"  --focus: {spec['focus']};")
    lines.append(f"  --success: {success};")
    lines.append(f"  --warning: {warning};")
    lines.append(f"  --danger: {danger};")
    lines.append("")
    lines.append(f"  --chart-blue: {spec['blue']};")
    lines.append(f"  --chart-blue-soft: {chart_soft(spec['blue'])};")
    lines.append(f"  --chart-green: {spec['green']};")
    lines.append(f"  --chart-green-soft: {chart_soft(spec['green'])};")
    lines.append(f"  --chart-yellow: {spec['yellow']};")
    lines.append(f"  --chart-orange: {spec['orange']};")
    lines.append(f"  --chart-red: {spec['red']};")
    lines.append(f"  --chart-red-soft: {chart_soft(spec['red'])};")
    lines.append(f"  --chart-teal: {spec['teal']};")
    lines.append(f"  --chart-purple: {spec['purple']};")
    lines.append(f"  --chart-muted: {spec['grey']};")
    lines.append("}")

    checks: list[str] = []
    for name, value_hex in (("primary", primary), ("secondary", secondary), ("muted", muted)):
        ratio = worst(value_hex, accent_soft_bgs)
        if ratio < AA:
            checks.append(f"{theme_id}: {name} {value_hex} worst {ratio:.2f}")
    for name, value_hex in (("success", success), ("warning", warning), ("danger", danger)):
        ratio = worst(value_hex, surface_bgs)
        if ratio < AA:
            checks.append(f"{theme_id}: {name} {value_hex} worst {ratio:.2f}")
    if worst(accent_text, surfaces) < AA:
        checks.append(f"{theme_id}: accent-text {accent_text}")
    if contrast(rgb(accent_fg), rgb(accent)) < AA:
        checks.append(f"{theme_id}: on-accent {accent_fg} on {accent}")
    if contrast(rgb(status_text), rgb(status_bg)) < AA:
        checks.append(f"{theme_id}: status {status_text} on {status_bg}")
    if contrast(rgb(status_text), rgb(accent_hover)) < AA or contrast(rgb(accent_fg), rgb(accent_hover)) < AA:
        checks.append(f"{theme_id}: hover {accent_hover}")
    return "\n".join(lines), checks


def main() -> None:
    output: list[str] = []
    problems: list[str] = []
    for theme_id, spec in THEMES.items():
        text, checks = block(theme_id, spec)
        output.append(text)
        problems.extend(checks)
    # Print to stdout so this helper never leaves an artifact in the workbench
    # source tree; paste the blocks into tokens.css.
    print("\n\n".join(output))
    print(f"generated {len(THEMES)} theme blocks", file=sys.stderr)
    for problem in problems:
        print("FAIL", problem, file=sys.stderr)


if __name__ == "__main__":
    main()
