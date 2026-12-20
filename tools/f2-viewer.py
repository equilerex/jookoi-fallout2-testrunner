#!/usr/bin/env python3
"""Cross-platform desktop telemetry viewer and manual controller for tools/f2.ts."""

from __future__ import annotations

import argparse
import ast
import colorsys
import ctypes
import json
import os
import queue
import re
import socket
import socketserver
import subprocess
import sys
import threading
import time
import webbrowser
import zlib
from datetime import datetime, timezone
import tkinter as tk
from pathlib import Path
from tkinter import filedialog, messagebox, ttk
from urllib.error import URLError
from urllib.request import Request, urlopen

VIEWER_IPC_PORT = 43821
MANUAL_SESSION = "manual"
SUITE_TEST = "test:ce (fork probe suite)"
MATRIX_TEST = "test:matrix (universal combat matrix)"
STAGE_MARK = " / "
LAUNCH_LAST = "Last run (folder and map)"
HOOK_NAMES = {
    0: "TOHIT", 1: "AFTERHITROLL", 2: "CALCAPCOST", 3: "DEATHANIM1", 4: "DEATHANIM2",
    5: "COMBATDAMAGE", 6: "ONDEATH", 7: "FINDTARGET", 8: "USEOBJON", 9: "REMOVEINVENOBJ",
    10: "BARTERPRICE", 11: "MOVECOST", 12: "HEXMOVEBLOCKING", 13: "HEXAIBLOCKING",
    14: "HEXSHOOTBLOCKING", 15: "HEXSIGHTBLOCKING", 16: "ITEMDAMAGE", 17: "AMMOCOST",
    18: "USEOBJ", 19: "KEYPRESS", 20: "MOUSECLICK", 21: "USESKILL", 22: "STEAL",
    23: "WITHINPERCEPTION", 24: "INVENTORYMOVE", 25: "INVENWIELD", 26: "ADJUSTFID",
    27: "COMBATTURN", 28: "CARTRAVEL", 29: "SETGLOBALVAR", 30: "RESTTIMER",
    31: "GAMEMODECHANGE", 32: "USEANIMOBJ", 33: "EXPLOSIVETIMER", 34: "DESCRIPTIONOBJ",
    35: "USESKILLON", 36: "ONEXPLOSION", 37: "SUBCOMBATDAMAGE", 38: "SETLIGHTING",
    39: "SNEAK", 40: "STDPROCEDURE", 41: "STDPROCEDURE_END", 42: "TARGETOBJECT",
    43: "ENCOUNTER", 44: "ADJUSTPOISON", 45: "ADJUSTRADS", 46: "ROLLCHECK",
    47: "BESTWEAPON", 48: "CANUSEWEAPON", 61: "BUILDSFXWEAPON",
}
# Argument names per hook, in order. Source: .agents/skills/jookoi-fallout2-modder/assets/hooks.tsv.
HOOK_ARGUMENTS = {
    0: ("hit chance", "attacker", "target", "body part", "source tile", "hit mode", "use distance", "uncapped chance"),
    1: ("roll", "attacker", "target", "body part", "hit chance"),
    2: ("critter", "hit mode", "aimed attack", "default AP cost", "weapon"),
    3: ("weapon", "attacker", "target", "damage"),
    4: ("weapon", "attacker", "target", "damage", "death animation"),
    5: ("defender", "attacker", "defender damage", "attacker damage", "defender flags", "attacker flags", "weapon", "body part", "damage multiplier", "bullets hit", "knockback", "hit mode", "attack data"),
    6: ("critter",),
    7: ("attacker", "candidate 1", "candidate 2", "candidate 3", "candidate 4"),
    8: ("target", "user", "object"),
    9: ("owner", "item", "count", "reason", "destination"),
    10: ("critter", "target", "default value", "requested goods", "caps", "goods value", "offered goods", "offered cost", "offers button", "party member"),
    11: ("critter", "hexes", "default AP cost"),
    12: ("critter", "tile", "elevation", "blocker"),
    13: ("critter", "tile", "elevation", "blocker"),
    14: ("critter", "tile", "elevation", "blocker"),
    15: ("critter", "tile", "elevation", "blocker"),
    16: ("minimum damage", "maximum damage", "weapon", "attacker", "hit mode", "melee attack"),
    17: ("weapon", "bullets", "ammo used", "check type"),
    18: ("user", "object"),
    19: ("pressed", "DIK code", "virtual key"),
    20: ("pressed", "button"),
    21: ("user", "target", "skill", "item bonus"),
    22: ("thief", "target", "item", "planting", "quantity"),
    23: ("watcher", "target", "engine result", "call type"),
    24: ("slot", "item", "replaced item"),
    25: ("critter", "item", "slot", "wielding", "removing"),
    26: ("vanilla FID", "modified FID"),
    27: ("turn event", "critter", "after load"),
    28: ("car speed", "fuel use"),
    29: ("global", "value"),
    30: ("game time", "rest event", "hours", "minutes"),
    31: ("exiting", "previous mode"),
    32: ("user", "object", "animation"),
    33: ("delay", "object", "engine result"),
    34: ("target",),
    35: ("user", "target", "skill"),
    36: ("explosion event", "attacker", "target tile", "check tile", "object", "target", "check flag"),
    37: ("attacker", "target", "weapon", "hit mode", "rounds", "armor DR", "armor DT", "bonus damage", "damage multiplier", "difficulty", "damage", "attack data"),
    38: ("object", "intensity", "radius"),
    39: ("sneak result", "duration", "critter"),
    40: ("procedure number", "owner", "caller", "is end", "target", "parameter"),
    41: ("procedure number", "owner", "caller", "is end", "target", "parameter"),
    42: ("hover or click", "target validity", "target"),
    43: ("encounter event", "map", "special", "table", "entry"),
    44: ("critter", "poison"),
    45: ("critter", "radiation"),
    46: ("roll event", "roll result", "roll chance", "bonus", "difficulty"),
    47: ("attacker", "best weapon", "first choice", "second choice", "target"),
    48: ("critter", "weapon", "hit mode", "engine result"),
    61: ("effect type", "weapon", "hit mode", "target"),
}
# Hook arguments that go to a feed column instead of the description.
HOOK_ARGUMENT_COLUMNS = {
    "attacker": "source", "critter": "source", "user": "source", "thief": "source", "watcher": "source", "owner": "source",
    "target": "target", "defender": "target", "source tile": "tile", "target tile": "tile", "tile": "tile",
}
PID_TYPE_NAMES = {
    0: "item", 1: "critter", 2: "scenery", 3: "wall", 4: "tile", 5: "misc",
}
HIT_MODES = {
    0: "left weapon primary", 1: "left weapon secondary", 2: "right weapon primary", 3: "right weapon secondary",
    4: "punch", 5: "kick", 6: "left weapon reload", 7: "right weapon reload", 8: "strong punch",
    9: "hammer punch", 10: "haymaker", 11: "jab", 12: "palm strike", 13: "piercing strike",
    14: "strong kick", 15: "snap kick", 16: "power kick", 17: "hip kick", 18: "hook kick", 19: "piercing kick",
}
HOOK_TRACE = re.compile(r"hook:\s*(\d+)\s*\.\s*scripts:\s*(\d+)\s*\.\s*args:\s*(\[.*?\])\s*\.\s*returns:\s*(\[.*?\])", re.IGNORECASE | re.DOTALL)


# Palette of the dependency graph viewer (jookoi-fallout2-modder/assets).
# Feed columns: (id, heading, width, max_chars, stretches). Fixed columns clip at max_chars so tab stops stay aligned; Description wraps.
FEED_COLUMNS = (
    ("time", "Time", 115, 17, False), ("kind", "Type", 135, 18, False), ("source", "Source", 165, 22, False),
    ("target", "Target", 110, 14, False), ("tile", "Tile", 55, 6, False), ("result", "Result", 120, 16, False),
    ("count", "Count", 70, 9, False), ("description", "Description", 200, 0, True),
)


def feed_row(**cells) -> tuple[str, ...]:
    return tuple(str(cells.get(column[0], "")).replace("\t", " ").replace("\n", " ") for column in FEED_COLUMNS)


def format_feed_line(values: tuple[str, ...]) -> str:
    formatted: list[str] = []
    for value, (_col, _title, _width, max_chars, _stretch) in zip(values, FEED_COLUMNS):
        text = str(value).replace("\t", " ").replace("\n", " ")
        if max_chars and len(text) > max_chars:
            text = text[:max_chars - 1] + "…"
        formatted.append(text)
    return "\t".join(formatted)


BG, PLATE, RAISED, INPUT, EDGE = "#080808", "#121212", "#1a1a18", "#0b0b0b", "#2c2a22"
TEXT, DIM, OLIVE = "#f2f0e8", "#a3a293", "#b5a020"
AMBER, AMBER_BRIGHT, AMBER_FILL, AMBER_EDGE = "#e3b61a", "#ffd229", "#2b2408", "#7a630c"
BLUE, BLUE_EDGE, BLUE_FILL = "#9fd2ff", "#3b6e96", "#14202a"
UI_FONT, BOLD_FONT, MONO_FONT = ("Tahoma", 10), ("Tahoma", 10, "bold"), ("Consolas", 10)
MONO_BOLD_FONT, ERROR_FONT = ("Consolas", 10, "bold"), ("Consolas", 11, "bold")
UNEXPECTED_LOG_RE = re.compile(
    r"error during execution|undefined opcode|script error|something went wrong with a ranged attack sequence|\bfatal\b|\bexception\b|\bassert\b",
    re.IGNORECASE,
)

# Unique foreground color per event type on #080808 dark background.
# Red (#ff5252 on #381010) is reserved strictly for unexpected errors, crashes, hangs, and test failures ("bad").
EVENT_TYPE_COLORS: dict[str, str] = {
    # Dialogue, floats, messages, audio, logs
    "dialog": "#62e87d",           # Pip-Boy green
    "float": "#f5d84c",            # Fallout yellow
    "popup": "#ffe878",            # Pale lemon gold
    "monitor": "#d9c566",          # Warm amber-gold
    "music": "#d89cf6",            # Soft orchid
    "log": "#94a9c4",              # Cool slate blue

    # Movement, teleportation, navigation
    "teleport": "#c084fc",         # Vivid purple
    "map": "#a87ffb",              # Medium violet
    "travel": "#b695f8",           # Periwinkle violet
    "path": "#7fd49b",             # Meadow green
    "point": "#a3b5fc",            # Soft indigo
    "center": "#91a4f0",           # Periwinkle
    "toward": "#8498e6",           # Cornflower
    "action-done": "#79a8ba",      # Slate teal

    # Combat events
    "attack": "#f28c45",           # Rust orange
    "combat start": "#ff9e57",     # Bright tangerine
    "combat end": "#d99b52",       # Warm bronze
    "flee": "#e6ae65",             # Ochre sand

    # World & state changes
    "variable": "#5fd4e8",         # Vault-Tec cyan
    "branch": "#7dd3fc",           # Light sky blue
    "door opened": "#6ee7b7",      # Mint green
    "door closed": "#4db89c",      # Seafoam teal
    "level up": "#a3e635",         # Lime green
    "checkpoint": "#38bdf8",       # Cerulean
    "patched": "#fbbf24",          # Amber gold

    # State inspection & character queries
    "observe": "#86ba98",          # Muted sage
    "state": "#6cc4d6",            # Aqua
    "state_delta": "#59b5c4",      # Deep cyan
    "actions": "#7db5df",          # Powder blue
    "action_result": "#69a6d4",    # Steel azure
    "gvar": "#66cdaa",             # Medium aquamarine
    "mvar": "#5cc29b",             # Jade mint
    "stat": "#9cc8e0",             # Ice blue
    "skill": "#8bbfd3",            # Glacier blue
    "skill_add": "#78d1a2",        # Spring green
    "perk": "#b7d889",             # Pistachio
    "traits": "#a6cc78",           # Moss green
    "editor": "#c4b482",           # Khaki sand
    "slot": "#afa7c8",             # Dusty lilac
    "speed": "#e8d27c",            # Champagne
    "seed_rng": "#d4b483",         # Warm tan
    "control": "#e6a6d6",          # Rose orchid
    "eval": "#63d2b7",             # Turquoise
    "eval-done": "#54b8a0",        # Teal
    "trace_branch": "#98b7d2",     # Horizon blue
    "loaded": "#a8e3b1",           # Pastel green
    "hello": "#b4c3d0",            # Silver blue
    "heartbeat": "#8d9aae",        # Cool pewter
    "screenshot-done": "#c9b39a",  # Warm taupe

    # Script hooks & engine hooks (every hook gets its own distinct color)
    "script hook": "#80c7d4",      # Cerulean mist
    "hook setlighting": "#f0b86e", # Warm beige-orange (lighting/daylight)
    "hook setglobalvar": "#4cc9f0",# Electric cyan
    "hook tohit": "#f4a261",       # Sandy orange
    "hook afterhitroll": "#eda86c",# Apricot
    "hook calcapcost": "#e0b579",  # Buff gold
    "hook deathanim1": "#df9678",  # Terracotta peach
    "hook deathanim2": "#d68c72",  # Clay rose
    "hook combatdamage": "#eb8a4f",# Copper orange
    "hook ondeath": "#e39582",     # Dusty coral
    "hook findtarget": "#cfa776",  # Camel
    "hook useobjon": "#8fd9a8",    # Soft emerald
    "hook removeinvenobj": "#b6c982", # Olive lime
    "hook barterprice": "#e3c567", # Brass gold
    "hook movecost": "#78c6b5",    # Lagoon teal
    "hook hexmoveblocking": "#8db8a8", # Eucalyptus
    "hook hexaiblocking": "#82ad9e",   # Pine mist
    "hook hexshootblocking": "#9bc29e",# Lichen
    "hook hexsightblocking": "#a5c799",# Sage leaf
    "hook itemdamage": "#e89d58",  # Marigold copper
    "hook ammocost": "#d9a962",    # Mustard brass
    "hook useobj": "#7fd4ae",      # Sea mint
    "hook keypress": "#94c4fc",    # Periwinkle sky
    "hook mouseclick": "#7cb1f4",  # Azure sky
    "hook useskill": "#74d4c6",    # Mint aqua
    "hook steal": "#c79ce8",       # Wisteria
    "hook withinperception": "#8faac4", # Steel mist
    "hook inventorymove": "#c4cf80",   # Chartreuse mist
    "hook invenwield": "#d1c977",  # Pale olive gold
    "hook adjustfid": "#c6a4e8",   # Lavender
    "hook combatturn": "#f2a65a",  # Tangerine gold
    "hook cartravel": "#a799f2",   # Iris violet
    "hook resttimer": "#b8b0de",   # Soft periwinkle
    "hook gamemodechange": "#b990ff",  # Bright lavender
    "hook useanimobj": "#8cd4c0",  # Seafoam
    "hook explosivetimer": "#f59e56",  # Flame amber
    "hook descriptionobj": "#b5d1a8",  # Celadon
    "hook useskillon": "#68ccb8",  # Jade cyan
    "hook onexplosion": "#f5934c", # Ember orange
    "hook subcombatdamage": "#e59255", # Rust amber
    "hook sneak": "#9fa8da",       # Twilight indigo
    "hook stdprocedure": "#88b8d6",# Slate sky
    "hook stdprocedure_end": "#7ba9c7",# Dusky sky
    "hook targetobject": "#e6b873",# Honey ochre
    "hook encounter": "#c996e0",   # Amethyst mist
    "hook adjustpoison": "#9be06c",# Acid green
    "hook adjustrads": "#c8e858",  # Rad yellow-green
    "hook rollcheck": "#80c4e8",   # Ice cyan
    "hook bestweapon": "#d9a273",  # Cinnamon
    "hook canuseweapon": "#cca078",# Warm sand
    "hook buildsfxweapon": "#e3a688",  # Peach bronze

    # Runner, commands, warnings, lifecycle
    "command": "#93b5e1",          # Default command blue
    "cmd:teleport": "#c084fc",     # Vivid purple (matches teleport)
    "cmd:click": "#7ec8f2",        # Bright sky
    "cmd:mouse": "#72bae8",        # Soft azure
    "cmd:key": "#a3b8f5",          # Light indigo
    "cmd:eval": "#63d2b7",         # Turquoise (matches eval)
    "cmd:observe": "#86ba98",      # Muted sage (matches observe)
    "cmd:speed": "#e8d27c",        # Champagne (matches speed)
    "cmd:slot": "#afa7c8",         # Dusty lilac (matches slot)
    "cmd:center": "#91a4f0",       # Periwinkle (matches center)
    "cmd:point": "#a3b5fc",        # Soft indigo (matches point)
    "cmd:toward": "#8498e6",       # Cornflower (matches toward)
    "cmd:set_gvar": "#66cdaa",     # Aquamarine
    "cmd:get_gvar": "#75d4b4",     # Light aquamarine
    "cmd:set_mvar": "#5cc29b",     # Jade mint
    "cmd:get_mvar": "#6bcba6",     # Light jade
    "cmd:set_stat": "#9cc8e0",     # Ice blue
    "cmd:get_stat": "#aad2e8",     # Pale ice blue
    "cmd:get_skill": "#8bbfd3",    # Glacier blue
    "cmd:skill_add": "#78d1a2",    # Spring green
    "cmd:get_perk": "#b7d889",     # Pistachio
    "cmd:get_traits": "#a6cc78",   # Moss green
    "cmd:set_traits": "#9bc46c",   # Fern green
    "cmd:read_state": "#6cc4d6",   # Aqua
    "cmd:state_delta": "#59b5c4",  # Deep cyan
    "cmd:list_actions": "#7db5df", # Powder blue
    "cmd:perform_action": "#69a6d4",   # Steel azure
    "cmd:path_query": "#7fd49b",   # Meadow green
    "cmd:screenshot": "#c9b39a",   # Warm taupe
    "cmd:seed_rng": "#d4b483",     # Warm tan
    "cmd:control": "#e6a6d6",      # Rose orchid
    "cmd:editor": "#c4b482",       # Khaki sand
    "cmd:trace_branch": "#98b7d2", # Horizon blue
    "cmd:hello": "#b4c3d0",        # Silver blue
    "cmd:loaded": "#a8e3b1",       # Pastel green
    "intent": "#74b9ff",           # Bright sky blue
    "run": "#68a8e8",              # Cobalt sky
    "runner": "#8ab4d6",           # Steel blue
    "suite": "#64b5f6",            # Azure
    "test result": "#80d8ff",      # Light cyan
    "expected error": "#78b4c8",   # Calm teal-blue (intentional negative test)
    "expected-errors": "#78b4c8",  # Calm teal-blue (expected-error rule declaration)
    "warning": "#f0a83a",          # Amber
    "error": "#f59e0b",            # Deep amber (soft refusal, not crash red)
    "issue": "#e89b3c",            # Marigold
    "unreadable": "#d98a4e",       # Burnt ochre
    "exit": "#a39e93",             # Warm stone
    "record": "#b8b5ad",           # Neutral parchment
    "details": "#9a9588",          # Soft warm stone
}


def event_color_for(key: str) -> str:
    """Return a unique, readable foreground color for an event type key on #080808."""
    normalized = key.strip().casefold()
    if normalized in EVENT_TYPE_COLORS:
        return EVENT_TYPE_COLORS[normalized]
    # Deterministic fallback across hues [24°, 336°], avoiding error-red near 0°/360°.
    digest = zlib.crc32(normalized.encode("utf-8"))
    hue_deg = 24.0 + (digest % 312)
    sat = 0.52 + ((digest >> 9) % 24) / 100.0
    light = 0.68 + ((digest >> 16) % 10) / 100.0
    r, g, b = colorsys.hls_to_rgb(hue_deg / 360.0, light, sat)
    return f"#{int(r * 255):02x}{int(g * 255):02x}{int(b * 255):02x}"


class TypeFilter:
    """Multi-select drop-down. New types are added in place, so an open list is never rebuilt."""

    def __init__(self, root: tk.Tk, parent: tk.Widget, on_change, px) -> None:
        self.root, self.on_change, self.px = root, on_change, px
        self.variables: dict[str, tk.BooleanVar] = {}
        self.boxes: dict[str, ttk.Checkbutton] = {}
        self.default_checked = True
        self.button = ttk.Button(parent, text="Types: all  ▾", command=self.toggle)
        self.panel = tk.Frame(root, background=PLATE, highlightbackground=AMBER_EDGE, highlightthickness=1)
        self.query = tk.StringVar()
        self.search = ttk.Entry(self.panel, textvariable=self.query, font=UI_FONT)
        self.search.pack(fill="x", padx=px(6), pady=(px(6), 0))
        self.query.trace_add("write", lambda *_args: self._repack())
        actions = ttk.Frame(self.panel, style="Plate.TFrame", padding=px(6))
        actions.pack(fill="x")
        ttk.Button(actions, text="All", command=lambda: self.set_all(True)).pack(side="left", fill="x", expand=True)
        ttk.Button(actions, text="None", command=lambda: self.set_all(False)).pack(side="left", fill="x", expand=True, padx=(px(6), 0))
        self.canvas = tk.Canvas(self.panel, background=PLATE, highlightthickness=0, width=px(260), height=px(100))
        scroll = ttk.Scrollbar(self.panel, orient="vertical", command=self.canvas.yview)
        self.canvas.configure(yscrollcommand=scroll.set)
        scroll.pack(side="right", fill="y")
        self.canvas.pack(side="left", fill="both", expand=True)
        self.list = ttk.Frame(self.canvas, style="Plate.TFrame", padding=(px(6), 0))
        self.canvas.create_window(0, 0, window=self.list, anchor="nw")
        self.list.bind("<Configure>", lambda _event: self.canvas.configure(scrollregion=self.canvas.bbox("all")))
        root.bind_all("<Button-1>", self._click_outside, add="+")
        root.bind_all("<Escape>", lambda _event: self.close(), add="+")
        root.bind_all("<MouseWheel>", self._wheel, add="+")

    def selected(self) -> set[str]:
        return {kind for kind in self.boxes if self.variables[kind].get()}

    def sync(self, kinds: set[str], replace_list: bool = False) -> None:
        if replace_list:
            for kind in set(self.boxes) - kinds:
                self.boxes.pop(kind).destroy()
        new = kinds - set(self.boxes)
        for kind in sorted(new):
            variable = self.variables.setdefault(kind, tk.BooleanVar(value=self.default_checked))
            box = ttk.Checkbutton(self.list, text=kind, variable=variable, style="Plate.TCheckbutton", command=self._changed)
            self.boxes[kind] = box
        if new:
            self._repack()
        self._label()
        if new and self.panel.winfo_ismapped():
            self._fit()

    def _matches(self) -> list[str]:
        needle = self.query.get().strip().casefold()
        return [kind for kind in sorted(self.boxes) if needle in kind.casefold()]

    def _repack(self) -> None:
        for box in self.boxes.values():
            box.pack_forget()
        for kind in self._matches():
            self.boxes[kind].pack(anchor="w", fill="x")
        self.canvas.yview_moveto(0)
        if self.panel.winfo_ismapped():
            self._fit()

    def set_all(self, checked: bool) -> None:
        """All and None act on the searched types. Without a search they also cover types still to come."""
        if not self.query.get().strip():
            self.default_checked = checked
        for kind in self._matches() if self.query.get().strip() else self.variables:
            self.variables[kind].set(checked)
        self._changed()

    def toggle(self) -> None:
        if self.panel.winfo_ismapped():
            self.close()
            return
        self.query.set("")
        self.root.update_idletasks()
        x = self.button.winfo_rootx() - self.root.winfo_rootx()
        y = self.button.winfo_rooty() - self.root.winfo_rooty() + self.button.winfo_height()
        self._fit()
        self.canvas.yview_moveto(0)
        self.panel.place(x=x, y=y)
        self.panel.lift()
        self.search.focus_set()

    def _fit(self) -> None:
        """Grow the list to its content, up to the bottom of the window."""
        self.root.update_idletasks()
        top = self.button.winfo_rooty() - self.root.winfo_rooty() + self.button.winfo_height()
        room = self.root.winfo_height() - top - self.px(70)
        self.canvas.configure(height=max(self.px(60), min(self.list.winfo_reqheight(), room)))

    def close(self) -> None:
        self.panel.place_forget()

    def _changed(self) -> None:
        self._label()
        self.on_change()

    def _label(self) -> None:
        count = len(self.selected())
        self.button.configure(text=f"Types: {'all' if count == len(self.boxes) else f'{count}/{len(self.boxes)}'}  ▾")

    def _inside(self, widget) -> bool:
        return str(widget).startswith(str(self.panel))

    def _click_outside(self, event) -> None:
        if event.widget is not self.button and not self._inside(event.widget):
            self.close()

    def _wheel(self, event) -> None:
        if self._inside(event.widget) and self.list.winfo_reqheight() > self.canvas.winfo_height():
            self.canvas.yview_scroll(-1 if event.delta > 0 else 1, "units")


class SearchableSelect:
    """Single-select drop-down with a live search filter, matching the Wasteland bunker palette."""

    def __init__(self, root: tk.Tk, parent: tk.Widget, variable: tk.StringVar, px, max_chars: int = 28) -> None:
        self.root, self.variable, self.px, self.max_chars = root, variable, px, max_chars
        self.values: list[str] = []
        self.filtered: list[str] = []
        self.button = ttk.Button(parent, text="▾", command=self.toggle)
        self.panel = tk.Frame(root, background=PLATE, highlightbackground=AMBER_EDGE, highlightthickness=1)
        search_bar = ttk.Frame(self.panel, style="Plate.TFrame", padding=(px(6), px(6), px(6), px(4)))
        search_bar.pack(fill="x")
        ttk.Label(search_bar, text="Filter", style="Plate.TLabel").pack(side="left", padx=(0, px(6)))
        self.query = tk.StringVar()
        self.search = ttk.Entry(search_bar, textvariable=self.query, font=UI_FONT)
        self.search.pack(side="left", fill="x", expand=True)
        self.query.trace_add("write", lambda *_args: self._refilter())
        list_frame = tk.Frame(self.panel, background=INPUT)
        list_frame.pack(fill="both", expand=True, padx=px(6), pady=(0, px(6)))
        self.listbox = tk.Listbox(
            list_frame,
            background=INPUT,
            foreground=TEXT,
            selectbackground=AMBER_FILL,
            selectforeground=AMBER_BRIGHT,
            activestyle="none",
            highlightthickness=0,
            borderwidth=0,
            exportselection=False,
            font=UI_FONT,
        )
        scroll = ttk.Scrollbar(list_frame, orient="vertical", command=self.listbox.yview)
        self.listbox.configure(yscrollcommand=scroll.set)
        scroll.pack(side="right", fill="y")
        self.listbox.pack(side="left", fill="both", expand=True)
        self.variable.trace_add("write", lambda *_args: self._sync_label())
        self.search.bind("<Down>", lambda _event: self._move(1))
        self.search.bind("<Up>", lambda _event: self._move(-1))
        self.search.bind("<Return>", lambda _event: self._pick_selected())
        self.listbox.bind("<Return>", lambda _event: self._pick_selected())
        self.listbox.bind("<ButtonRelease-1>", lambda _event: self._pick_selected())
        root.bind_all("<Button-1>", self._click_outside, add="+")
        root.bind_all("<Escape>", lambda _event: self.close(), add="+")
        root.bind_all("<MouseWheel>", self._wheel, add="+")

    def set_values(self, values: list[str]) -> None:
        self.values = list(values)
        if self.variable.get() not in self.values:
            self.variable.set(self.values[0] if self.values else "")
        self._sync_label()
        if self.panel.winfo_ismapped():
            self._refilter()

    def _sync_label(self) -> None:
        text = self.variable.get() or "(none)"
        if len(text) > self.max_chars:
            text = text[: self.max_chars - 1].rstrip() + "…"
        self.button.configure(text=f"{text}  ▾")

    def _refilter(self) -> None:
        terms = self.query.get().strip().casefold().split()
        if terms:
            self.filtered = [v for v in self.values if all(t in v.casefold() for t in terms)]
        else:
            self.filtered = list(self.values)
        self.listbox.delete(0, "end")
        for item in self.filtered:
            self.listbox.insert("end", item)
        if self.filtered:
            current = self.variable.get()
            index = self.filtered.index(current) if not terms and current in self.filtered else 0
            self.listbox.selection_set(index)
            self.listbox.see(index)

    def _move(self, delta: int) -> str:
        if not self.filtered:
            return "break"
        sel = self.listbox.curselection()
        index = (sel[0] + delta) if sel else 0
        index = max(0, min(len(self.filtered) - 1, index))
        self.listbox.selection_clear(0, "end")
        self.listbox.selection_set(index)
        self.listbox.see(index)
        return "break"

    def _pick_selected(self) -> str:
        sel = self.listbox.curselection()
        if sel and 0 <= sel[0] < len(self.filtered):
            self.variable.set(self.filtered[sel[0]])
        elif self.filtered:
            self.variable.set(self.filtered[0])
        self.close()
        return "break"

    def toggle(self) -> None:
        if self.panel.winfo_ismapped():
            self.close()
            return
        self.query.set("")
        self._refilter()
        self.root.update_idletasks()
        bx = self.button.winfo_rootx() - self.root.winfo_rootx()
        by = self.button.winfo_rooty() - self.root.winfo_rooty()
        bw = min(max(self.button.winfo_width(), self.px(280)), self.px(400))
        bh = self.button.winfo_height()
        root_h = self.root.winfo_height()
        space_above = by - self.px(12)
        space_below = root_h - (by + bh) - self.px(12)
        panel_h = min(self.px(320), max(space_above, space_below, self.px(160)))
        if space_below >= panel_h or space_below >= space_above:
            y = by + bh
        else:
            y = max(self.px(6), by - panel_h)
        self.panel.place(x=bx, y=y, width=bw, height=panel_h)
        self.panel.lift()
        self.search.focus_set()

    def close(self) -> None:
        self.panel.place_forget()

    def _inside(self, widget) -> bool:
        return str(widget).startswith(str(self.panel))

    def _click_outside(self, event) -> None:
        if event.widget is not self.button and not self._inside(event.widget):
            self.close()

    def _wheel(self, event) -> None:
        if self._inside(event.widget):
            self.listbox.yview_scroll(-3 if event.delta > 0 else 3, "units")


class ViewerRequestHandler(socketserver.StreamRequestHandler):
    def handle(self) -> None:
        try:
            line = self.rfile.readline(65537)
            request = json.loads(line.decode("utf-8"))
            if request.get("protocol") != "f2-viewer-v1":
                return
            self.server.viewer_requests.put(request)
            self.wfile.write(b"F2VIEWER\n")
        except (OSError, ValueError, AttributeError):
            return


class ViewerServer(socketserver.ThreadingTCPServer):
    allow_reuse_address = False
    daemon_threads = True

    def __init__(self) -> None:
        self.viewer_requests: queue.Queue = queue.Queue()
        super().__init__(("127.0.0.1", VIEWER_IPC_PORT), ViewerRequestHandler)


class F2Viewer:
    def __init__(self, root: tk.Tk, workspace: Path, preferred_session_file: Path | None, server: ViewerServer) -> None:
        self.root = root
        self.root.title("Fallout 2 Runner Viewer")
        self.server = server
        self.settings_path = Path.home() / ".f2-viewer.json"
        try:
            self.settings = json.loads(self.settings_path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            self.settings = {}
        scale = self.root.winfo_fpixels("1i") / 96
        self.px = lambda value: round(value * scale)
        self.root.geometry(str(self.settings.get("geometry", f"{self.px(1180)}x{self.px(820)}+60+40")))
        self.root.minsize(self.px(900), self.px(660))
        self.topmost = tk.BooleanVar(value=bool(self.settings.get("topmost", True)))
        self._apply_topmost()
        self.root.protocol("WM_DELETE_WINDOW", self.close)
        self.root.after(400, self._offer_setup)
        self.preferred_session_file = preferred_session_file.resolve() if preferred_session_file else None
        if self.preferred_session_file and self.preferred_session_file.exists():
            try:
                session_data = json.loads(self.preferred_session_file.read_text(encoding="utf-8"))
                if session_data.get("record"):
                    self.preferred_session_file = Path(session_data["record"]).resolve()
            except (OSError, ValueError):
                pass
        self.records: list[tuple[str, dict]] = []
        self.offset = 0
        self.pending = b""
        self._record_reset = False
        self.record_path: Path | None = None
        self.session: dict | None = None
        self.session_metadata_path: Path | None = None
        self.known_sessions: dict[str, dict] = {}
        self.last_size = 0
        self.worker_results: queue.Queue = queue.Queue()

        self.workspace = tk.StringVar(value=str(workspace))
        self.pid_names: dict[int, str] = {}
        self._load_pid_catalog()
        self.session_choice = tk.StringVar()
        self.filter_text = tk.StringVar()
        self._found_sessions: list[tuple[str, Path]] = []
        self._search_job: str | None = None
        self._feed_rows: list[dict] = []
        self._active_line: int | None = None
        self._expected_errors: list[dict] = []
        self._configured_tags: set[str] = set()
        self._hook_groups: dict[tuple[str, str], dict] = {}
        self._single_hooks: dict[tuple[str, str], dict] = {}
        self._visible_records: list[tuple[str, dict]] = []
        self.follow = tk.BooleanVar(value=True)
        self.paused = tk.BooleanVar(value=False)
        self.show_perception_hooks = tk.BooleanVar(value=False)
        self.key_choice = tk.StringVar(value="Toggle cursor (m)")
        self.wait_choice = tk.StringVar(value="1 second")
        self.target_choice = tk.StringVar()
        self.observed_targets: dict[str, tuple[int, int]] = {}
        self.status_text = tk.StringVar(value="Choose a session or open a session.jsonl file.")
        self.launch_choice = tk.StringVar(value=str(self.settings.get("target", LAUNCH_LAST)))
        self._starting = False
        self._after_start: list = []
        self._test_run = 0
        self.runner_offset = 0
        self._test_process: subprocess.Popen | None = None
        self._replacing_records: set[str] = set()
        self.mode = tk.StringVar(value="observe")
        self.speed_choice = tk.StringVar(value="1000%")
        self._speed_modified = False
        self.test_choice = tk.StringVar()
        self.item_name = tk.StringVar()
        self.item_count = tk.StringVar(value="1")
        self.enemy_name = tk.StringVar()
        self.enemy_count = tk.StringVar(value="1")
        self.xp_amount = tk.StringVar(value="1000")
        self.caps_amount = tk.StringVar(value="1000")
        self.spawnable_items: dict[str, int] = {}
        self.spawnable_enemies: dict[str, int] = {}
        self._enemy_spawn_slot = 0

        self._apply_theme()
        self._build_ui()
        self._apply_dark_title_bar()
        self.refresh_sessions()
        self.root.after(500, self._poll_file)
        self.root.after(100, self._drain_results)
        self.root.after(2000, self._refresh_sessions)
        self.root.after(250, self._receive_viewer_requests)

    def _apply_theme(self) -> None:
        px = self.px
        self.root.configure(background=BG)
        style = ttk.Style(self.root)
        try:
            style.theme_use("clam")
        except tk.TclError:
            pass
        style.configure(".", background=BG, foreground=TEXT, font=UI_FONT, bordercolor=EDGE, lightcolor=EDGE, darkcolor=EDGE, troughcolor=BG, focuscolor=AMBER_BRIGHT)
        style.configure("Plate.TFrame", background=PLATE)
        style.configure("Plate.TLabel", background=PLATE, foreground=DIM)
        style.configure("Title.TLabel", background=PLATE, foreground=AMBER, font=("Tahoma", 13, "bold"))
        style.configure("Status.TLabel", background=PLATE, foreground=DIM, padding=(px(10), px(4)))
        style.configure("Empty.TLabel", foreground=DIM, font=("Tahoma", 11))
        style.configure("Section.TLabel", foreground=OLIVE, font=BOLD_FONT)
        style.configure("TButton", background=RAISED, foreground=AMBER, bordercolor=AMBER_EDGE, lightcolor=RAISED, darkcolor=RAISED, padding=(px(12), px(5)), font=BOLD_FONT, anchor="center")
        style.map("TButton", background=[("pressed", AMBER_FILL), ("active", BLUE_FILL)], foreground=[("active", BLUE)], bordercolor=[("focus", AMBER_BRIGHT), ("active", BLUE_EDGE)], lightcolor=[("active", BLUE_FILL)], darkcolor=[("active", BLUE_FILL)])
        for name in ("TEntry", "TCombobox"):
            style.configure(name, fieldbackground=INPUT, background=RAISED, foreground=TEXT, insertcolor=AMBER_BRIGHT, arrowcolor=AMBER, lightcolor=INPUT, padding=(px(8), px(5)))
            style.map(name, bordercolor=[("focus", AMBER_BRIGHT)], fieldbackground=[("readonly", INPUT)], foreground=[("readonly", TEXT)], selectbackground=[("readonly", INPUT)], selectforeground=[("readonly", TEXT)])
        for option, value in (("background", PLATE), ("foreground", TEXT), ("selectBackground", AMBER_FILL), ("selectForeground", AMBER_BRIGHT)):
            self.root.option_add(f"*TCombobox*Listbox.{option}", value)
        for name, background in (("TCheckbutton", BG), ("Plate.TCheckbutton", PLATE)):
            style.configure(name, background=background, foreground=TEXT, padding=(px(4), px(4)), indicatorbackground=INPUT, indicatorforeground=AMBER_BRIGHT, indicatorsize=px(13), indicatormargin=(0, 0, px(6), 0))
            style.map(name, background=[("active", BLUE_FILL)], foreground=[("active", BLUE)], indicatorbackground=[("pressed", AMBER_FILL), ("selected", AMBER_FILL)])
        style.configure("Treeview", background=BG, fieldbackground=BG, foreground=TEXT, rowheight=px(26), borderwidth=0, font=MONO_FONT)
        style.configure("Treeview.Heading", background=RAISED, foreground=OLIVE, relief="flat", padding=(px(8), px(5)), font=BOLD_FONT)
        style.map("Treeview", background=[("selected", AMBER_FILL)], foreground=[("selected", AMBER_BRIGHT)])
        style.map("Treeview.Heading", background=[("active", BLUE_FILL)], foreground=[("active", BLUE)])
        style.configure("Vertical.TScrollbar", background=EDGE, troughcolor=BG, bordercolor=BG, lightcolor=EDGE, darkcolor=EDGE, arrowcolor=OLIVE, arrowsize=px(13), gripcount=0)
        style.map("Vertical.TScrollbar", background=[("active", AMBER_EDGE)])
        style.configure("TPanedwindow", background=BG)
        style.configure("Sash", sashthickness=px(8), gripcount=0)

    def _apply_dark_title_bar(self) -> None:
        try:
            self.root.update_idletasks()
            window = ctypes.windll.user32.GetParent(self.root.winfo_id())
            ctypes.windll.dwmapi.DwmSetWindowAttribute(window, 20, ctypes.byref(ctypes.c_int(1)), 4)
        except (AttributeError, OSError):
            pass

    def _menu(self, parent: tk.Widget) -> tk.Menu:
        return tk.Menu(parent, tearoff=0, background=PLATE, foreground=TEXT, activebackground=BLUE_FILL, activeforeground=BLUE, borderwidth=0, font=UI_FONT)

    def _text_box(self, parent: tk.Widget, height: int) -> tk.Text:
        return tk.Text(parent, height=height, width=1, wrap="word", font=MONO_FONT, state="disabled", background=INPUT, foreground=TEXT,
                       selectbackground=AMBER_FILL, selectforeground=AMBER_BRIGHT, borderwidth=0, highlightthickness=0, padx=self.px(8), pady=self.px(6))

    def _build_ui(self) -> None:
        px = self.px

        # Header: hazard stripe, session picker, workspace.
        stripe = tk.Canvas(self.root, height=px(6), background=INPUT, highlightthickness=0)
        stripe.pack(fill="x")

        def draw_stripe(event) -> None:
            stripe.delete("all")
            step, height = px(14), px(6)
            for x in range(-height, event.width + step, step):
                stripe.create_polygon(x, height, x + height, 0, x + height + step // 2, 0, x + step // 2, height, fill="#c99d0d", outline="")

        stripe.bind("<Configure>", draw_stripe)
        header = ttk.Frame(self.root, style="Plate.TFrame", padding=(px(10), px(8)))
        header.pack(fill="x")
        header.columnconfigure(1, weight=1)
        ttk.Label(header, text="F2 RUNNER", style="Title.TLabel").grid(row=0, column=0, rowspan=2, padx=(0, px(16)))
        self.session_box = ttk.Combobox(header, textvariable=self.session_choice, state="readonly", font=UI_FONT)
        self.session_box.grid(row=0, column=1, sticky="ew")
        self.session_box.bind("<<ComboboxSelected>>", lambda _event: self.select_session())
        ttk.Button(header, text="Open JSONL…", command=self.open_record).grid(row=0, column=2, columnspan=2, sticky="ew", padx=(px(6), 0))
        workspace = ttk.Entry(header, textvariable=self.workspace, font=UI_FONT)
        workspace.grid(row=1, column=1, sticky="ew", pady=(px(6), 0))
        workspace.bind("<Return>", lambda _event: (self._load_pid_catalog(), self.refresh_sessions()))
        ttk.Button(header, text="Browse…", command=self.choose_workspace).grid(row=1, column=2, padx=(px(6), 0), pady=(px(6), 0))
        ttk.Button(header, text="Refresh", command=self.refresh_sessions).grid(row=1, column=3, padx=(px(6), 0), pady=(px(6), 0))

        run_bar = ttk.Frame(self.root, style="Plate.TFrame", padding=(px(10), 0, px(10), px(6)))
        run_bar.pack(fill="x")
        launch_row = ttk.Frame(run_bar, style="Plate.TFrame")
        launch_row.pack(fill="x")
        ttk.Label(launch_row, text="Game", width=7, style="Plate.TLabel").pack(side="left")
        self.launch_box = ttk.Combobox(launch_row, textvariable=self.launch_choice, state="readonly", width=26, font=UI_FONT, postcommand=self._load_targets)
        self.launch_box.pack(side="left")
        ttk.Button(launch_row, text="Start game", command=self.start_requested).pack(side="left", padx=(px(6), 0))
        ttk.Button(launch_row, text="Stop game", command=self.stop_game).pack(side="left", padx=(px(6), 0))
        ttk.Button(launch_row, text="Set up folders…", command=self.open_setup).pack(side="left", padx=(px(6), 0))

        test_row = ttk.Frame(run_bar, style="Plate.TFrame")
        test_row.pack(fill="x", pady=(px(6), 0))
        ttk.Label(test_row, text="Test", width=7, style="Plate.TLabel").pack(side="left")
        self.test_box = ttk.Combobox(test_row, textvariable=self.test_choice, state="readonly", width=44, font=UI_FONT, postcommand=self._load_tests)
        self.test_box.pack(side="left")
        self.run_button = ttk.Button(test_row, text="Run test", command=self.run_test)
        self.run_button.pack(side="left", padx=(px(6), 0))
        ttk.Button(test_row, text="Runner usage", command=self.open_runner_usage).pack(side="left", padx=(px(6), 0))
        self.video_speed = tk.StringVar(value="100%")
        self.video_button = ttk.Button(test_row, text="Record video", command=self.toggle_video)
        self.video_button.pack(side="left", padx=(px(12), 0))
        ttk.Combobox(test_row, textvariable=self.video_speed, width=7, values=("100%", "200%", "400%", "1000%")).pack(side="left", padx=px(6))
        self.launch_choice.trace_add("write", lambda *_: self._load_tests())
        self._load_tests()

        mode_row = ttk.Frame(self.root, style="Plate.TFrame", padding=(px(10), 0, px(10), px(8)))
        mode_row.pack(fill="x")
        self.manual_button = tk.Button(
            mode_row, text="MANUAL OVERRIDE", command=self.request_manual,
            font=("Tahoma", 11, "bold"), padx=px(12), pady=px(4), borderwidth=0,
            highlightthickness=1, highlightbackground=AMBER_EDGE,
            background=RAISED, foreground=AMBER, activebackground=AMBER, activeforeground=BG,
            disabledforeground=BG, cursor="hand2",
        )
        self.manual_button.pack(side="left")
        self.mode_label = ttk.Label(mode_row, style="Plate.TLabel")
        self.mode_label.pack(side="left", padx=(px(12), 0))
        ttk.Button(mode_row, text="Set", command=self.apply_speed).pack(side="right", padx=(px(6), 0))
        self.speed_box = ttk.Combobox(mode_row, textvariable=self.speed_choice, width=7, values=("100%", "200%", "400%", "600%", "1000%"), font=UI_FONT)
        self.speed_box.pack(side="right", padx=(px(6), 0))
        self.speed_box.bind("<<ComboboxSelected>>", lambda _event: self.apply_speed())
        self.speed_box.bind("<Return>", lambda _event: self.apply_speed())
        ttk.Label(mode_row, text="Speed", style="Plate.TLabel").pack(side="right")
        self._show_mode("observe")

        # Bottom parts are packed before the feed so a small window shrinks the feed only.
        ttk.Label(self.root, textvariable=self.status_text, style="Status.TLabel", anchor="w").pack(side="bottom", fill="x")
        control = ttk.Frame(self.root, padding=(px(10), 0, px(10), px(8)))
        control.pack(side="bottom", fill="x")

        filters = ttk.Frame(self.root, padding=(px(10), px(8)))
        filters.pack(fill="x")
        ttk.Label(filters, text="Search").pack(side="left")
        search = ttk.Entry(filters, textvariable=self.filter_text, width=30, font=UI_FONT)
        search.pack(side="left", padx=(px(6), px(8)))
        search.bind("<Escape>", lambda _event: self.filter_text.set(""))
        self.filter_text.trace_add("write", lambda *_args: self._schedule_search())
        self.types = TypeFilter(self.root, filters, self.render_records, px)
        self.types.button.pack(side="left", padx=(0, px(12)))
        ttk.Checkbutton(filters, text="Perception hooks", variable=self.show_perception_hooks, command=self.render_records).pack(side="left")
        ttk.Checkbutton(filters, text="Always on top", variable=self.topmost, command=self._apply_topmost).pack(side="right")
        ttk.Checkbutton(filters, text="Pause tail", variable=self.paused, command=self._update_status).pack(side="right", padx=(0, px(8)))
        ttk.Checkbutton(filters, text="Follow latest", variable=self.follow, command=self._follow_latest_changed).pack(side="right", padx=(0, px(8)))

        panes = ttk.Panedwindow(self.root, orient="vertical")
        panes.pack(fill="both", expand=True, padx=px(10), pady=(0, px(8)))

        stream_frame = ttk.Frame(panes)
        panes.add(stream_frame, weight=2)
        tab_stops: list[int] = []
        offset = 0
        for _column, _title, width, _minimum, _stretch in FEED_COLUMNS[:-1]:
            offset += px(width)
            tab_stops.append(offset)
        header_row = ttk.Frame(stream_frame)
        header_row.pack(fill="x")
        self.stream_header = tk.Text(
            header_row, height=1, width=1, wrap="none", font=MONO_BOLD_FONT, state="normal",
            background=PLATE, foreground=DIM, selectbackground=AMBER_FILL, selectforeground=AMBER_BRIGHT,
            borderwidth=0, highlightthickness=0, padx=px(8), pady=px(4), tabs=tuple(tab_stops),
            cursor="xterm", takefocus=0,
        )
        self.stream_header.insert("1.0", format_feed_line(tuple(title for _column, title, *_ in FEED_COLUMNS)))
        self.stream_header.configure(state="disabled")
        self.stream_header.pack(side="left", fill="x", expand=True)

        body_frame = ttk.Frame(stream_frame)
        body_frame.pack(fill="both", expand=True)
        self.stream = tk.Text(
            body_frame, height=10, width=1, wrap="word", font=MONO_FONT, state="disabled",
            background=INPUT, foreground=TEXT, selectbackground=AMBER_FILL, selectforeground=AMBER_BRIGHT,
            borderwidth=0, highlightthickness=0, padx=px(8), pady=px(4), tabs=tuple(tab_stops),
            spacing3=px(2), cursor="xterm",
        )
        # Hanging indent aligns wrapped Description continuations under the Description column.
        self.stream.tag_configure("feed_wrap", lmargin2=tab_stops[-1])
        # Fallout-inspired feed colors: red is reserved strictly for unexpected errors/failures.
        # Every individual event type gets its own color tag configured on demand via _ensure_type_tag.
        self.stream.tag_configure("bad", foreground="#ff5252", background="#381010", font=ERROR_FONT)
        self.stream.tag_configure("ok", foreground="#5ee877", background="#0f2414", font=MONO_BOLD_FONT)
        self._configured_tags = {"bad", "ok", "feed_wrap"}
        yscroll = ttk.Scrollbar(body_frame, orient="vertical", command=self.stream.yview)
        self.stream.configure(yscrollcommand=yscroll.set)
        yscroll.pack(side="right", fill="y")
        self.stream.pack(side="left", fill="both", expand=True)
        self.empty_label = ttk.Label(body_frame, style="Empty.TLabel")
        self.stream.bind("<ButtonRelease-1>", self._on_stream_cursor, add="+")
        self.stream.bind("<KeyRelease-Up>", self._on_stream_cursor, add="+")
        self.stream.bind("<KeyRelease-Down>", self._on_stream_cursor, add="+")
        self.stream.bind("<Control-c>", self.copy_feed_selection)
        self.stream.bind("<Control-C>", self.copy_feed_selection)
        self.stream.bind("<Control-a>", self.select_all_feed)
        self.stream.bind("<Control-A>", self.select_all_feed)
        # Only the user's own scrolling switches "Follow latest".
        for widget in (self.stream, yscroll):
            for event in ("<MouseWheel>", "<Button-4>", "<Button-5>", "<ButtonRelease-1>", "<KeyRelease-Up>", "<KeyRelease-Down>", "<KeyRelease-Prior>", "<KeyRelease-Next>", "<KeyRelease-Home>", "<KeyRelease-End>"):
                widget.bind(event, lambda _event: self.root.after(50, self._read_follow_position), add="+")
        self.feed_menu = self._menu(stream_frame)
        self.feed_menu.add_command(label="Copy selected text", command=self.copy_feed_selection)
        self.feed_menu.add_command(label="Copy row summary", command=self.copy_row_summary)
        self.feed_menu.add_command(label="Copy raw event record(s)", command=self.copy_selected_records)
        self.stream.bind("<Button-3>", self._show_feed_menu)
        self.stream.bind("<Control-Button-1>", self._show_feed_menu)

        event_box = ttk.Frame(panes)
        panes.add(event_box, weight=1)
        detail_tools = ttk.Frame(event_box)
        detail_tools.pack(fill="x", pady=(0, px(4)))
        ttk.Label(detail_tools, text="SELECTED EVENT", style="Section.TLabel").pack(side="left")
        ttk.Button(detail_tools, text="Copy record", command=self.copy_selected_records).pack(side="right")
        ttk.Button(detail_tools, text="Copy text", command=self.copy_detail_selection).pack(side="right", padx=(0, px(6)))
        self.details = self._text_box(event_box, 4)
        detail_scroll = ttk.Scrollbar(event_box, orient="vertical", command=self.details.yview)
        self.details.configure(yscrollcommand=detail_scroll.set)
        detail_scroll.pack(side="right", fill="y")
        self.details.pack(fill="both", expand=True)
        self.details.bind("<Control-c>", self.copy_detail_selection)
        self.details.bind("<Control-C>", self.copy_detail_selection)
        self.details_menu = self._menu(event_box)
        self.details_menu.add_command(label="Copy selected text", command=self.copy_detail_selection)
        self.details_menu.add_command(label="Copy all details", command=self.copy_all_details)
        self.details.bind("<Button-3>", self._show_details_menu)
        self.details.bind("<Control-Button-1>", self._show_details_menu)

        self._build_controls(control)

    def _build_controls(self, control: ttk.Frame) -> None:
        px = self.px
        scroll_wrap = ttk.Frame(control)
        canvas = tk.Canvas(scroll_wrap, background=BG, highlightthickness=0, borderwidth=0)
        scrollbar = ttk.Scrollbar(scroll_wrap, orient="vertical", command=canvas.yview)
        canvas.configure(yscrollcommand=scrollbar.set)
        scrollbar.pack(side="right", fill="y")
        canvas.pack(side="left", fill="both", expand=True)
        body = ttk.Frame(canvas)
        body_window = canvas.create_window(0, 0, window=body, anchor="nw")

        def sync_controls(_event=None) -> None:
            canvas.configure(scrollregion=canvas.bbox("all"))
            req = body.winfo_reqheight()
            root_h = self.root.winfo_height()
            cap = max(px(140), int(root_h * 0.42)) if root_h > px(300) else px(260)
            target = min(req, cap)
            if target > 0 and canvas.winfo_reqheight() != target:
                canvas.configure(height=target)

        body.bind("<Configure>", sync_controls)
        canvas.bind("<Configure>", lambda event: canvas.itemconfigure(body_window, width=event.width))
        self.root.bind("<Configure>", sync_controls, add="+")

        def on_wheel(event) -> None:
            if not scroll_wrap.winfo_ismapped():
                return
            widget = str(event.widget)
            if not widget.startswith(str(scroll_wrap)):
                return
            if widget.startswith(str(self.result_label)):
                return
            if body.winfo_reqheight() > canvas.winfo_height():
                canvas.yview_scroll(-1 if event.delta > 0 else 1, "units")

        self.root.bind_all("<MouseWheel>", on_wheel, add="+")

        def toggle() -> None:
            if scroll_wrap.winfo_manager():
                scroll_wrap.pack_forget()
                heading.configure(text="▸ Manual control")
            else:
                scroll_wrap.pack(fill="x", pady=(px(6), 0))
                heading.configure(text="▾ Manual control")
                sync_controls()

        heading = ttk.Button(control, text="▾ Manual control", command=toggle)
        heading.pack(anchor="w")
        scroll_wrap.pack(fill="x", pady=(px(6), 0))

        toolbar = ttk.Frame(body)
        toolbar.pack(fill="x")
        for column, (label, key) in enumerate((("Observe", None), ("Status", None), ("Toggle cursor", "m"), ("Inventory", "i"), ("Skilldex", "s"), ("Switch hands", "b"), ("Attack mode", "n"), ("End turn", "space"))):
            action = self.send_status if label == "Status" else (lambda: self.send_command("observe")) if key is None else (lambda chosen=key: self.send_key(chosen))
            ttk.Button(toolbar, text=label, command=action).grid(row=0, column=column, padx=(0 if column == 0 else px(6), 0), sticky="ew")
            toolbar.columnconfigure(column, weight=1, uniform="toolbar")

        target_row = ttk.Frame(body)
        target_row.pack(fill="x", pady=(px(6), 0))
        ttk.Label(target_row, text="Target", width=7).pack(side="left")
        self.target_box = ttk.Combobox(target_row, textvariable=self.target_choice, state="readonly", width=34, values=[], font=UI_FONT)
        self.target_box.pack(side="left")
        ttk.Button(target_row, text="Use / move to target", command=self.click_selected_target).pack(side="left", padx=(px(6), 0))
        self.target_choice.set("Press Observe to list targets")

        item_row = ttk.Frame(body)
        item_row.pack(fill="x", pady=(px(6), 0))
        ttk.Label(item_row, text="Item", width=7).pack(side="left")
        self.item_box = SearchableSelect(self.root, item_row, self.item_name, self.px, max_chars=28)
        self.item_box.button.pack(side="left")
        ttk.Label(item_row, text="Count").pack(side="left", padx=(px(10), 0))
        ttk.Entry(item_row, textvariable=self.item_count, width=5, font=UI_FONT).pack(side="left", padx=(px(6), 0))
        ttk.Button(item_row, text="Spawn item", command=self.spawn_item).pack(side="left", padx=(px(6), 0))

        enemy_row = ttk.Frame(body)
        enemy_row.pack(fill="x", pady=(px(6), 0))
        ttk.Label(enemy_row, text="Enemy", width=7).pack(side="left")
        self.enemy_box = SearchableSelect(self.root, enemy_row, self.enemy_name, self.px, max_chars=28)
        self.enemy_box.button.pack(side="left")
        ttk.Label(enemy_row, text="Count").pack(side="left", padx=(px(10), 0))
        ttk.Entry(enemy_row, textvariable=self.enemy_count, width=5, font=UI_FONT).pack(side="left", padx=(px(6), 0))
        ttk.Button(enemy_row, text="Spawn enemy", command=self.spawn_enemy).pack(side="left", padx=(px(6), 0))
        self._load_spawnable()

        player_row = ttk.Frame(body)
        player_row.pack(fill="x", pady=(px(6), 0))
        ttk.Label(player_row, text="Player", width=7).pack(side="left")
        ttk.Button(player_row, text="Refill AP", command=self.refill_ap).pack(side="left")
        ttk.Button(player_row, text="Heal full", command=self.heal_full).pack(side="left", padx=(px(6), px(18)))
        ttk.Label(player_row, text="XP").pack(side="left")
        ttk.Entry(player_row, textvariable=self.xp_amount, width=7, font=UI_FONT).pack(side="left", padx=(px(6), 0))
        ttk.Button(player_row, text="Give XP", command=self.give_xp).pack(side="left", padx=(px(6), px(18)))
        ttk.Label(player_row, text="Caps").pack(side="left")
        ttk.Entry(player_row, textvariable=self.caps_amount, width=7, font=UI_FONT).pack(side="left", padx=(px(6), 0))
        ttk.Button(player_row, text="Give caps", command=self.give_caps).pack(side="left", padx=(px(6), 0))

        key_row = ttk.Frame(body)
        key_row.pack(fill="x", pady=(px(6), 0))
        key_options = ("Toggle cursor (m)", "Open inventory (i)", "Take all (a)", "Open skilldex (s)", "Switch hands (b)", "Change attack mode (n)", "End turn (space)", "Town map (t)", "Enter", "Escape", "Up", "Down", "Left", "Right", "Dialog choice 1", "Dialog choice 2", "Dialog choice 3", "Dialog choice 4", "Dialog choice 5", "Dialog choice 6", "Dialog choice 7", "Dialog choice 8", "Dialog choice 9")
        ttk.Label(key_row, text="Key", width=7).pack(side="left")
        ttk.Combobox(key_row, textvariable=self.key_choice, state="readonly", width=26, values=key_options, font=UI_FONT).pack(side="left")
        ttk.Button(key_row, text="Press key", command=self.send_selected_key).pack(side="left", padx=(px(6), px(24)))
        ttk.Label(key_row, text="Wait").pack(side="left", padx=(0, px(8)))
        ttk.Combobox(key_row, textvariable=self.wait_choice, state="readonly", width=12, values=("1 second", "2 seconds", "5 seconds", "10 seconds"), font=UI_FONT).pack(side="left")
        ttk.Button(key_row, text="Wait", command=self.wait_selected).pack(side="left", padx=(px(6), 0))

        self.result_label = self._text_box(body, 3)
        self.result_label.pack(fill="x", pady=(px(6), 0))

    def _show_mode(self, mode: str) -> None:
        self.mode.set(mode)
        if mode == "manual":
            self.manual_button.configure(text="MANUAL ACTIVE", state="disabled", background=AMBER, foreground=BG, cursor="arrow")
            self.mode_label.configure(text="Manual override active: you play directly. Start a new test or game to reset.")
        else:
            self.manual_button.configure(text="MANUAL OVERRIDE", state="normal", background=RAISED, foreground=AMBER, cursor="hand2")
            self.mode_label.configure(text="Watching. Tests and agents drive the game.")

    def request_manual(self) -> None:
        if self.mode.get() == "manual":
            return
        if not self._use_live_session():
            self.start_game(lambda: self.set_manual(True))
            return
        self.set_manual(True)

    def set_manual(self, on: bool) -> None:
        self._show_mode("manual" if on else "observe")
        if on and not self._speed_modified:
            self.speed_choice.set("400%")
        self.send_request({"command": "manual", "arguments": ["on" if on else "off"], "options": {}})

    def toggle_video(self) -> None:
        action = "off" if self.session and self.session.get("video") else "on"
        speed = self.video_speed.get().strip().rstrip("%")
        self.send_request({"command": "video", "arguments": [action], "options": {"speed": speed}})

    def apply_speed(self) -> None:
        raw = self.speed_choice.get().strip().rstrip("%").strip()
        if not raw.isdigit() or not 100 <= int(raw) <= 1000:
            messagebox.showinfo("Speed", "Enter a speed from 100 to 1000 (%).")
            return
        percent = int(raw)
        self._speed_modified = True
        self.speed_choice.set(f"{percent}%")
        if self._use_live_session():
            self.send_request({"command": "speed", "arguments": [str(percent)], "options": {}})

    def stop_game(self) -> None:
        if self._use_live_session():
            self.send_request({"command": "stop", "arguments": [], "options": {}})

    def _local_config_file(self) -> Path:
        return Path(self.workspace.get()).expanduser() / "f2.local.json"

    def _read_local_config(self) -> dict:
        try:
            return json.loads(self._local_config_file().read_text(encoding="utf-8"))
        except FileNotFoundError:
            return {}

    def save_target(self, name: str, game_dir: str, engine: str, compiler: str, headers: str = "") -> str:
        """Write one target to f2.local.json, keeping the rest. Returns why it could not, or nothing."""
        if not name:
            return "Give the target a name, such as vanilla."
        if not (Path(game_dir) / "master.dat").is_file():
            return "That game folder has no master.dat. Pick a folder with a copy of Fallout 2."
        if not Path(engine).is_file():
            return "Pick the engine program (fallout2-ce)."
        if compiler and not Path(compiler).is_file():
            return "The compiler file does not exist."
        if headers and not Path(headers).is_dir():
            return "The script headers folder does not exist."
        try:
            local = self._read_local_config()
        except (OSError, ValueError) as exc:
            return f"f2.local.json cannot be read, fix it first: {exc}"
        workspace = self._local_config_file().parent.resolve()
        engine_path = Path(engine).resolve()
        saved_engine = (engine_path.relative_to(workspace) if engine_path.is_relative_to(workspace) else engine_path).as_posix()
        local.setdefault("profiles", {}).setdefault(name, {}).update(gameDir=Path(game_dir).as_posix(), engineExe=saved_engine)
        local.setdefault("gameDir", Path(game_dir).as_posix())
        local.setdefault("engineExe", saved_engine)
        if compiler:
            local["compiler"] = Path(compiler).as_posix()
        if headers:
            local["headers"] = Path(headers).as_posix()
        try:
            self._local_config_file().write_text(json.dumps(local, indent=2) + "\n", encoding="utf-8")
        except OSError as exc:
            return str(exc)
        return ""

    def open_setup(self, target: str = "") -> None:
        try:
            local = self._read_local_config()
        except (OSError, ValueError) as exc:
            messagebox.showerror("Set up folders", f"f2.local.json cannot be read, fix it first: {exc}")
            return
        profiles = local.get("profiles", {})
        workspace = self._local_config_file().parent
        window = tk.Toplevel(self.root)
        window.title("Set up folders")
        if self.root.winfo_viewable():  # a window transient to a hidden one stays hidden
            window.transient(self.root)
        window.attributes("-topmost", True)
        frame = ttk.Frame(window, padding=self.px(10))
        frame.pack(fill="both", expand=True)
        name, game, engine, compiler, headers = (tk.StringVar() for _ in range(5))

        def absolute(value: str) -> str:
            return os.path.normpath(workspace / value) if value else ""

        def show(*_args) -> None:
            profile = profiles.get(name.get(), {})
            game.set(absolute(profile.get("gameDir", "")))
            engine.set(absolute(profile.get("engineExe") or local.get("engineExe") or "engine/fallout2-ce.exe"))

        def browse(variable: tk.StringVar, folder: bool) -> None:
            pick = filedialog.askdirectory if folder else filedialog.askopenfilename
            chosen = pick(parent=window, initialdir=os.path.dirname(variable.get()) or str(workspace))
            if chosen:
                variable.set(os.path.normpath(chosen))

        ttk.Label(frame, text="Target").grid(row=0, column=0, sticky="w")
        box = ttk.Combobox(frame, textvariable=name, values=list(profiles), font=UI_FONT)
        box.grid(row=0, column=1, sticky="we", pady=2)
        box.bind("<<ComboboxSelected>>", show)
        rows = (("Game folder (a copy, tests write into it)", game, True),
                ("Engine (fallout2-ce)", engine, False),
                ("SSL compiler (for test scripts)", compiler, False),
                ("sfall script headers (for test scripts)", headers, True))
        for row, (label, variable, folder) in enumerate(rows, start=1):
            ttk.Label(frame, text=label).grid(row=row, column=0, sticky="w", padx=(0, self.px(8)))
            ttk.Entry(frame, textvariable=variable, width=70, font=UI_FONT).grid(row=row, column=1, sticky="we", pady=2)
            ttk.Button(frame, text="Browse…", command=lambda v=variable, f=folder: browse(v, f)).grid(row=row, column=2, padx=(self.px(6), 0))
        frame.columnconfigure(1, weight=1)
        name.set(target or ("vanilla" if "vanilla" in profiles or not profiles else next(iter(profiles))))
        compiler.set(absolute(local.get("compiler", "")))
        headers.set(absolute(local.get("headers", "")))
        show()

        def save() -> None:
            problem = self.save_target(name.get().strip(), game.get().strip(), engine.get().strip(), compiler.get().strip(), headers.get().strip())
            if problem:
                messagebox.showerror("Set up folders", problem, parent=window)
                return
            self.launch_choice.set(name.get().strip())
            self._set_output(f"Saved target {name.get().strip()} to {self._local_config_file()}")
            window.destroy()

        ttk.Button(frame, text="Save", command=save).grid(row=5, column=1, sticky="e", pady=(self.px(8), 0))
        return window

    def _has_game(self, target: str) -> bool:
        """Whether this target's saved game folder is still there."""
        try:
            saved = self._read_local_config().get("profiles", {}).get(target, {}).get("gameDir")
        except (OSError, ValueError, AttributeError):
            return False
        return bool(saved) and (self._local_config_file().parent / saved / "master.dat").is_file()

    def _offer_setup(self) -> None:
        """Open the folder window when no saved target has a game, as on a fresh checkout."""
        try:
            targets = self._read_local_config().get("profiles", {})
        except (OSError, ValueError, AttributeError):
            targets = {}
        if not any(self._has_game(target) for target in targets):
            self.open_setup()

    def _needs_folder(self, arguments: list[str]) -> bool:
        """Ask for the folder instead of failing, when the game to start has none."""
        if "--profile" not in arguments:
            return False
        target = arguments[arguments.index("--profile") + 1]
        if self._has_game(target):
            return False
        self._set_output(f"No game folder for {target}. Pick it, save, then start again.")
        self.open_setup(target)
        return True

    def _load_targets(self) -> None:
        """One start target per profile in f2.local.json, which holds each mod's game folder and engine."""
        try:
            local = json.loads((Path(self.workspace.get()).expanduser() / "f2.local.json").read_text(encoding="utf-8"))
            profiles = list(local.get("profiles", {}))
        except (OSError, ValueError, AttributeError):
            profiles = []
        self.launch_box.configure(values=[LAUNCH_LAST, *(profiles or ["vanilla"])])

    @staticmethod
    def _record_run(record: Path) -> dict:
        try:
            with record.open(encoding="utf-8", errors="replace") as stream:
                return json.loads(stream.readline()).get("run") or {}
        except (OSError, ValueError, AttributeError):
            return {}

    def _selected_profile(self) -> str:
        choice = self.launch_choice.get()
        if choice != LAUNCH_LAST:
            return choice
        record = self._last_record()
        if not record:
            return "vanilla"
        run = self._record_run(record)
        if run.get("profile"):
            return run["profile"]
        game = run.get("gameDir") or str(record.parents[2])
        return next((name for name in self._read_local_config().get("profiles", {})
                     if self._session_matches_profile({"gameDir": game}, name)), "")

    def _load_tests(self) -> None:
        selected = self._selected_profile()
        folder = Path(self.workspace.get()).expanduser() / "specs"
        specs = []
        for path in folder.rglob("*.json"):
            try:
                spec = json.loads(path.read_text(encoding="utf-8"))
            except (OSError, ValueError):
                continue
            if not isinstance(spec, dict):
                continue
            picker = spec.get("picker")
            if isinstance(picker, dict) and picker.get("include") and isinstance(spec.get("start"), dict) and spec.get("steps"):
                profile = str(spec.get("profile") or "vanilla")
                if profile != selected:
                    continue
                label = str(picker.get("label") or spec.get("name") or path.stem)
                relative = path.relative_to(folder.parent).as_posix()
                specs.append((profile, label, relative))
        # Only explicitly curated specs appear; diagnostic status is made clear in its label.
        self.tests = {f"{mod} · {label}": (mod, path) for mod, label, path in sorted(specs)}
        if selected == "vanilla":
            self.tests[f"vanilla · {SUITE_TEST}"] = ("vanilla", SUITE_TEST)
            self.tests[f"vanilla · {MATRIX_TEST}"] = ("vanilla", MATRIX_TEST)
        self.run_button.configure(state="normal" if self.tests else "disabled")
        self.test_box.configure(values=list(self.tests))
        if self.test_choice.get() not in self.tests:
            self.test_choice.set(next(iter(self.tests), "No tests for this game"))

    def open_runner_usage(self) -> None:
        self._open_workspace_doc("USAGE.md", "Runner usage")

    def _open_workspace_doc(self, relative_path: str, title: str) -> None:
        path = Path(self.workspace.get()).expanduser() / relative_path
        if not path.is_file():
            messagebox.showerror(title, f"File not found:\n{path}")
            return
        try:
            webbrowser.open(path.resolve().as_uri())
        except OSError as exc:
            messagebox.showerror(title, f"Could not open the file:\n{exc}")

    @staticmethod
    def _suite_stages(workspace: Path) -> list[str]:
        """Ask the suite itself, so a new stage shows up without a change here."""
        try:
            listed = subprocess.run(["node", "tools/probe-fork-suite.ts", "--list"], cwd=workspace, capture_output=True, text=True,
                                    encoding="utf-8", timeout=15, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
        except (OSError, subprocess.TimeoutExpired):
            return []
        return [line.split()[0] for line in listed.stdout.splitlines() if line.strip()] if listed.returncode == 0 else []

    def run_test(self) -> None:
        """Start the picked test. A test that is still running is ended first, in any mode."""
        workspace = Path(self.workspace.get()).expanduser()
        choice = self.test_choice.get()
        self._load_tests()
        if choice not in self.tests:
            return
        mod, test = self.tests[choice]
        if self._needs_folder(["--profile", mod]):
            return
        suite, _, stage = test.partition(STAGE_MARK)
        if suite == SUITE_TEST:
            command = ["node", "tools/run-fork-probes.ts", "--no-build", *(["--only", stage] if stage else [])]
        elif test == MATRIX_TEST:
            command = ["node", "tools/probe-combat-matrix.ts", "--session", MANUAL_SESSION, "--profile", mod]
        else:
            game = ["--profile", mod]  # not the last run's folder: it may be another mod
            command = ["node", "tools/f2.ts", "run", test, "--session", MANUAL_SESSION, "--keep", "yes", *game]
        self._test_run += 1
        this_run = self._test_run
        sessions = self._sessions_to_replace()
        reusable = next((s for s in sessions if s.get("sessionId") == MANUAL_SESSION and self._session_matches_profile(s, mod)), None)
        if reusable and suite == SUITE_TEST:
            command.append("--reuse")
        if reusable and test == MATRIX_TEST:
            command.append("--reuse")
        self._replacing_records = set()
        self._log_runner("run test", f"{test}; reusing {reusable.get('sessionId')}" if reusable else f"{test}; starting its profile session")
        previous = self._test_process
        self.session = None
        self._show_mode("observe")
        self._speed_modified = False
        self.speed_choice.set("1000%")
        self._set_output("Running " + test + "… press MANUAL OVERRIDE to take over, or Run test to replace it.")

        def work() -> None:
            try:
                if previous and previous.poll() is None:  # let it clean up its files before the next one installs
                    for session in sessions:
                        if session.get("sessionId") == MANUAL_SESSION:
                            self._post_if_running(session, "interrupt")
                    try:
                        previous.wait(timeout=60)
                    except subprocess.TimeoutExpired:
                        self._kill_tree(previous)
                if this_run != self._test_run:
                    return
                run_env = os.environ.copy()
                run_env["F2_SESSION"] = MANUAL_SESSION
                run_env["F2_PROFILE"] = mod
                run_env.pop("F2_GAME_DIR", None)
                if reusable and reusable.get("gameDir"):
                    run_env["F2_GAME_DIR"] = str(reusable["gameDir"])
                process = subprocess.Popen(command, cwd=workspace, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, encoding="utf-8",
                                           errors="replace", env=run_env, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
                self._test_process = process
                output = process.communicate()[0].strip()
                if this_run != self._test_run:
                    return
                if "manual takeover" in output:
                    self.worker_results.put((True, f"{test}: interrupted, you have the game.", "test-manual"))
                else:
                    lines = output.splitlines()
                    verdict = next((line for line in lines if re.match(r"(PASSED|FAILED) |Fork flows summary|Summary:", line)), None)
                    if verdict is None:  # no verdict means it could not run: say why, not just that
                        verdict = "did not run: " + next((line for line in reversed(lines) if line.startswith("error:")), lines[-1] if lines else "no output")
                    self.worker_results.put((process.returncode == 0, f"FINISHED {test}: {verdict}\n{output[-4000:]}", "test"))
            except (OSError, URLError, ValueError) as exc:
                self._log_runner("run test failed", str(exc))
                self.worker_results.put((False, str(exc), "test"))

        threading.Thread(target=work, daemon=True).start()

    def _post_if_running(self, session: dict, command: str) -> None:
        """The game may close on its own meanwhile, that is as good as stopping it."""
        try:
            options = {"manual": "yes", **({"force": "yes"} if command == "stop" else {})}
            self._post(session, {"command": command, "arguments": [], "options": options})
        except (OSError, URLError, ValueError):
            if self._is_reachable(session):
                raise

    @staticmethod
    def _kill_tree(process: subprocess.Popen) -> None:
        """A test runs child processes. Killing only the parent would leave them driving a game."""
        if sys.platform == "win32":
            subprocess.run(["taskkill", "/T", "/F", "/PID", str(process.pid)], capture_output=True, creationflags=subprocess.CREATE_NO_WINDOW)
        else:
            process.kill()

    def _sessions_to_replace(self) -> list[dict]:
        """Running sessions that belong to a test or to this viewer. Other people's games are left alone."""
        found = []
        for _label, record in self._found_sessions:
            entry = self.known_sessions.get(str(record.resolve()))
            if not entry or entry.get("offline") or not self._is_reachable(entry["session"]):
                continue
            label = self._run_label(record)
            if entry["session"].get("sessionId") == MANUAL_SESSION or label.startswith(("spec:", "test:ce")):
                found.append(dict(entry["session"]))
        return found

    def _session_matches_profile(self, session: dict, profile_name: str) -> bool:
        """Allow a selected test to reuse only the game copy for its profile."""
        try:
            root = Path(self.workspace.get()).expanduser()
            config = json.loads((root / "f2.local.json").read_text(encoding="utf-8"))
            profile = config.get("profiles", {}).get(profile_name, {})
            configured = Path(profile.get("gameDir") or config.get("gameDir", ""))
            expected = (root / configured).resolve() if not configured.is_absolute() else configured.resolve()
            actual = Path(session.get("gameDir", "")).resolve()
            if actual == expected:
                return True
            # Profile sessions are private copies under _runs/f2-instances/<profile>/<session>.
            return actual.parent.name.casefold() == expected.name.casefold() and actual.parent.parent.name.casefold() == "f2-instances"
        except (OSError, ValueError, TypeError, AttributeError):
            return False

    def _load_spawnable(self) -> None:
        catalog_file = Path(self.workspace.get()).expanduser() / "tools" / "f2-vanilla-catalog.json"
        try:
            catalog = json.loads(catalog_file.read_text(encoding="utf-8"))
            self.spawnable_items = {f"{item['name']} ({item['pid']})": int(item["pid"]) for item in catalog["items"]}
            self.spawnable_enemies = {f"{critter['name']} ({critter['proto']})": 16777216 + int(critter["proto"]) for critter in catalog["critters"]}
        except (OSError, ValueError, KeyError, TypeError):
            self.spawnable_items = {}
            self.spawnable_enemies = {}
        self.item_box.set_values(sorted(self.spawnable_items))
        self.enemy_box.set_values(sorted(self.spawnable_enemies))

    def spawn_item(self) -> None:
        pid = self.spawnable_items.get(self.item_name.get())
        count = self.item_count.get().strip()
        if pid is None or not count.isdigit() or not 0 < int(count) <= 999:
            messagebox.showinfo("Spawn item", "Pick an item and a count from 1 to 999.")
            return
        self.send_request({"command": "setup", "arguments": [], "options": {"json": json.dumps({"items": [[pid, int(count)]]})}})

    def spawn_enemy(self) -> None:
        pid = self.spawnable_enemies.get(self.enemy_name.get())
        count = self.enemy_count.get().strip()
        if pid is None or not count.isdigit() or not 0 < int(count) <= 999:
            messagebox.showinfo("Spawn enemy", "Pick an enemy and a count from 1 to 999.")
            return
        # Spread enemies in a circle around the player; critter_attempt_placement guarantees clear ground and no overlap.
        script = []
        for _ in range(min(int(count), 6)):
            slot = self._enemy_spawn_slot
            self._enemy_spawn_slot = (self._enemy_spawn_slot + 1) % 18
            direction = slot % 6
            distance = 4 + (slot // 6) * 2
            script += [
                f"item := create_object_sid({pid}, 0, elevation(dude_obj), -1);",
                f"critter_attempt_placement(item, tile_num_in_direction(tile_num(dude_obj), {direction}, {distance}), elevation(dude_obj));",
                "critter_add_trait(item, 1, 6, 1);",
            ]
        self.send_request({"command": "setup", "arguments": [], "options": {"json": json.dumps({"script": script})}})

    def refill_ap(self) -> None:
        setup = {"script": ["set_critter_current_ap(dude_obj, get_critter_stat(dude_obj, 8));"]}
        self.send_request({"command": "setup", "arguments": [], "options": {"json": json.dumps(setup)}})

    def heal_full(self) -> None:
        setup = {
            "heal": True,
            "script": [
                "poison(dude_obj, -get_poison(dude_obj));",
                "radiation_dec(dude_obj, get_critter_stat(dude_obj, 37));",
            ],
        }
        self.send_request({"command": "setup", "arguments": [], "options": {"json": json.dumps(setup)}})

    def give_xp(self) -> None:
        raw = self.xp_amount.get().strip()
        if not raw.isdigit() or not 0 < int(raw) <= 10_000_000:
            messagebox.showinfo("Give XP", "Enter an XP amount from 1 to 10000000.")
            return
        self.send_request({"command": "setup", "arguments": [], "options": {"json": json.dumps({"experience": int(raw)})}})

    def give_caps(self) -> None:
        raw = self.caps_amount.get().strip()
        if not re.fullmatch(r"-?\d+", raw) or int(raw) == 0 or abs(int(raw)) > 10_000_000:
            messagebox.showinfo("Give caps", "Enter a non-zero caps amount up to 10000000.")
            return
        setup = {"script": [f"item_caps_adjust(dude_obj, {int(raw)});"]}
        self.send_request({"command": "setup", "arguments": [], "options": {"json": json.dumps(setup)}})

    def choose_workspace(self) -> None:
        folder = filedialog.askdirectory(initialdir=self.workspace.get() or str(Path.cwd()))
        if folder:
            self.workspace.set(folder)
            self._load_pid_catalog()
            self.refresh_sessions()

    def _load_pid_catalog(self) -> None:
        self.pid_names = {}
        catalog_file = Path(self.workspace.get()).expanduser() / "tools" / "f2-vanilla-catalog.json"
        try:
            catalog = json.loads(catalog_file.read_text(encoding="utf-8"))
            for item in catalog.get("items", []):
                self.pid_names[int(item["pid"])] = str(item["name"])
            for critter in catalog.get("critters", []):
                self.pid_names[16777216 + int(critter["proto"])] = str(critter["name"])
        except (OSError, ValueError, KeyError, TypeError):
            pass

    def refresh_sessions(self) -> None:
        folder = Path(self.workspace.get()).expanduser()
        try:
            for session_file in sorted(folder.glob(".f2-session*.json")):
                try:
                    data = json.loads(session_file.read_text(encoding="utf-8"))
                    record = Path(data["record"]) if data.get("record") else None
                    if record and record.exists():
                        self.known_sessions[str(record.resolve())] = {"record": record, "session": data, "metadata": session_file}

                except (OSError, ValueError, KeyError):
                    continue
        except OSError as exc:
            messagebox.showerror("Workspace error", str(exc))
            return
        found: list[tuple[str, Path]] = []
        for key, entry in list(self.known_sessions.items()):
            record = entry["record"]
            if not record.exists():
                del self.known_sessions[key]
                continue
            data = dict(entry["session"])
            metadata = entry["metadata"]
            if metadata:
                try:
                    current = json.loads(metadata.read_text(encoding="utf-8"))
                    # The runner reuses session files; a newer run is not this record.
                    if Path(current.get("record", "")).resolve() == record.resolve():
                        data = current
                    else:
                        metadata = None
                except FileNotFoundError:
                    metadata = None
                except (OSError, ValueError):
                    pass
            state = data.get("status", "unknown")
            if not entry.get("offline") and (not metadata or self._record_has_game_exit(record)):
                state = data["status"] = "ended"
            entry["session"], entry["metadata"] = data, metadata
            label = self._run_label(record) or data.get("sessionId") or record.name
            scope = data.get("profile") or Path(data.get("gameDir", "")).name
            name = f"{label} · {scope} · {record.parent.name}"
            found.append((f"{name} · {state}", record))
        found.sort(key=lambda item: (item[1].parent.name, str(item[1])), reverse=True)
        self._found_sessions = found
        labels = [label for label, _record in found]
        if list(self.session_box["values"] or ()) != labels:
            self.session_box["values"] = labels
        if not found:
            self.session_choice.set("No sessions found. Open a JSONL file.")
            self._update_status()
            return
        records = [record.resolve() for _label, record in found]
        current = self.record_path.resolve() if self.record_path else None
        if self.preferred_session_file in records:
            index = records.index(self.preferred_session_file)
            self.preferred_session_file = None
        elif current in records:
            index = records.index(current)
        else:
            index = 0
        self.session_choice.set(labels[index])
        self._use_session(records[index])

    @staticmethod
    def _run_label(record: Path) -> str:
        """The runner writes the run's name as the first line. Older records have none."""
        try:
            with record.open(encoding="utf-8", errors="replace") as stream:
                run = json.loads(stream.readline(4096)).get("run")
            return str(run["label"]) if run else ""
        except (OSError, ValueError, KeyError, TypeError, AttributeError):
            return ""

    @staticmethod
    def _record_has_game_exit(record: Path) -> bool:
        try:
            with record.open("rb") as stream:
                stream.seek(max(0, record.stat().st_size - 8192))
                tail = stream.read().decode("utf-8", errors="replace")
            for line in reversed(tail.splitlines()):
                try:
                    if "exit" in json.loads(line):
                        return True
                except ValueError:
                    continue
        except OSError:
            pass
        return False

    def select_session(self) -> None:
        index = self.session_box.current()
        if 0 <= index < len(self._found_sessions):
            record = self._found_sessions[index][1]
            self._use_session(record)
            profile = (self.session or {}).get("profile") or self._record_run(record).get("profile")
            if profile:
                self.launch_choice.set(profile)
            self.stream.focus_set()

    def _use_session(self, record: Path) -> None:
        entry = self.known_sessions.get(str(record.resolve()))
        if not entry:
            return
        live = not entry.get("offline")
        self.session = entry["session"] if live else None
        self.video_button.configure(text="Stop video" if self.session and self.session.get("video") else "Record video")
        if self.session and self.session.get("videoSpeed"):
            self.video_speed.set(str(self.session["videoSpeed"]) + "%")
        self.session_metadata_path = entry["metadata"]
        replacing = str(record.resolve()) in self._replacing_records
        is_manual = bool(self.session and self.session.get("manual") and self.session.get("status") != "ended" and not replacing)
        self._show_mode("manual" if is_manual else "observe")
        if not self.record_path or self.record_path.resolve() != record.resolve():
            self.set_record(record)

    def _refresh_sessions(self) -> None:
        if Path(self.workspace.get()).expanduser().is_dir():
            self.refresh_sessions()
        self.root.after(2000, self._refresh_sessions)

    def _receive_viewer_requests(self) -> None:
        try:
            while True:
                request = self.server.viewer_requests.get_nowait()
                workspace = Path(request.get("workspace", self.workspace.get())).expanduser()
                metadata = Path(request.get("session_file", "")).expanduser()
                if workspace.exists():
                    self.workspace.set(str(workspace))
                    self._load_pid_catalog()
                self.preferred_session_file = metadata.resolve() if metadata else None
                if self.preferred_session_file and self.preferred_session_file.exists():
                    try:
                        session_data = json.loads(self.preferred_session_file.read_text(encoding="utf-8"))
                        if session_data.get("record"):
                            self.preferred_session_file = Path(session_data["record"]).resolve()
                    except (OSError, ValueError):
                        pass
                self.refresh_sessions()
                self.root.deiconify()
                self.root.lift()
                self.root.focus_force()
        except queue.Empty:
            pass
        self.root.after(250, self._receive_viewer_requests)

    def open_record(self) -> None:
        name = filedialog.askopenfilename(
            title="Open runner telemetry",
            filetypes=[("JSON Lines", "*.jsonl"), ("All files", "*.*")],
            initialdir=self.workspace.get() or str(Path.cwd()),
        )
        if name:
            record = Path(name).resolve()
            self.known_sessions.setdefault(str(record), {"record": record, "session": {"status": "file"}, "metadata": None, "offline": True})
            self.preferred_session_file = record
            self.refresh_sessions()

    def set_record(self, path: Path) -> None:
        self.record_path = path
        self.records.clear()
        self.offset = 0
        self.pending = b""
        self._record_reset = False
        self.last_size = 0
        self._read_new_lines()
        self._read_runner_log(restart=True)
        self.details.configure(state="normal")
        self.details.delete("1.0", "end")
        self.details.configure(state="disabled")
        self.follow.set(True)
        self.render_records(new_record=True)

    def _read_new_lines(self) -> None:
        if not self.record_path:
            return
        try:
            size = self.record_path.stat().st_size
            if size < self.offset:
                self.records.clear()
                self.offset = 0
                self.pending = b""
                self._record_reset = True
            if size == self.offset:
                return
            with self.record_path.open("rb") as stream:
                stream.seek(self.offset)
                chunk = stream.read()
                self.offset = stream.tell()
            data = self.pending + chunk
            lines = data.split(b"\n")
            self.pending = lines.pop()
            for raw_bytes in lines:
                if not raw_bytes:
                    continue
                raw = raw_bytes.decode("utf-8", errors="replace")
                try:
                    item = json.loads(raw)
                except ValueError:
                    item = {"unreadable": raw}
                item = self._normalize_item(item)
                self.records.append((raw, item))
            self.last_size = size
        except OSError as exc:
            self.status_text.set(f"Cannot read telemetry: {exc}")

    def _runner_log_file(self) -> Path:
        return Path(self.workspace.get()).expanduser() / ".f2-runner.jsonl"

    def _read_runner_log(self, restart: bool = False) -> None:
        """Add what the test tools did to the feed, from the start of the shown record on."""
        if restart:
            self.runner_offset = 0
        since = str(self.records[0][1].get("time", "")) if self.records else ""
        try:
            with self._runner_log_file().open("rb") as stream:
                if stream.seek(0, 2) < self.runner_offset:
                    self.runner_offset = 0
                stream.seek(self.runner_offset)
                chunk = stream.read()
        except OSError:
            return
        complete = chunk[:chunk.rfind(b"\n") + 1]
        self.runner_offset += len(complete)
        for line in complete.decode("utf-8", errors="replace").splitlines():
            try:
                item = json.loads(line)
            except ValueError:
                continue
            # A minute of slack: the start request is logged before the record exists.
            if str(item.get("time", ""))[:15] >= since[:15]:
                self.records.append((line, item))
        if restart:
            self.records.sort(key=lambda entry: str(entry[1].get("time", "")))

    def _log_runner(self, event: str, detail: str = "") -> None:
        entry = {"time": datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z"),
                 "runner": {"event": event, "session": "viewer", "detail": detail}}
        try:
            with self._runner_log_file().open("a", encoding="utf-8") as stream:
                stream.write(json.dumps(entry) + "\n")
        except OSError:
            pass

    def _poll_file(self) -> None:
        if self.record_path:
            before = len(self.records)
            if not self.paused.get():
                self._record_reset = False
                self._read_new_lines()
                self._read_runner_log()
                if self._record_reset:
                    self.render_records()
                elif len(self.records) > before:
                    self._append_feed(before)
            self._update_status()
        self.root.after(500, self._poll_file)

    def _update_status(self) -> None:
        if not self.record_path:
            text, empty = "No session selected.", "No session. Start a runner session or open a session.jsonl file."
        else:
            ended = bool(self.session and self.session.get("status") == "ended")
            flags = (" · session ended" if ended else "") + (" · tail paused" if self.paused.get() else "")
            text = f"{len(self._visible_records):,} shown / {len(self.records):,} events{flags} · {self.record_path}"
            empty = "No events match the filters." if self.records else "Waiting for events…"
        self.status_text.set(text)
        if self._visible_records:
            self.empty_label.place_forget()
        else:
            self.empty_label.configure(text=empty)
            self.empty_label.place(relx=0.5, rely=0.5, anchor="center")

    def _schedule_search(self) -> None:
        if self._search_job:
            self.root.after_cancel(self._search_job)
        self._search_job = self.root.after(200, self.render_records)

    @staticmethod
    def _kind(item: dict) -> str:
        received = item.get("received")
        if isinstance(received, dict):
            hook = F2Viewer._hook_of(item)
            if hook:
                return f"HOOK {hook['name']}"
            kind = str(received.get("type", "record"))
            return f"event: {received.get('name', 'event')}" if kind == "event" else kind
        for key in ("type", "event", "runner", "run", "result", "StepResult", "step-start", "expected-errors", "heartbeat", "sent", "intent", "received", "warning", "exit", "patched", "checkpoint", "hang", "unreadable"):
            if key in item:
                value = item[key]
                if key == "type" and isinstance(value, str):
                    return value
                return key
        return "record"

    @staticmethod
    def _normalize_item(item: dict) -> dict:
        """Recover valid game messages that the runner stored inside an unreadable wrapper."""
        payload = item.get("unreadable") if isinstance(item, dict) else None
        if not isinstance(payload, str):
            return item
        try:
            decoded = json.loads(payload.strip())
        except ValueError:
            return item
        if isinstance(decoded, dict) and decoded.get("type"):
            recovered = {key: value for key, value in item.items() if key != "unreadable"}
            recovered["received"] = decoded
            return recovered
        return item

    def _append_stream_line(self, values: tuple[str, ...], tag: str) -> int:
        line = len(self._feed_rows) + 1
        prefix = "\n" if line > 1 else ""
        text = format_feed_line(values)
        self.stream.insert("end", prefix + text)
        self.stream.tag_add("feed_wrap", f"{line}.0", f"{line}.end")
        if tag:
            self.stream.tag_add(tag, f"{line}.0", f"{line}.end")
        return line

    def _replace_stream_line(self, line: int, values: tuple[str, ...], tag: str) -> None:
        start, end = f"{line}.0", f"{line}.end"
        for existing in self.stream.tag_names(start):
            if existing != "sel":
                self.stream.tag_remove(existing, start, end)
        self.stream.delete(start, end)
        self.stream.insert(start, format_feed_line(values))
        self.stream.tag_add("feed_wrap", start, f"{line}.end")
        if tag:
            self.stream.tag_add(tag, start, f"{line}.end")

    def _collect_expected_errors(self, entries: list[tuple[str, dict]]) -> bool:
        added = False
        for _raw, item in entries:
            rules = []
            if isinstance(item.get("expected-errors"), list):
                rules.extend(r for r in item["expected-errors"] if isinstance(r, dict))
            step_start = item.get("step-start")
            if isinstance(step_start, dict) and isinstance(step_start.get("expectedErrors"), list):
                rules.extend(r for r in step_start["expectedErrors"] if isinstance(r, dict))
            for rule in rules:
                if rule not in self._expected_errors:
                    self._expected_errors.append(rule)
                    added = True
        return added

    def _match_expected_error(self, item: dict) -> dict | None:
        if not self._expected_errors:
            return None
        message = item.get("received")
        if not isinstance(message, dict):
            return None
        msg_type = str(message.get("type", "")).casefold()
        msg_name = str(message.get("name", "")).casefold()
        is_script_err = msg_type == "event" and msg_name in ("script_error", "script_error_summary")
        is_log_err = msg_type in ("log", "issue") and bool(UNEXPECTED_LOG_RE.search(str(message.get("text", ""))))
        if not (is_script_err or is_log_err):
            return None
        script = str(message.get("script", "")).casefold()
        proc = str(message.get("proc", "")).casefold()
        text = str(message.get("message") or message.get("text") or "")
        for rule in self._expected_errors:
            rule_script = str(rule.get("script") or "").casefold()
            if rule_script and (script and rule_script not in script or not script and not rule.get("matchUnattributed")):
                continue
            rule_proc = str(rule.get("proc") or "").casefold()
            if rule_proc and (proc and rule_proc not in proc or not proc and not rule.get("matchUnattributed")):
                continue
            pattern = str(rule.get("pattern") or "")
            if not pattern:
                continue
            try:
                if re.search(pattern, text, re.IGNORECASE):
                    return rule
            except re.error:
                if pattern.casefold() in text.casefold():
                    return rule
        return None

    def _item_kind(self, item: dict) -> str:
        if self._match_expected_error(item):
            return "expected error"
        return self._kind(item)

    def render_records(self, new_record: bool = False) -> None:
        self._search_job = None
        selected = None if new_record else self._active_feed_row()
        self._expected_errors = []
        self._collect_expected_errors(self.records)
        self.types.sync({self._item_kind(item) for _, item in self.records}, replace_list=True)
        needle = self.filter_text.get().strip().casefold()
        selected_types = self.types.selected()
        visible: list[tuple[str, dict]] = []
        for entry in self.records:
            raw, item = entry
            if self._is_perception_hook(item) and not self.show_perception_hooks.get():
                continue
            if self._item_kind(item) not in selected_types:
                continue
            if needle and needle not in raw.casefold():
                continue
            visible.append(entry)
        self._feed_rows = []
        self._hook_groups = {}
        self._single_hooks = {}
        self._visible_records = visible
        grouped: dict[tuple[str, str], list[tuple[str, dict]]] = {}
        for raw, item in visible:
            signature = self._hook_signature(item)
            if signature:
                grouped.setdefault(signature, []).append((raw, item))
        emitted: set[tuple[str, str]] = set()
        self.stream.configure(state="normal")
        self.stream.delete("1.0", "end")
        try:
            for raw, item in visible:
                signature = self._hook_signature(item)
                if signature and len(grouped.get(signature, [])) > 1:
                    if signature not in emitted:
                        self._insert_group(grouped[signature], signature)
                        emitted.add(signature)
                else:
                    self._insert_event(raw, item)
        finally:
            self.stream.configure(state="disabled")
        self._active_line = None
        if selected:
            for row in self._feed_rows:
                if row["kind"] == selected["kind"] and row["entries"][0][1] is selected["entries"][0][1]:
                    self._active_line = row["line"]
                    self.stream.see(f"{row['line']}.0")
                    break
        if self.follow.get():
            self._follow_latest_changed()
        self._update_status()

    def _append_feed(self, start: int) -> None:
        if self._collect_expected_errors(self.records[start:]):
            self.render_records(new_record=True)
            return
        needle = self.filter_text.get().strip().casefold()
        self.types.sync({self._item_kind(record) for _raw, record in self.records[start:]})
        selected_types = self.types.selected()
        changed_line: int | None = None
        self.stream.configure(state="normal")
        try:
            for raw, item in self.records[start:]:
                if self._is_perception_hook(item) and not self.show_perception_hooks.get():
                    continue
                if self._item_kind(item) not in selected_types:
                    continue
                if needle and needle not in raw.casefold():
                    continue
                self._visible_records.append((raw, item))
                signature = self._hook_signature(item)
                if signature and signature in self._hook_groups:
                    row = self._hook_groups[signature]
                    row["entries"].append((raw, item))
                    values = self._group_row_values(row["entries"], signature)
                    row["values"] = values
                    self._replace_stream_line(row["line"], values, row["tag"])
                    changed_line = row["line"]
                elif signature and signature in self._single_hooks:
                    previous = self._single_hooks.pop(signature)
                    entries = previous["entries"] + [(raw, item)]
                    script, procedure = signature
                    label = f"{script}.{procedure}" if procedure else script
                    row_kind = "SCRIPT HOOK" if procedure else f"HOOK {script}"
                    values = self._group_row_values(entries, signature)
                    tag = self._ensure_type_tag(row_kind)
                    previous.update(kind="group", entries=entries, values=values, label=label, hook_trace=not bool(procedure), tag=tag)
                    self._hook_groups[signature] = previous
                    self._replace_stream_line(previous["line"], values, tag)
                    changed_line = previous["line"]
                else:
                    changed_line = self._insert_event(raw, item)
        finally:
            self.stream.configure(state="disabled")
        if self.follow.get() and changed_line is not None:
            self.stream.see("end")
        self._update_status()

    def _group_row_values(self, entries: list[tuple[str, dict]], signature: tuple[str, str]) -> tuple[str, ...]:
        script, procedure = signature
        label = f"{script}.{procedure}" if procedure else script
        row_kind = "SCRIPT HOOK" if procedure else f"HOOK {script}"
        time_range = self._record_time(entries[0][1]) if len(entries) == 1 else f"{self._record_time(entries[0][1])}–{self._record_time(entries[-1][1])}"
        latest_cells = self._record_cells(entries[-1][1])
        latest_cells["kind"] = row_kind
        if procedure and not latest_cells.get("source"):
            latest_cells["source"] = label
        return feed_row(time=time_range, count=f"{len(entries)} calls", **latest_cells)

    def _insert_group(self, entries: list[tuple[str, dict]], signature: tuple[str, str]) -> int:
        script, procedure = signature
        label = f"{script}.{procedure}" if procedure else script
        row_kind = "SCRIPT HOOK" if procedure else f"HOOK {script}"
        values = self._group_row_values(entries, signature)
        tag = self._ensure_type_tag(row_kind)
        line = self._append_stream_line(values, tag)
        row = {"kind": "group", "entries": entries, "values": values, "signature": signature, "line": line, "label": label, "hook_trace": not bool(procedure), "tag": tag}
        self._feed_rows.append(row)
        self._hook_groups[signature] = row
        return line

    def _follow_latest_changed(self) -> None:
        if self.follow.get() and self._feed_rows:
            self.stream.see("end")

    def _read_follow_position(self) -> None:
        self.follow.set(self.stream.yview()[1] >= 0.999)

    @staticmethod
    def _record_time(item: dict) -> str:
        return str(item.get("time", ""))[11:19]

    @staticmethod
    def _hook_of(item: dict) -> dict | None:
        message = item.get("received")
        if not isinstance(message, dict):
            return None
        if message.get("type") == "log":
            return F2Viewer._parse_hook_trace(str(message.get("text", "")))
        if message.get("type") == "event" and message.get("name") == "hook":
            args, returns, hook_id = message.get("args"), message.get("returns"), message.get("hook")
            if isinstance(args, list) and isinstance(returns, list) and isinstance(hook_id, int):
                return {"id": hook_id, "scripts": message.get("scripts", 0), "args": args, "returns": returns, "name": HOOK_NAMES.get(hook_id, f"UNKNOWN_{hook_id}")}
        return None

    @staticmethod
    def _hook_signature(item: dict) -> tuple[str, str] | None:
        message = item.get("received")
        if isinstance(message, dict) and message.get("type") == "event" and message.get("name") == "script":
            return (str(message.get("script", "unknown script")), str(message.get("proc", "unknown procedure")))
        hook = F2Viewer._hook_of(item)
        return (hook["name"], "") if hook else None

    @staticmethod
    def _is_perception_hook(item: dict) -> bool:
        hook = F2Viewer._hook_of(item)
        return bool(hook and hook["id"] == 23)

    @staticmethod
    def _parse_hook_trace(text: str) -> dict | None:
        match = HOOK_TRACE.search(text)
        if not match:
            return None
        try:
            hook_id = int(match.group(1))
            args = ast.literal_eval(match.group(3))
            returns = ast.literal_eval(match.group(4))
        except (ValueError, SyntaxError):
            return None
        if not isinstance(args, list) or not isinstance(returns, list):
            return None
        return {"id": hook_id, "scripts": int(match.group(2)), "args": args, "returns": returns, "name": HOOK_NAMES.get(hook_id, f"UNKNOWN_{hook_id}")}

    def _format_pid(self, raw_pid, explicit_name: str | None = None) -> str:
        try:
            pid = int(raw_pid)
        except (TypeError, ValueError):
            return f"{explicit_name} (PID {raw_pid})" if explicit_name else f"object (PID {raw_pid})"
        if explicit_name:
            return f"{explicit_name} (PID {pid})"
        if pid < 0:
            return f"none (PID {pid})"
        name = self.pid_names.get(pid)
        if not name:
            if pid == 16777216:
                name = "dude"
            else:
                obj_type = (pid >> 24) & 0xFF
                proto_id = pid & 0xFFFFFF
                type_label = PID_TYPE_NAMES.get(obj_type)
                name = f"{type_label} prototype {proto_id}" if type_label else f"prototype {pid}"
        return f"{name} (PID {pid})"

    def _format_hook_value(self, value) -> str:
        if isinstance(value, dict):
            if "pid" in value:
                explicit_name = str(value["name"]) if value.get("name") else None
                base = self._format_pid(value["pid"], explicit_name)
                extras = [
                    f"{self._humanize_key(key)}: {self._format_hook_value(item)}"
                    for key, item in value.items()
                    if key not in ("pid", "name")
                ]
                return " · ".join([base, *extras]) if extras else base
            return " · ".join(f"{self._humanize_key(key)}: {self._format_hook_value(item)}" for key, item in value.items())
        if isinstance(value, list):
            if not value:
                return "none"
            rendered = [self._format_hook_value(item) for item in value]
            if any(isinstance(item, (dict, list)) for item in value):
                return "; ".join(f"{index}. {item}" for index, item in enumerate(rendered, 1))
            return ", ".join(rendered)
        if isinstance(value, bool):
            return "yes" if value else "no"
        if value is None:
            return "none"
        return str(value)

    @staticmethod
    def _humanize_key(key) -> str:
        return str(key).replace("_", " ").strip().capitalize()

    def _human_record(self, value, indent: int = 0) -> str:
        """Render nested telemetry as labeled fields instead of Python/JSON containers."""
        pad = "  " * indent
        if isinstance(value, dict):
            if "pid" in value:
                return pad + self._format_hook_value(value)
            return "\n".join(
                f"{pad}{self._humanize_key(key)}: " +
                ("\n" + self._human_record(item, indent + 1) if isinstance(item, (dict, list)) else self._format_hook_value(item))
                for key, item in value.items()
            )
        if isinstance(value, list):
            if not value:
                return pad + "None"
            return "\n".join(
                f"{pad}{index}. " + self._human_record(item, indent + 1).lstrip()
                for index, item in enumerate(value, 1)
            )
        return pad + self._format_hook_value(value)

    def _display_text(self, value) -> str:
        if isinstance(value, str):
            stripped = value.strip()
            if stripped.startswith(("{", "[")):
                try:
                    value = json.loads(stripped)
                except ValueError:
                    return value
            else:
                return value
        return self._format_hook_value(value)

    def _hook_cells(self, hook: dict) -> dict:
        labels = HOOK_ARGUMENTS.get(hook["id"], ())
        cells, fields = {}, []
        light_intensity = None
        light_radius = None
        for index, value in enumerate(hook["args"]):
            label = labels[index] if index < len(labels) else f"argument {index}"
            if label == "hit mode":
                try:
                    value_text = HIT_MODES.get(int(value), str(value))
                except (TypeError, ValueError):
                    value_text = self._format_hook_value(value)
            elif label in ("aimed attack", "use distance", "melee attack") and value in (0, 1):
                value_text = "yes" if value else "no"
            elif hook["name"] == "SETLIGHTING" and label == "object":
                if value in (-1, 0, None):
                    value_text = "map light"
                else:
                    value_text = self._format_hook_value(value)
                cells["source"] = value_text
                continue
            elif hook["name"] == "SETLIGHTING" and label == "intensity":
                try:
                    intensity_int = int(value)
                    pct = round((intensity_int / 65536.0) * 100)
                    value_text = f"{intensity_int} ({pct}%)"
                    light_intensity = value_text
                except (TypeError, ValueError):
                    value_text = self._format_hook_value(value)
                    light_intensity = value_text
            elif hook["name"] == "SETLIGHTING" and label == "radius":
                value_text = self._format_hook_value(value)
                if isinstance(value, int) and value >= 0:
                    light_radius = str(value)
            else:
                value_text = self._format_hook_value(value)
            column = HOOK_ARGUMENT_COLUMNS.get(label)
            if hook["name"] == "SETGLOBALVAR" and label in ("global", "value"):
                cells["source" if label == "global" else "result"] = f"global {value_text}" if label == "global" else value_text
            elif column:
                cells[column] = value_text
            else:
                fields.append(f"{label}: {value_text}")
        if hook["name"] == "SETLIGHTING":
            light_parts = []
            if light_intensity is not None:
                light_parts.append(f"intensity {light_intensity}")
            if light_radius is not None:
                light_parts.append(f"radius {light_radius}")
            if light_parts:
                cells["result"] = " · ".join(light_parts)
        if hook["returns"]:
            returns = "returns " + ", ".join(self._format_hook_value(value) for value in hook["returns"])
            cells["result"] = " · ".join(filter(None, (cells.get("result"), returns)))
        fields.append(f"{hook['scripts']} script{'s' if hook['scripts'] != 1 else ''}")
        cells["description"] = " · ".join(fields)
        return cells

    def _ensure_type_tag(self, type_key: str) -> str:
        """Configure and return a unique Treeview tag for an individual event type."""
        normalized = type_key.strip().casefold() or "record"
        tag = "ev_" + (re.sub(r"[^a-z0-9]+", "_", normalized).strip("_") or "record")
        if tag not in self._configured_tags:
            self.stream.tag_configure(tag, foreground=event_color_for(normalized))
            self._configured_tags.add(tag)
        return tag

    @classmethod
    def _record_tag_key(cls, item: dict) -> str:
        """Return 'bad', 'ok', or a specific event-type color key (every event type is distinct)."""
        # 1. Actual unexpected errors & test failures -> big bold red.
        if "hang" in item or "timeout" in item:
            return "bad"
        if "exit" in item:
            code = item.get("exit")
            if isinstance(code, int) and code not in (0, 75):
                return "bad"
            return "exit"
        if isinstance(item.get("result"), dict):
            outcome = str(item["result"].get("outcome", "")).upper()
            if outcome == "FAILED":
                return "bad"
            if outcome == "PASSED":
                return "ok"
            return "test result"
        if isinstance(item.get("StepResult"), dict):
            status = str(item["StepResult"].get("status", "")).upper()
            severity = str(item["StepResult"].get("severity", "")).lower()
            if severity == "critical" or status in ("FAILED", "FAIL", "ERROR", "HANG", "CRASH", "ANIM_FAIL"):
                return "bad"
            if status in ("PASSED", "PASS", "OK"):
                return "ok"
            return f"step {status.casefold() or 'result'}"
        if isinstance(item.get("step-start"), dict):
            return "step start"
        if isinstance(item.get("suite"), dict):
            suite = item["suite"]
            if int(suite.get("failed", 0) or 0) > 0:
                return "bad"
            if suite.get("state") == "done":
                return "ok"
            return "suite"

        message = item.get("received")
        if isinstance(message, dict):
            msg_type = str(message.get("type", "")).casefold()
            msg_name = str(message.get("name", "")).casefold()
            if msg_type == "crash" or msg_name in ("script_error", "script_error_summary"):
                return "bad"
            hook = cls._hook_of(item)
            if hook:
                return f"hook {hook['name'].casefold()}"
            if msg_type == "log":
                text = str(message.get("text", ""))
                if UNEXPECTED_LOG_RE.search(text):
                    return "bad"
                if re.match(r"Gsound:\s*playing (?:ambient map sfx|music|music track):", text.strip(), re.IGNORECASE):
                    return "music"
                return "log"
            if msg_type == "event":
                if msg_name == "script":
                    return "script hook"
                return msg_name.replace("-", " ").replace("_", " ") or "event"
            return msg_type or "record"

        # 2. Commands & top-level runner / session records.
        if isinstance(item.get("sent"), dict):
            cmd = str(item["sent"].get("cmd", "")).strip().casefold()
            return f"cmd:{cmd}" if cmd else "command"
        for field in ("warning", "unreadable", "patched", "checkpoint", "intent", "run", "runner", "heartbeat"):
            if field in item:
                return field
        return cls._kind(item).casefold() or "record"

    def _record_tag(self, item: dict) -> str:
        if self._match_expected_error(item):
            return self._ensure_type_tag("expected error")
        key = self._record_tag_key(item)
        if key in ("bad", "ok"):
            return key
        return self._ensure_type_tag(key)

    def _name_of(self, value) -> str:
        """Short cell text for an actor or object, keeping PIDs visible when present."""
        if isinstance(value, dict):
            if value.get("name"):
                if value.get("pid") is not None:
                    return f"{value['name']} (PID {value['pid']})"
                return str(value["name"])
            if "pid" in value:
                return self._format_pid(value["pid"])
        return self._display_text(value)

    def _fields_text(self, record: dict, used: tuple[str, ...]) -> str:
        return " · ".join(f"{self._humanize_key(key)}: {self._format_hook_value(value)}" for key, value in record.items() if key not in used)

    def _record_cells(self, item: dict) -> dict:
        """Split one record into feed columns. Only fields the record has are filled."""
        message = item.get("received")
        if isinstance(message, dict):
            hook = self._hook_of(item)
            if hook:
                return {"kind": f"HOOK {hook['name']}", **self._hook_cells(hook)}
            return self._message_cells(message)
        if "sent" in item:
            sent = item["sent"]
            used = ["cmd", "tile", "value"]
            cells = {"kind": "COMMAND", "source": sent.get("cmd", "command")}
            if sent.get("map") is not None:
                cells["target"] = str(sent["map"])
                used.append("map")
            if sent.get("tile") is not None:
                cells["tile"] = sent["tile"]
            if sent.get("value") is not None:
                cells["result"] = self._format_hook_value(sent["value"])
            cells["description"] = self._fields_text(sent, tuple(used))
            return cells
        if "intent" in item:
            return {"kind": "INTENT", "description": item["intent"]}
        if "heartbeat" in item:
            beat = item["heartbeat"]
            extra = self._fields_text(beat, ("screen", "count"))
            desc = " · ".join(filter(None, (f"sample {beat.get('count', '?')}", extra)))
            return {"kind": "HEARTBEAT", "result": beat.get("screen", "?"), "description": desc}
        if isinstance(item.get("suite"), dict):
            suite = item["suite"]
            return {"kind": "SUITE", "source": suite.get("stage", ""), "result": suite.get("state", ""), "description": " · ".join(f"{suite.get(key, 0)} {key}" for key in ("passed", "failed", "unseen"))}
        if isinstance(item.get("runner"), dict):
            runner = item["runner"]
            return {"kind": "RUNNER", "source": runner.get("session", ""), "result": runner.get("event", ""), "description": runner.get("detail", "")}
        if isinstance(item.get("result"), dict):
            result = item["result"]
            return {"kind": "TEST RESULT", "source": result.get("test", ""), "result": result.get("outcome", ""), "description": f"{result.get('ran', '?')} of {result.get('of', '?')} steps run. Test is over."}
        if isinstance(item.get("step-start"), dict):
            step = item["step-start"]
            return {"kind": "STEP START", "source": f"step {step.get('index', '?')}", "description": step.get("title", "")}
        if isinstance(item.get("StepResult"), dict):
            result = item["StepResult"]
            origin = str(result.get("origin", ""))
            severity = str(result.get("severity", ""))
            result_text = " · ".join(filter(None, (severity.upper(), f"{result.get('ms', '?')}ms")))
            explanation = " · ".join(filter(None, (f"origin: {origin}" if origin else "", result.get("detail", ""), result.get("reason", ""))))
            return {"kind": f"STEP {str(result.get('status', 'result')).upper()}", "source": result.get("title", ""), "result": result_text, "description": explanation}
        if isinstance(item.get("expected-errors"), list):
            rules = [r for r in item["expected-errors"] if isinstance(r, dict)]
            summary = " · ".join(str(r.get("reason") or r.get("pattern") or "") for r in rules if r.get("reason") or r.get("pattern"))
            return {"kind": "EXPECTED ERRORS", "result": f"{len(rules)} rule{'s' if len(rules) != 1 else ''}", "description": summary}
        if isinstance(item.get("run"), dict):
            run = item["run"]
            return {"kind": "RUN", "source": run.get("label", ""), "description": self._fields_text(run, ("label",))}
        for field in ("warning", "patched", "checkpoint", "hang", "exit", "unreadable"):
            if field in item:
                extra = self._fields_text(item, ("time", field))
                desc = " · ".join(filter(None, (self._format_hook_value(item[field]), extra)))
                return {"kind": field.upper(), "description": desc}
        return {"kind": "RECORD", "description": self._format_hook_value(item)}

    def _message_cells(self, message: dict) -> dict:
        kind = str(message.get("type", "record"))
        if kind == "log":
            text = self._display_text(message.get("text", "")).strip()
            ambient = re.match(r"Gsound:\s*playing ambient map sfx:\s*(.+)", text, re.IGNORECASE)
            music = re.match(r"Gsound:\s*playing (?:music|music track):\s*(.+)", text, re.IGNORECASE)
            if ambient:
                return {"kind": "MUSIC", "source": "ambient sfx", "description": ambient.group(1)}
            if music:
                return {"kind": "MUSIC", "source": "music track", "description": music.group(1)}
            return {"kind": "LOG", "description": text}
        if kind == "dialog":
            cells = {"kind": "DIALOG"}
            used = ["type", "reply"]
            for key in ("speaker", "name", "who"):
                if message.get(key) is not None:
                    cells["source"] = self._name_of(message[key])
                    used.append(key)
                    break
            if message.get("tile") is not None:
                cells["tile"] = message["tile"]
                used.append("tile")
            reply_text = self._display_text(message.get("reply", "Dialog opened"))
            extra = self._fields_text(message, tuple(used))
            cells["description"] = " · ".join(filter(None, (reply_text, extra)))
            return cells
        if kind == "observe":
            player = message.get("player") if isinstance(message.get("player"), dict) else {}
            facts = [f"{label} {'/'.join(map(str, player[key]))}" for key, label in (("hp", "HP"), ("ap", "AP")) if isinstance(player.get(key), list)]
            if player.get("pid") is not None:
                facts.append(f"PID {player['pid']}")
            if player.get("elevation") not in (None, 0):
                facts.append(f"elev {player['elevation']}")
            if player.get("combatants"):
                facts.append(f"{player['combatants']} combatants")
            objects = message.get("objects")
            if isinstance(objects, list):
                preview = [self._name_of(obj) for obj in objects[:4]]
                if len(objects) > 4:
                    preview.append(f"+{len(objects) - 4} more")
                obj_text = f"{len(objects)} objects" + (f" ({', '.join(preview)})" if preview else "")
                facts.append(obj_text)
            extra = self._fields_text(message, ("type", "map", "screen", "player", "objects"))
            if extra:
                facts.append(extra)
            return {"kind": "OBSERVE", "source": message.get("map", ""), "tile": player.get("tile", ""), "result": message.get("screen", ""), "description": " · ".join(facts)}

        cells = {"kind": kind.upper()}
        used = ["type"]
        extra_notes: list[str] = []
        if kind == "event":
            name = str(message.get("name", "event"))
            used.append("name")
            cells["kind"] = name.replace("-", " ").replace("_", " ").upper()
            if name == "script":
                cells.update(kind="SCRIPT HOOK", source=f"{message.get('script', '?')}.{message.get('proc', '?')}")
                used += ["script", "proc"]
            elif name in ("script_error", "script_error_summary"):
                used += ["script", "proc", "count", "message"]
                msg_text = self._display_text(message.get("message", ""))
                extra = self._fields_text(message, tuple(used))
                expected = self._match_expected_error({"received": message})
                kind_label = "EXPECTED ERROR" if expected else "SCRIPT ERROR"
                reason_note = f"expected: {expected['reason']}" if expected and expected.get("reason") else ("expected negative test" if expected else "")
                return {
                    "kind": kind_label,
                    "source": f"{message.get('script', '?')}.{message.get('proc', '?')}",
                    "result": f"x{message.get('count', 1)}",
                    "description": " · ".join(filter(None, (reason_note, msg_text, extra))),
                }
            elif name == "variable":
                # Keep the protocol's numeric identity and raw transition visible;
                # the rendered values below are convenient summaries only.
                extra = self._fields_text(message, ("type", "name"))
                return {
                    "kind": "VARIABLE",
                    "source": f"global id={message.get('id', '?')}",
                    "result": f"{self._display_text(message.get('from', '?'))} → {self._display_text(message.get('to', '?'))}",
                    "description": extra,
                }
            elif name == "attack":
                used += ["by", "at", "hit", "damage"]
                attacker = message.get("by") if isinstance(message.get("by"), dict) else {}
                victim = message.get("at") if isinstance(message.get("at"), dict) else {}
                parts = []
                if "hp" in victim:
                    parts.append(f"HP {victim['hp']}")
                if victim.get("dead"):
                    parts.append("dead")
                if victim.get("side"):
                    parts.append(f"side {victim['side']}")
                if victim.get("team") is not None:
                    parts.append(f"team {victim['team']}")
                if attacker.get("tile") is not None and attacker.get("tile") != victim.get("tile"):
                    parts.append(f"from tile {attacker['tile']}")
                extra = self._fields_text(message, tuple(used))
                if extra:
                    parts.append(extra)
                return {
                    "kind": "ATTACK",
                    "source": self._name_of(message.get("by", "?")),
                    "target": self._name_of(message.get("at", "?")),
                    "tile": victim.get("tile", ""),
                    "result": f"{'hit' if message.get('hit') else 'miss'} · {self._display_text(message.get('damage', 0))} damage",
                    "description": " · ".join(parts),
                }
        elif kind == "gvar":
            if message.get("id") is not None:
                cells["source"] = f"global {message['id']}"
                used.append("id")
        elif kind == "mvar":
            if message.get("id") is not None:
                cells["source"] = f"map var {message['id']}"
                used.append("id")
        elif kind in ("float", "monitor", "popup", "issue", "error", "crash"):
            if message.get("name"):
                cells["source"] = self._format_pid(message["pid"], str(message["name"])) if message.get("pid") is not None else message["name"]
                used.append("name")
                if message.get("pid") is not None:
                    used.append("pid")

        for key, prefix in (("who", ""), ("script", ""), ("stat", "stat "), ("skill", "skill "), ("perk", "perk "), ("id", "id ")):
            if "source" not in cells and message.get(key) is not None:
                val = message[key]
                cells["source"] = prefix + self._name_of(val)
                used.append(key)
                if isinstance(val, dict):
                    if "tile" not in cells and message.get("tile") is None and val.get("tile") is not None:
                        cells["tile"] = val["tile"]
                    detail = self._fields_text(val, ("name", "pid", "tile"))
                    if detail:
                        extra_notes.append(detail)
        if message.get("target") is not None:
            val = message["target"]
            cells["target"] = self._name_of(val)
            used.append("target")
            if isinstance(val, dict):
                detail = self._fields_text(val, ("name", "pid"))
                if detail:
                    extra_notes.append(f"target: {detail}")
        if message.get("tile") is not None:
            cells["tile"] = message["tile"]
            used.append("tile")
        results = []
        for key in ("value", "reason", "damage", "hit", "taken", "reachable"):
            if message.get(key) is not None:
                results.append(self._format_hook_value(message[key]) if key in ("value", "reason") else f"{key} {self._format_hook_value(message[key])}")
                used.append(key)
        if "ok" in message:
            if not message["ok"]:
                results.insert(0, "failed")
            elif not results:
                results.append("ok")
            used.append("ok")
        cells["result"] = " · ".join(results)
        desc_parts = []
        for key in ("text", "message", "reply"):
            if message.get(key) is not None:
                desc_parts.append(self._display_text(message[key]))
                used.append(key)
                break
        if extra_notes:
            desc_parts.extend(extra_notes)
        remaining = self._fields_text(message, tuple(used))
        if remaining:
            desc_parts.append(remaining)
        cells["description"] = " · ".join(desc_parts)
        return cells

    def _record_summary(self, item: dict) -> tuple[str, str]:
        cells = self._record_cells(item)
        parts = [f"{title}: {cells[column]}" for column, title, *_ in FEED_COLUMNS if column not in ("kind", "description") and cells.get(column) not in (None, "")]
        if cells.get("description") not in (None, ""):
            parts.append(str(cells["description"]))
        return cells["kind"], " · ".join(parts)

    def _insert_event(self, raw: str, item: dict) -> int:
        values = feed_row(time=self._record_time(item), **self._record_cells(item))
        tag = self._record_tag(item)
        line = self._append_stream_line(values, tag)
        signature = self._hook_signature(item)
        row = {"kind": "event", "entries": [(raw, item)], "values": values, "signature": signature, "line": line, "tag": tag}
        self._feed_rows.append(row)
        if signature:
            self._single_hooks[signature] = row
        return line

    def _active_feed_row(self) -> dict | None:
        if self._active_line is not None and 1 <= self._active_line <= len(self._feed_rows):
            return self._feed_rows[self._active_line - 1]
        return None

    def _on_stream_cursor(self, _event=None) -> None:
        try:
            line = int(self.stream.index("insert").split(".")[0])
        except (tk.TclError, ValueError):
            return
        if 1 <= line <= len(self._feed_rows):
            self._active_line = line
            self.show_selected()

    def show_selected(self, _event=None) -> None:
        node = self._active_feed_row()
        if not node:
            return
        if node["kind"] == "group":
            _raw, first = node["entries"][0]
            _last_raw, last = node["entries"][-1]
            first_kind, first_summary = self._record_summary(first)
            last_kind, last_summary = self._record_summary(last)
            category = "Repeated engine hook" if node.get("hook_trace") else "Repeated script procedure"
            text = f"{category} · {node['label']}\n{len(node['entries'])} calls · {self._record_time(first)}–{self._record_time(last)}.\n\nFirst: {first_kind} · {first_summary}\n\nLatest: {last_kind} · {last_summary}\n\nUse Copy raw event record(s) to copy every occurrence."
        else:
            _raw, item = node["entries"][0]
            kind, summary = self._record_summary(item)
            text = f"{self._record_time(item)} · {kind}\n\n{summary}\n\nTelemetry fields:\n{self._human_record(item)}"
        self.details.configure(state="normal")
        self.details.delete("1.0", "end")
        self.details.insert("1.0", text)
        self.details.configure(state="disabled")

    def _show_feed_menu(self, event) -> str:
        try:
            line = int(self.stream.index(f"@{event.x},{event.y}").split(".")[0])
        except (tk.TclError, ValueError):
            line = 0
        if 1 <= line <= len(self._feed_rows):
            self._active_line = line
            self.show_selected()
        self.feed_menu.tk_popup(event.x_root, event.y_root)
        return "break"

    def _show_details_menu(self, event) -> str:
        self.details_menu.tk_popup(event.x_root, event.y_root)
        return "break"

    def _clipboard(self, text: str) -> None:
        self.root.clipboard_clear()
        self.root.clipboard_append(text)
        self.root.update_idletasks()
        self._set_output("Copied to clipboard.")

    def select_all_feed(self, _event=None) -> str:
        self.stream.tag_add("sel", "1.0", "end-1c")
        return "break"

    def copy_feed_selection(self, _event=None) -> str:
        try:
            text = self.stream.get("sel.first", "sel.last")
        except tk.TclError:
            text = ""
        if text:
            self._clipboard(text)
            return "break"
        return self.copy_selected_records()

    def copy_row_summary(self, _event=None) -> str:
        node = self._active_feed_row()
        if node:
            self._clipboard(" · ".join(str(value) for value in node["values"] if value))
        return "break"

    def copy_selected_records(self, _event=None) -> str:
        try:
            first_line = int(self.stream.index("sel.first").split(".")[0])
            last_line = int(self.stream.index("sel.last").split(".")[0])
            rows = [self._feed_rows[idx - 1] for idx in range(first_line, last_line + 1) if 1 <= idx <= len(self._feed_rows)]
        except (tk.TclError, ValueError):
            node = self._active_feed_row()
            rows = [node] if node else []
        raws = [raw for row in rows for raw, _item in row.get("entries", [])]
        if raws:
            self._clipboard("\n".join(raws))
        return "break"

    def copy_detail_selection(self, _event=None) -> str:
        try:
            text = self.details.get("sel.first", "sel.last")
        except tk.TclError:
            text = self.details.get("1.0", "end-1c")
        if text:
            self._clipboard(text)
        return "break"

    def copy_all_details(self) -> None:
        self._clipboard(self.details.get("1.0", "end-1c"))

    def send_key(self, key: str) -> None:
        self.send_request({"command": "key", "arguments": [key], "options": {}})

    def send_selected_key(self) -> None:
        label = self.key_choice.get()
        key_map = {
            "Toggle cursor (m)": "m", "Open inventory (i)": "i", "Open skilldex (s)": "s",
            "Switch hands (b)": "b", "Change attack mode (n)": "n", "End turn (space)": "space",
            "Enter": "enter", "Escape": "esc", "Up": "up", "Down": "down", "Left": "left", "Right": "right",
        }
        if label.startswith("Dialog choice "):
            key_map[label] = label.rsplit(" ", 1)[-1]
        key = key_map.get(label)
        if key:
            self.send_key(key)

    def wait_selected(self) -> None:
        seconds = {"1 second": 1, "2 seconds": 2, "5 seconds": 5, "10 seconds": 10}.get(self.wait_choice.get(), 1)
        self.send_request({"command": "wait", "arguments": [str(seconds)], "options": {}})

    def click_selected_target(self) -> None:
        point = self.observed_targets.get(self.target_choice.get())
        if point:
            self.send_request({"command": "click", "arguments": [str(point[0]), str(point[1])], "options": {}})
        else:
            messagebox.showinfo("No target selected", "Choose an on-screen target from the list. Use Observe to refresh nearby targets.")

    def _update_targets(self, result: dict) -> None:
        observed = result.get("result", {}) if isinstance(result, dict) else {}
        self.observed_targets = {}
        for obj in observed.get("objects", []) if isinstance(observed, dict) else []:
            if not isinstance(obj, dict):
                continue
            point = obj.get("at")
            if not isinstance(point, (list, tuple)) or len(point) < 2:
                continue
            name = str(obj.get("name", "Unknown object"))
            kind = str(obj.get("kind", "object"))
            tile = obj.get("tile", "?")
            side = obj.get("side")
            label = f"{name} · {kind} · tile {tile} · ({point[0]}, {point[1]})"
            if side:
                label += f" · {side}"
            self.observed_targets[label] = (int(point[0]), int(point[1]))
            pid = obj.get("pid")
            if pid is not None:
                try:
                    self.pid_names[int(pid)] = name
                except (TypeError, ValueError):
                    pass
        values = list(self.observed_targets)
        self.target_box.configure(values=values)
        self.target_choice.set(values[0] if values else "No on-screen targets — Observe again after centering")

    def send_command(self, command: str) -> None:
        self.send_request({"command": command, "arguments": [], "options": {}})

    @staticmethod
    def _is_reachable(session: dict | None) -> bool:
        if not session or session.get("status") == "ended" or not session.get("port") or not session.get("token"):
            return False
        try:
            request = Request(f"http://127.0.0.1:{session['port']}/status?token={session['token']}")
            with urlopen(request, timeout=0.8) as response:
                status = json.loads(response.read().decode("utf-8"))
            return status.get("status") == "running"
        except (OSError, URLError, ValueError, KeyError, TypeError):
            return False

    def _use_live_session(self) -> bool:
        """Use only the selected session; never redirect controls into another game."""
        return self._is_reachable(self.session)

    def _last_record(self) -> Path | None:
        """Newest session record on disk, also from runs that ended before the viewer opened."""
        workspace = Path(self.workspace.get()).expanduser()
        records = [record for _label, record in self._found_sessions]
        for pattern in ("_runs/games/*/f2-sessions/*/session.jsonl", "_runs/f2-instances/*/*/f2-sessions/*/session.jsonl", "_runs/*/f2-sessions/*/session.jsonl"):
            records.extend(workspace.glob(pattern))
        records = [record for record in records if record.parent.parent.name == "f2-sessions" and record.exists()]
        return max(records, key=lambda record: record.stat().st_mtime, default=None)

    @staticmethod
    def _last_map(record: Path) -> str | None:
        found = None
        with record.open(encoding="utf-8", errors="replace") as stream:
            for line in stream:
                if '"patched"' in line:
                    match = re.search(r'"map":"([\w.-]+)"', line)
                    found = match.group(1) if match else found
        return found

    def _launch_arguments(self) -> list[str]:
        choice = self.launch_choice.get()
        record = self._last_record() if choice == LAUNCH_LAST else None
        if not record:
            return ["--profile", "vanilla" if choice == LAUNCH_LAST else choice]
        game_map = self._last_map(record)
        run = self._record_run(record)
        game = run.get("gameDir") or str(record.parents[2])
        return ["--game-dir", game] + (["--map", game_map] if game_map else [])

    def start_requested(self) -> None:
        if self._use_live_session():
            messagebox.showinfo("Game running", "A game session is already running and selected. Stop it before starting another.")
            return
        self._show_mode("observe")
        self._speed_modified = False
        self.speed_choice.set("1000%")
        self.start_game(lambda: self.send_request({"command": "hold", "arguments": ["on"], "options": {}}))

    def start_game(self, then) -> None:
        """Start a runner session, then run the queued manual actions in it."""
        if self._needs_folder(self._launch_arguments()):
            return
        self._after_start.append(then)
        if self._starting:
            return
        self._starting = True
        workspace = Path(self.workspace.get()).expanduser()
        command = ["node", str(workspace / "tools" / "f2.ts"), "start", "--session", MANUAL_SESSION, "--label", "manual", *self._launch_arguments()]
        self._set_output("Starting game… " + " ".join(command[3:]))

        def work() -> None:
            try:
                done = subprocess.run(command, cwd=workspace, capture_output=True, text=True, encoding="utf-8", errors="replace",
                                      timeout=180, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
                self.worker_results.put((done.returncode == 0, (done.stdout + done.stderr).strip(), "start"))
            except (OSError, subprocess.TimeoutExpired) as exc:
                self.worker_results.put((False, str(exc), "start"))

        threading.Thread(target=work, daemon=True).start()

    def _finish_start(self, ok: bool) -> None:
        self._starting = False
        queued, self._after_start = self._after_start, []
        if not ok:
            return
        self.preferred_session_file = None
        self.refresh_sessions()
        metadata = Path(self.workspace.get()).expanduser() / f".f2-session-id-{MANUAL_SESSION}.json"
        try:
            record = Path(json.loads(metadata.read_text(encoding="utf-8"))["record"])
        except (OSError, ValueError, KeyError):
            return
        self._use_session(record)
        for label, found in self._found_sessions:
            if found.resolve() == record.resolve():
                self.session_choice.set(label)
        for then in queued:
            then()

    def send_status(self) -> None:
        if not self._use_live_session():
            messagebox.showinfo("No live session", "No game is running. Press Start game, or use a manual control to start one.")
            return
        session = dict(self.session)
        self._set_output("Reading status…")

        def work() -> None:
            try:
                request = Request(f"http://127.0.0.1:{session['port']}/status?token={session['token']}")
                with urlopen(request, timeout=10) as response:
                    result = json.loads(response.read().decode("utf-8"))
                self.worker_results.put((True, result, "status"))
            except (OSError, URLError, ValueError, KeyError) as exc:
                self.worker_results.put((False, str(exc), "status"))

        threading.Thread(target=work, daemon=True).start()

    def send_request(self, payload: dict) -> None:
        if payload["command"] == "video":
            if not self._is_reachable(self.session) or self.session.get("status") != "ready":
                messagebox.showinfo("Video", "Select a running game to record.")
                return
        elif not self._use_live_session():
            self.start_game(lambda: self.send_request(payload))
            return
        session = dict(self.session)
        # Tells the runner a person is using the session, so it stops ending it on its own.
        if payload["command"] != "video":
            payload = {**payload, "options": {**payload["options"], "manual": "yes"}}
        # Acting on the game is a takeover: switch first, so a running test stops.
        take_over = payload["command"] in ("key", "click", "setup") and self.mode.get() != "manual"
        if take_over:
            self._show_mode("manual")
        self._set_output(f"Sending {payload['command']}…")

        def work() -> None:
            try:
                if take_over:
                    self._post(session, {"command": "manual", "arguments": ["on"], "options": {"manual": "yes"}})
                self.worker_results.put((True, self._post(session, payload), payload["command"]))
            except (OSError, URLError, ValueError) as exc:
                self.worker_results.put((False, str(exc), payload["command"]))

        threading.Thread(target=work, daemon=True).start()

    @staticmethod
    def _post(session: dict, payload: dict) -> dict:
        request = Request(
            f"http://127.0.0.1:{session['port']}/",
            data=json.dumps(payload).encode("utf-8"),
            headers={"Content-Type": "application/json", "x-f2-token": session["token"]},
            method="POST",
        )
        with urlopen(request, timeout=40) as response:
            return json.loads(response.read().decode("utf-8"))

    def _set_output(self, text: str) -> None:
        self.result_label.configure(state="normal")
        self.result_label.delete("1.0", "end")
        self.result_label.insert("1.0", text)
        self.result_label.configure(state="disabled")

    def _apply_topmost(self) -> None:
        try:
            self.root.attributes("-topmost", self.topmost.get())
        except tk.TclError:
            self.topmost.set(False)

    def close(self) -> None:
        settings = {"geometry": self.root.geometry(), "topmost": self.topmost.get(), "target": self.launch_choice.get()}
        try:
            self.settings_path.write_text(json.dumps(settings, indent=2), encoding="utf-8")
        except OSError:
            pass
        self.server.shutdown()
        self.server.server_close()
        self.root.destroy()

    @staticmethod
    def _show_verdict(ok: bool, line: str) -> None:
        """Verdict first and short, the full line stays in the status bar and the details panel."""
        found = re.match(r"FINISHED (.+?): (.*)", line)
        test, result = found.groups() if found else ("", line)
        if result.startswith("did not run"):
            messagebox.showerror("Test did not run", f"{test}\n\n{result}")
            return
        passed = ok and not result.startswith("FAILED")
        steps = re.search(r"(\d+ of \d+ steps|\d+ passed, \d+ failed)", result)
        text = f"{'PASSED' if passed else 'FAILED'}\n\n{test}" + (f"\n{steps[1]}" if steps else "")
        (messagebox.showinfo if passed else messagebox.showwarning)("Test passed" if passed else "Test failed", text)

    def _drain_results(self) -> None:
        try:
            while True:
                ok, result, command = self.worker_results.get_nowait()
                if command == "video":
                    self.refresh_sessions()
                    if not ok or not result.get("ok"):
                        messagebox.showerror("Video", result.get("error") if ok else result)
                if ok and command == "observe":
                    self._update_targets(result)
                rendered = result if isinstance(result, str) else json.dumps(result, ensure_ascii=False, indent=2)
                if command == "test":
                    self.status_text.set(rendered.splitlines()[0])
                    self._show_verdict(ok, rendered.splitlines()[0])
                elif command == "test-manual":
                    self.status_text.set(rendered.splitlines()[0])
                self._set_output(rendered)
                if command == "start":
                    self._finish_start(ok)
        except queue.Empty:
            pass
        self.root.after(100, self._drain_results)


def main() -> None:
    parser = argparse.ArgumentParser(description="Browse Fallout 2 runner telemetry and control a live session.")
    parser.add_argument("--workspace", type=Path, default=Path.cwd(), help="runner repository folder")
    parser.add_argument("--session-file", type=Path, help="select a runner session metadata file at launch")
    parser.add_argument("--setup", metavar="TARGET", help="only the folder window for one target, then exit")
    args = parser.parse_args()
    if args.setup:
        setup_only(args.workspace.expanduser(), args.setup)
        return
    startup_request = {
        "protocol": "f2-viewer-v1",
        "workspace": str(args.workspace.expanduser().resolve()),
        "session_file": str(args.session_file.expanduser().resolve()) if args.session_file else "",
    }
    if notify_existing(startup_request):
        return

    server = None
    for _attempt in range(20):
        try:
            server = ViewerServer()
            break
        except OSError:
            if notify_existing(startup_request):
                return
            time.sleep(0.1)
    if server is None:
        raise RuntimeError("could not start the viewer's local single-window listener")

    try:
        ctypes.windll.shcore.SetProcessDpiAwareness(1)  # sharp text on scaled Windows displays
    except (AttributeError, OSError):
        pass
    root = tk.Tk()
    try:
        F2Viewer(root, args.workspace.expanduser(), args.session_file.expanduser() if args.session_file else None, server)
    except Exception:
        server.server_close()
        raise
    threading.Thread(target=server.serve_forever, daemon=True).start()
    root.mainloop()


def setup_only(workspace: Path, target: str) -> None:
    """The folder window by itself, for npm scripts that find no game."""
    root = tk.Tk()
    root.withdraw()
    viewer = F2Viewer.__new__(F2Viewer)  # the window needs none of the viewer around it
    viewer.root = root
    viewer.workspace = tk.StringVar(value=str(workspace))
    viewer.launch_choice = tk.StringVar()
    viewer.px = lambda value: int(value * root.winfo_fpixels("1i") / 96)
    viewer._set_output = print
    root.wait_window(viewer.open_setup(target))
    root.destroy()


def notify_existing(request: dict) -> bool:
    try:
        with socket.create_connection(("127.0.0.1", VIEWER_IPC_PORT), timeout=0.8) as connection:
            connection.settimeout(1.0)
            connection.sendall(json.dumps(request).encode("utf-8") + b"\n")
            return connection.recv(32).startswith(b"F2VIEWER")
    except OSError:
        return False


if __name__ == "__main__":
    main()
