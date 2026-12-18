#!/usr/bin/env python3
"""Cross-platform desktop telemetry viewer and manual controller for tools/f2.ts."""

from __future__ import annotations

import argparse
import ast
import json
import queue
import re
import socket
import socketserver
import threading
import time
import tkinter as tk
from pathlib import Path
from tkinter import filedialog, messagebox, ttk
from urllib.error import URLError
from urllib.request import Request, urlopen

VIEWER_IPC_PORT = 43821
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
HOOK_ARGUMENTS = {
    0: ("hit chance", "attacker", "target", "body part", "source tile", "hit mode", "use distance", "uncapped chance"),
    2: ("critter", "hit mode", "aimed attack", "default AP cost", "weapon"),
    5: ("defender", "attacker", "defender damage", "attacker damage", "defender flags", "attacker flags", "weapon", "body part", "damage multiplier", "bullets hit", "knockback", "hit mode", "attack data"),
    16: ("minimum damage", "maximum damage", "weapon", "attacker", "hit mode", "melee attack"),
    61: ("effect type", "weapon", "hit mode", "target"),
}
HIT_MODES = {
    0: "left weapon primary", 1: "left weapon secondary", 2: "right weapon primary", 3: "right weapon secondary",
    4: "punch", 5: "kick", 6: "left weapon reload", 7: "right weapon reload", 8: "strong punch",
    9: "hammer punch", 10: "haymaker", 11: "jab", 12: "palm strike", 13: "piercing strike",
    14: "strong kick", 15: "snap kick", 16: "power kick", 17: "hip kick", 18: "hook kick", 19: "piercing kick",
}
HOOK_TRACE = re.compile(r"hook:\s*(\d+)\s*\.\s*scripts:\s*(\d+)\s*\.\s*args:\s*(\[.*?\])\s*\.\s*returns:\s*(\[.*?\])", re.IGNORECASE | re.DOTALL)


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
        self.root.geometry(str(self.settings.get("geometry", "1280x900+80+80")))
        self.topmost = tk.BooleanVar(value=bool(self.settings.get("topmost", True)))
        self._apply_topmost()
        self.root.protocol("WM_DELETE_WINDOW", self.close)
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
        self.type_filter_vars: dict[str, tk.BooleanVar] = {}
        self._menu_types: tuple[str, ...] = ()
        self.follow = tk.BooleanVar(value=True)
        self.paused = tk.BooleanVar(value=False)
        self.show_perception_hooks = tk.BooleanVar(value=False)
        self.key_choice = tk.StringVar(value="Toggle cursor (m)")
        self.wait_choice = tk.StringVar(value="1 second")
        self.target_choice = tk.StringVar()
        self.observed_targets: dict[str, tuple[int, int]] = {}
        self.status_text = tk.StringVar(value="Choose a session or open a session.jsonl file.")

        self._apply_theme()
        self._build_ui()
        self.refresh_sessions()
        self.root.after(500, self._poll_file)
        self.root.after(100, self._drain_results)
        self.root.after(2000, self._refresh_sessions)
        self.root.after(250, self._receive_viewer_requests)

    def _apply_theme(self) -> None:
        self.root.configure(background="#080808")
        style = ttk.Style(self.root)
        try:
            style.theme_use("clam")
        except tk.TclError:
            pass
        style.configure("TFrame", background="#080808")
        style.configure("TLabel", background="#080808", foreground="#f2f0e8", font=("Tahoma", 10))
        style.configure("Dim.TLabel", background="#080808", foreground="#a3a293")
        style.configure("TLabelframe", background="#121212", foreground="#b5a020", bordercolor="#24231e", borderwidth=1, relief="flat")
        style.configure("TLabelframe.Label", background="#121212", foreground="#e3b61a", font=("Tahoma", 10, "bold"))
        style.configure("TButton", background="#1a1a18", foreground="#e3b61a", bordercolor="#7a630c", borderwidth=0, padding=(14, 13), relief="flat", focuscolor="#ffd229", font=("Tahoma", 10, "bold"))
        style.map("TButton", background=[("active", "#14202a"), ("pressed", "#2b2408")], foreground=[("active", "#9fd2ff")], bordercolor=[("focus", "#ffd229"), ("active", "#3b6e96")])
        style.configure("TEntry", fieldbackground="#0b0b0b", foreground="#f2f0e8", insertcolor="#ffd229", bordercolor="#2c2a22", lightcolor="#ffd229", darkcolor="#2c2a22", borderwidth=1, padding=(10, 12), focuscolor="#ffd229", font=("Tahoma", 11))
        style.map("TEntry", bordercolor=[("focus", "#ffd229")], lightcolor=[("focus", "#ffd229")])
        style.configure("TCombobox", fieldbackground="#1a1a18", background="#1a1a18", foreground="#f2f0e8", arrowcolor="#e3b61a", bordercolor="#2c2a22", lightcolor="#ffd229", darkcolor="#2c2a22", borderwidth=1, padding=(9, 11), focuscolor="#ffd229", font=("Tahoma", 11))
        style.map("TCombobox", fieldbackground=[("readonly", "#1a1a18")], foreground=[("readonly", "#f2f0e8")], bordercolor=[("focus", "#ffd229")])
        style.configure("TCheckbutton", background="#080808", foreground="#a3a293", padding=(8, 10), font=("Tahoma", 10))
        style.map("TCheckbutton", foreground=[("active", "#9fd2ff")])
        style.configure("Treeview", background="#080808", fieldbackground="#080808", foreground="#f2f0e8", rowheight=34, borderwidth=0, font=("Consolas", 10))
        style.configure("Treeview.Heading", background="#1a1a18", foreground="#b5a020", relief="flat", borderwidth=0, padding=(8, 8), font=("Tahoma", 10, "bold"))
        style.map("Treeview", background=[("selected", "#2b2408")], foreground=[("selected", "#ffd229")])
        style.map("Treeview.Heading", background=[("active", "#14202a")], foreground=[("active", "#9fd2ff")])
        style.configure("Horizontal.TScrollbar", background="#1a1a18", troughcolor="#080808", bordercolor="#24231e", arrowcolor="#b5a020", arrowsize=18)
        style.configure("Vertical.TScrollbar", background="#1a1a18", troughcolor="#080808", bordercolor="#24231e", arrowcolor="#b5a020", arrowsize=18)

    def _build_ui(self) -> None:
        outer = ttk.Frame(self.root, padding=8)
        outer.pack(fill="both", expand=True)

        source = ttk.LabelFrame(outer, text="Runner workspace / session", padding=6)
        source.pack(fill="x")
        ttk.Entry(source, textvariable=self.workspace).pack(side="left", fill="x", expand=True)
        ttk.Button(source, text="Browse…", command=self.choose_workspace).pack(side="left", padx=(6, 0))
        ttk.Button(source, text="Refresh", command=self.refresh_sessions).pack(side="left", padx=(6, 0))
        self.session_box = ttk.Combobox(source, textvariable=self.session_choice, state="readonly", width=37)
        self.session_box.pack(side="left", padx=(6, 0))
        self.session_box.bind("<<ComboboxSelected>>", lambda _event: self.select_session())
        ttk.Button(source, text="Open JSONL…", command=self.open_record).pack(side="left", padx=(6, 0))

        filters = ttk.Frame(outer, padding=(0, 7))
        filters.pack(fill="x")
        ttk.Label(filters, text="Filter").pack(side="left")
        search = ttk.Entry(filters, textvariable=self.filter_text, width=38)
        search.pack(side="left", padx=(6, 12))
        search.bind("<KeyRelease>", lambda _event: self.render_records())
        ttk.Label(filters, text="Type").pack(side="left")
        self.type_menu = tk.Menu(filters, tearoff=0, background="#121212", foreground="#f2f0e8", activebackground="#14202a", activeforeground="#9fd2ff", selectcolor="#e3b61a", borderwidth=0, activeborderwidth=0, font=("Tahoma", 10))
        self.type_button = ttk.Menubutton(filters, text="Types · All", direction="below", menu=self.type_menu)
        self.type_button.pack(side="left", padx=(6, 12))
        ttk.Checkbutton(filters, text="Show perception hooks", variable=self.show_perception_hooks, command=self.render_records).pack(side="left")
        ttk.Checkbutton(filters, text="Pause tail", variable=self.paused).pack(side="left")
        ttk.Checkbutton(filters, text="Follow latest", variable=self.follow, command=self._follow_latest_changed).pack(side="left", padx=(8, 0))
        ttk.Checkbutton(filters, text="Always on top", variable=self.topmost, command=self._apply_topmost).pack(side="left", padx=(8, 0))
        ttk.Label(filters, textvariable=self.status_text, anchor="e").pack(side="right", fill="x", expand=True)

        stream_frame = ttk.LabelFrame(outer, text="Telemetry feed · repeated hook calls are grouped", padding=4)
        stream_frame.pack(fill="both", expand=True)
        self.stream = ttk.Treeview(stream_frame, columns=("time", "kind", "summary", "count"), show="tree headings", selectmode="browse")
        self.stream.heading("#0", text="")
        self.stream.column("#0", width=24, minwidth=24, stretch=False, anchor="center")
        self.stream.heading("time", text="Time")
        self.stream.heading("kind", text="Type")
        self.stream.heading("summary", text="Telemetry")
        self.stream.heading("count", text="Count")
        self.stream.column("time", width=160, minwidth=130, stretch=False, anchor="w")
        self.stream.column("kind", width=145, minwidth=120, stretch=False, anchor="w")
        self.stream.column("summary", width=760, minwidth=260, stretch=True, anchor="w")
        self.stream.column("count", width=90, minwidth=74, stretch=False, anchor="center")
        self.stream.tag_configure("bad", foreground="#ff6b5e")
        self.stream.tag_configure("warn", foreground="#f0b64a")
        self.stream.tag_configure("dim", foreground="#737267")
        self.stream.tag_configure("event", foreground="#9fd2ff")
        self.stream.tag_configure("dialog", foreground="#9fd2ff")
        self.stream.tag_configure("monitor", foreground="#a9d892")
        yscroll = ttk.Scrollbar(stream_frame, orient="vertical", command=self.stream.yview)
        xscroll = ttk.Scrollbar(stream_frame, orient="horizontal", command=self.stream.xview)
        self._feed_scrollbar = yscroll
        self._rendering_feed = False
        self.stream.configure(yscrollcommand=self._feed_yview, xscrollcommand=xscroll.set)
        self.stream.grid(row=0, column=0, sticky="nsew")
        yscroll.grid(row=0, column=1, sticky="ns")
        xscroll.grid(row=1, column=0, sticky="ew")
        stream_frame.rowconfigure(0, weight=1)
        stream_frame.columnconfigure(0, weight=1)
        self.stream.bind("<<TreeviewSelect>>", self.show_selected)
        self.stream.bind("<<TreeviewOpen>>", self.expand_group)
        self.stream.bind("<Control-c>", self.copy_selected_records)
        self.feed_menu = tk.Menu(stream_frame, tearoff=0, background="#121212", foreground="#f2f0e8", activebackground="#14202a", activeforeground="#9fd2ff", borderwidth=0)
        self.feed_menu.add_command(label="Copy row summary", command=self.copy_row_summary)
        self.feed_menu.add_command(label="Copy raw event record(s)", command=self.copy_selected_records)
        self.stream.bind("<Button-3>", self._show_feed_menu)
        self.stream.bind("<Control-Button-1>", self._show_feed_menu)

        details = ttk.Panedwindow(outer, orient="horizontal")
        details.pack(fill="x", pady=(7, 0))
        event_box = ttk.LabelFrame(details, text="Selected event", padding=4)
        detail_tools = ttk.Frame(event_box)
        detail_tools.pack(fill="x", pady=(0, 4))
        ttk.Button(detail_tools, text="Copy selected text", command=self.copy_detail_selection).pack(side="left", padx=(0, 5))
        ttk.Button(detail_tools, text="Copy event record", command=self.copy_selected_records).pack(side="left")
        self.details = tk.Text(event_box, height=8, wrap="word", font=("Consolas", 10), state="disabled",
                               background="#0b0b0b", foreground="#f2f0e8", insertbackground="#ffd229",
                               selectbackground="#2b2408", selectforeground="#ffd229", borderwidth=0)
        self.details.pack(fill="both", expand=True)
        self.details.bind("<Control-c>", self.copy_detail_selection)
        self.details.bind("<Control-C>", self.copy_detail_selection)
        self.details_menu = tk.Menu(event_box, tearoff=0, background="#121212", foreground="#f2f0e8", activebackground="#14202a", activeforeground="#9fd2ff", borderwidth=0)
        self.details_menu.add_command(label="Copy selected text", command=self.copy_detail_selection)
        self.details_menu.add_command(label="Copy all details", command=self.copy_all_details)
        self.details.bind("<Button-3>", self._show_details_menu)
        self.details.bind("<Control-Button-1>", self._show_details_menu)
        details.add(event_box, weight=3)

        control = ttk.LabelFrame(outer, text="Manual control", padding=6)
        control.pack(fill="x", pady=(7, 0))
        toolbar = ttk.Frame(control)
        toolbar.grid(row=0, column=0, sticky="ew")
        for column, (label, key) in enumerate((("Observe", None), ("Status", None), ("Toggle cursor", "m"), ("Inventory", "i"), ("Skilldex", "s"), ("Switch hands", "b"), ("Attack mode", "n"), ("End turn", "space"))):
            action = self.send_status if label == "Status" else (lambda: self.send_command("observe")) if key is None else (lambda chosen=key: self.send_key(chosen))
            ttk.Button(toolbar, text=label, command=action).grid(row=0, column=column, padx=3, pady=3, sticky="ew")
            toolbar.columnconfigure(column, weight=1)
        ttk.Label(control, text="Observed target").grid(row=1, column=0, sticky="w", padx=(4, 8), pady=4)
        self.target_box = ttk.Combobox(control, textvariable=self.target_choice, state="readonly", width=58, values=[])
        self.target_box.grid(row=1, column=0, sticky="ew", padx=(122, 160), pady=3)
        ttk.Button(control, text="Use / move to target", command=self.click_selected_target).grid(row=1, column=0, sticky="e", padx=3, pady=3)
        ttk.Label(control, text="Key action").grid(row=2, column=0, sticky="w", padx=(4, 8), pady=4)
        key_options = ("Toggle cursor (m)", "Open inventory (i)", "Open skilldex (s)", "Switch hands (b)", "Change attack mode (n)", "End turn (space)", "Enter", "Escape", "Up", "Down", "Left", "Right", "Dialog choice 1", "Dialog choice 2", "Dialog choice 3", "Dialog choice 4", "Dialog choice 5", "Dialog choice 6", "Dialog choice 7", "Dialog choice 8", "Dialog choice 9")
        ttk.Combobox(control, textvariable=self.key_choice, state="readonly", width=30, values=key_options).grid(row=2, column=0, sticky="w", padx=(122, 4), pady=3)
        ttk.Button(control, text="Press key", command=self.send_selected_key).grid(row=2, column=0, sticky="w", padx=(465, 4), pady=3)
        ttk.Label(control, text="Wait").grid(row=2, column=0, sticky="w", padx=(570, 4), pady=4)
        ttk.Combobox(control, textvariable=self.wait_choice, state="readonly", width=12, values=("1 second", "2 seconds", "5 seconds", "10 seconds")).grid(row=2, column=0, sticky="w", padx=(630, 4), pady=3)
        ttk.Button(control, text="Wait", command=self.wait_selected).grid(row=2, column=0, sticky="w", padx=(790, 4), pady=3)
        control.columnconfigure(0, weight=1)
        output_frame = ttk.LabelFrame(outer, text="Control response", padding=4)
        output_frame.pack(fill="x", pady=(5, 0))
        self.result_label = tk.Text(output_frame, height=4, wrap="word", font=("Consolas", 10), state="disabled",
                                    background="#0b0b0b", foreground="#f2f0e8", insertbackground="#ffd229",
                                    selectbackground="#2b2408", selectforeground="#ffd229", borderwidth=0)
        self.result_label.pack(fill="x")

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
        found: list[tuple[str, Path, dict, Path | None]] = []
        for key, entry in list(self.known_sessions.items()):
            record = entry["record"]
            metadata = entry["metadata"]
            if not record.exists():
                del self.known_sessions[key]
                continue
            data = dict(entry["session"])
            if metadata and metadata.exists():
                try:
                    data = json.loads(metadata.read_text(encoding="utf-8"))
                    entry["session"] = data
                except (OSError, ValueError):
                    pass
            else:
                metadata = None
                entry["metadata"] = None
                data["status"] = "ended"
                entry["session"] = data
            state = data.get("status", "unknown")
            if not metadata:
                state = "ended"
            if self._record_has_game_exit(record):
                state = "ended"
                data["status"] = "ended"
                entry["session"] = data
            sid = data.get("sessionId", record.parent.name)
            found.append((f"{sid} · {state}", record, data, metadata))
        found.sort(key=lambda item: str(item[1]), reverse=True)
        labels = [entry[0] for entry in found]
        self.session_box["values"] = labels
        self._found_sessions = found
        if labels:
            preferred_label = next((label for label, record, _session, _metadata in found if self.preferred_session_file and record.resolve() == self.preferred_session_file), None)
            if preferred_label:
                self.session_choice.set(preferred_label)
                self.preferred_session_file = None
            elif self.session_choice.get() not in labels:
                self.session_choice.set(labels[0])
            self.select_session()
        else:
            self.session_box.set("")
            self.status_text.set("No sessions found; open a JSONL file to browse offline.")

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
        label = self.session_choice.get()
        for item_label, record, session, metadata in getattr(self, "_found_sessions", []):
            if item_label == label:
                self.session = session
                self.session_metadata_path = metadata
                if not self.record_path or self.record_path.resolve() != record.resolve():
                    self.set_record(record)
                return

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
            self.session = None
            self.session_metadata_path = None
            self.session_box.set("")
            self.set_record(Path(name))

    def set_record(self, path: Path) -> None:
        self.record_path = path
        self.records.clear()
        self.offset = 0
        self.pending = b""
        self._record_reset = False
        self.last_size = 0
        self._read_new_lines()
        self.status_text.set(f"{path} · {len(self.records)} events")
        self.render_records()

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

    def _poll_file(self) -> None:
        if self.record_path:
            before = len(self.records)
            if not self.paused.get():
                self._record_reset = False
                self._read_new_lines()
                if self._record_reset:
                    self.render_records()
                elif len(self.records) > before:
                    self._append_feed(before)
            ended = bool(self.session and self.session.get("status") == "ended") or bool(self.session_metadata_path and not self.session_metadata_path.exists())
            lifecycle = " · session ended" if ended else ""
            self.status_text.set(f"{self.record_path.name} · {len(self.records)} events · {self.offset:,} bytes{lifecycle}")
        self.root.after(500, self._poll_file)

    @staticmethod
    def _kind(item: dict) -> str:
        received = item.get("received")
        if isinstance(received, dict):
            kind = str(received.get("type", "record"))
            if kind == "log":
                hook = F2Viewer._parse_hook_trace(str(received.get("text", "")))
                if hook:
                    return f"HOOK {hook['name']}"
            return f"event: {received.get('name', 'event')}" if kind == "event" else kind
        for key in ("type", "event", "heartbeat", "sent", "intent", "received", "warning", "exit", "patched", "checkpoint", "hang", "unreadable"):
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

    def render_records(self) -> None:
        types = sorted({self._kind(item) for _, item in self.records})
        self._sync_type_menu(types)
        needle = self.filter_text.get().strip().casefold()
        selected_types = {kind for kind, variable in self.type_filter_vars.items() if variable.get()}
        visible: list[tuple[str, dict]] = []
        for entry in self.records:
            raw, item = entry
            if self._is_perception_hook(item) and not self.show_perception_hooks.get():
                continue
            if self._kind(item) not in selected_types:
                continue
            if needle and needle not in raw.casefold():
                continue
            visible.append(entry)
        should_follow = self.follow.get()
        self._rendering_feed = True
        existing_rows = self.stream.get_children()
        if existing_rows:
            self.stream.delete(*existing_rows)
        self.feed_nodes: dict[str, dict] = {}
        self._top_nodes: list[dict] = []
        self._hook_groups: dict[tuple[str, str], dict] = {}
        self._single_hooks: dict[tuple[str, str], dict] = {}
        self._visible_records = visible
        grouped: dict[tuple[str, str], list[tuple[str, dict]]] = {}
        for raw, item in visible:
            signature = self._hook_signature(item)
            if signature:
                grouped.setdefault(signature, []).append((raw, item))
        emitted: set[tuple[str, str]] = set()
        index = 0
        while index < len(visible):
            signature = self._hook_signature(visible[index][1])
            if signature and len(grouped.get(signature, [])) > 1:
                if signature not in emitted:
                    entries = grouped[signature]
                    self._insert_group(entries, signature)
                    emitted.add(signature)
            else:
                raw, item = visible[index]
                self._insert_event("", raw, item)
            index += 1
        if should_follow and visible:
            children = self.stream.get_children()
            if children:
                self.stream.see(children[-1])
        self._rendering_feed = False
        self.status_text.set(f"{self.record_path.name if self.record_path else 'No file'} · {len(visible)} shown / {len(self.records)} events")

    def _append_feed(self, start: int) -> None:
        needle = self.filter_text.get().strip().casefold()
        self._sync_type_menu(sorted({self._kind(record) for _raw, record in self.records}))
        selected_types = {kind for kind, variable in self.type_filter_vars.items() if variable.get()}
        self._rendering_feed = True
        last_changed_iid = None
        for raw, item in self.records[start:]:
            if self._is_perception_hook(item) and not self.show_perception_hooks.get():
                continue
            if self._kind(item) not in selected_types:
                continue
            if needle and needle not in raw.casefold():
                continue
            self._visible_records.append((raw, item))
            signature = self._hook_signature(item)
            if signature and signature in self._hook_groups:
                previous = self._hook_groups[signature]
                previous["entries"].append((raw, item))
                node = self.feed_nodes[previous["iid"]]
                node["entries"] = previous["entries"]
                values = list(self.stream.item(previous["iid"], "values"))
                values[0] = f"{self._record_time(previous['entries'][0][1])}–{self._record_time(item)}"
                values[3] = f"{len(previous['entries'])} calls"
                self.stream.item(previous["iid"], values=values)
                if node.get("loaded"):
                    for child in self.stream.get_children(previous["iid"]):
                        self.stream.delete(child)
                    node["loaded"] = False
                    self.stream.insert(previous["iid"], "end", text="", values=("", "", "Expand to inspect calls", ""))
                    if self.stream.item(previous["iid"], "open"):
                        self._populate_group(previous["iid"], node)
                if self.follow.get():
                    self.stream.see(previous["iid"])
                last_changed_iid = previous["iid"]
            elif signature and signature in self._single_hooks:
                previous = self._single_hooks.pop(signature)
                position = self.stream.index(previous["iid"])
                top_position = self._top_nodes.index(previous)
                self.stream.delete(previous["iid"])
                self.feed_nodes.pop(previous["iid"], None)
                last_changed_iid = self._insert_group(previous["entries"] + [(raw, item)], signature, position, top_position)
            else:
                self._insert_event("", raw, item)
                if self._top_nodes:
                    last_changed_iid = self._top_nodes[-1]["iid"]
        if self.follow.get() and self._top_nodes:
            self.stream.see(last_changed_iid or self._top_nodes[-1]["iid"])
        self._rendering_feed = False
        self.status_text.set(f"{self.record_path.name if self.record_path else 'No file'} · {len(self._visible_records)} shown / {len(self.records)} events")

    def _insert_group(self, entries: list[tuple[str, dict]], signature: tuple[str, str], position: int = "end", top_position: int | None = None) -> str:
        script, procedure = signature
        label = f"{script}.{procedure}" if procedure else script
        row_kind = "SCRIPT HOOK" if procedure else f"HOOK {script}"
        time_range = self._record_time(entries[0][1]) if len(entries) == 1 else f"{self._record_time(entries[0][1])}–{self._record_time(entries[-1][1])}"
        iid = self.stream.insert("", position, values=(time_range, row_kind, label, f"{len(entries)} calls"), tags=("event",), open=False)
        node = {"kind": "group", "entries": entries, "loaded": False, "label": label, "hook_trace": not bool(procedure)}
        self.feed_nodes[iid] = node
        self.stream.insert(iid, "end", text="", values=("", "", "Expand to inspect calls", ""))
        top_node = {"iid": iid, "signature": signature, "entries": entries, "kind": "group"}
        self._top_nodes.insert(top_position if top_position is not None else len(self._top_nodes), top_node)
        self._hook_groups[signature] = top_node
        return iid

    def _sync_type_menu(self, types: list[str]) -> None:
        for kind in types:
            self.type_filter_vars.setdefault(kind, tk.BooleanVar(value=True))
        type_key = tuple(types)
        if type_key != self._menu_types:
            if self.type_menu.index("end") is not None:
                self.type_menu.delete(0, "end")
            self.type_menu.add_command(label="All on", command=self._choose_all_types)
            self.type_menu.add_command(label="All off", command=self._choose_no_types)
            self.type_menu.add_separator()
            for kind in types:
                self.type_menu.add_checkbutton(label=kind, variable=self.type_filter_vars[kind], command=self._type_filter_changed)
            self._menu_types = type_key
        selected = sum(self.type_filter_vars[kind].get() for kind in types)
        self.type_button.configure(text=f"Types · {selected}/{len(types)}")

    def _choose_all_types(self) -> None:
        for variable in self.type_filter_vars.values():
            variable.set(True)
        self.render_records()

    def _choose_no_types(self) -> None:
        for variable in self.type_filter_vars.values():
            variable.set(False)
        self.render_records()

    def _type_filter_changed(self) -> None:
        self.render_records()

    def _follow_latest_changed(self) -> None:
        if self.follow.get():
            self._rendering_feed = True
            children = self.stream.get_children()
            if children:
                self.stream.see(children[-1])
            self._rendering_feed = False

    def _feed_yview(self, first: str, last: str) -> None:
        self._feed_scrollbar.set(first, last)
        if not self._rendering_feed:
            self.follow.set(float(last) >= 0.99999)

    @staticmethod
    def _record_time(item: dict) -> str:
        return str(item.get("time", ""))[11:19]

    @staticmethod
    def _hook_signature(item: dict) -> tuple[str, str] | None:
        message = item.get("received")
        if isinstance(message, dict) and message.get("type") == "event" and message.get("name") == "script":
            return (str(message.get("script", "unknown script")), str(message.get("proc", "unknown procedure")))
        if isinstance(message, dict) and message.get("type") == "log":
            hook = F2Viewer._parse_hook_trace(str(message.get("text", "")))
            if hook:
                return (hook["name"], "")
        return None

    @staticmethod
    def _is_perception_hook(item: dict) -> bool:
        message = item.get("received")
        if not isinstance(message, dict) or message.get("type") != "log":
            return False
        hook = F2Viewer._parse_hook_trace(str(message.get("text", "")))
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

    def _format_hook_value(self, value) -> str:
        if isinstance(value, dict):
            if "pid" in value:
                try:
                    pid = int(value["pid"])
                except (TypeError, ValueError):
                    return f"object PID {value['pid']}"
                name = self.pid_names.get(pid)
                if not name and pid >= 16777216:
                    name = f"critter prototype {pid - 16777216}"
                return f"{name or f'prototype {pid}'} (PID {pid})"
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

    def _format_hook_trace(self, hook: dict) -> str:
        labels = HOOK_ARGUMENTS.get(hook["id"], ())
        fields = []
        for index, value in enumerate(hook["args"]):
            label = labels[index] if index < len(labels) else f"argument {index}"
            if label == "hit mode":
                try:
                    value_text = HIT_MODES.get(int(value), str(value))
                except (TypeError, ValueError):
                    value_text = self._format_hook_value(value)
            elif label in ("aimed attack", "use distance", "melee attack") and value in (0, 1):
                value_text = "yes" if value else "no"
            else:
                value_text = self._format_hook_value(value)
            fields.append(f"{label}: {value_text}")
        scripts = f"{hook['scripts']} script{'s' if hook['scripts'] != 1 else ''} registered"
        returns = "no override" if not hook["returns"] else "returns " + ", ".join(self._format_hook_value(value) for value in hook["returns"])
        return f"{scripts} · " + " · ".join(fields) + f" · {returns}"

    @classmethod
    def _record_tag(cls, item: dict) -> str:
        message = item.get("received", item)
        kind = cls._kind(item).casefold()
        if isinstance(message, dict) and (message.get("type") in ("crash", "error") or message.get("name") in ("script_error", "script_error_summary")):
            return "bad"
        if isinstance(message, dict) and message.get("type") == "log" and cls._parse_hook_trace(str(message.get("text", ""))):
            return "event"
        if kind in ("warning", "hang", "unreadable", "issue"):
            return "warn"
        if kind == "heartbeat":
            return "dim"
        if kind.startswith("event:"):
            return "event"
        if kind == "dialog":
            return "dialog"
        if kind == "monitor":
            return "monitor"
        return ""

    def _record_summary(self, item: dict) -> tuple[str, str]:
        message = item.get("received")
        if isinstance(message, dict):
            kind = str(message.get("type", "record"))
            if kind == "log":
                hook = self._parse_hook_trace(str(message.get("text", "")))
                if hook:
                    return f"HOOK {hook['name']}", self._format_hook_trace(hook)
                text = self._display_text(message.get("text", "")).strip()
                ambient = re.match(r"Gsound:\s*playing ambient map sfx:\s*(.+)", text, re.IGNORECASE)
                music = re.match(r"Gsound:\s*playing (?:music|music track):\s*(.+)", text, re.IGNORECASE)
                if ambient:
                    return "MUSIC", f"Ambient map sound · {ambient.group(1)}"
                if music:
                    return "MUSIC", f"Music track · {music.group(1)}"
                return "LOG", text
            if kind == "dialog":
                return "DIALOG", self._display_text(message.get("reply", "Dialog opened"))
            if kind == "event":
                name = str(message.get("name", "event"))
                if name == "script":
                    return "SCRIPT HOOK", f"{message.get('script', '?')}.{message.get('proc', '?')} · {self._display_text(message.get('target', 'no target'))} · tile {self._display_text(message.get('tile', '?'))}"
                if name in ("script_error", "script_error_summary"):
                    return "SCRIPT ERROR", f"{message.get('script', '?')}.{message.get('proc', '?')} · {self._display_text(message.get('message', ''))} · x{message.get('count', 1)}"
                if name == "variable":
                    return "VARIABLE", f"Global {message.get('id', '?')}: {self._display_text(message.get('from', '?'))} → {self._display_text(message.get('to', '?'))}"
                if name == "attack":
                    target = message.get("at") if isinstance(message.get("at"), dict) else {}
                    return "ATTACK", f"{self._display_text(message.get('by', '?'))} → {target.get('name', '?')} · {'hit' if message.get('hit') else 'miss'} · {self._display_text(message.get('damage', 0))} damage"
                fields = ("script", "proc", "target", "tile", "who", "id", "from", "to", "damage", "hit")
                summary = " · ".join(f"{self._humanize_key(field)} {self._format_hook_value(message[field])}" for field in fields if message.get(field) is not None)
                return name.replace("-", " ").upper(), summary or " · ".join(f"{self._humanize_key(key)}: {self._format_hook_value(value)}" for key, value in message.items() if key not in ("type", "name")) or name
            if kind in ("monitor", "float", "popup", "issue", "error", "crash", "log"):
                prefix = str(message.get("name", ""))
                content = str(message.get("text", message.get("reply", message.get("message", ""))))
                return kind.upper(), f"{prefix}: {content}" if prefix else content or self._format_hook_value(message)
            return kind.upper(), str(message.get("text", message.get("name", ""))) or self._format_hook_value(message)
        if "sent" in item:
            sent = item["sent"]
            details = " · ".join(f"{self._humanize_key(key)} {self._format_hook_value(value)}" for key, value in sent.items() if key != "cmd")
            return "COMMAND", str(sent.get("cmd", "command")) + (f" · {details}" if details else "")
        if "intent" in item:
            return "INTENT", str(item["intent"])
        if "heartbeat" in item:
            beat = item["heartbeat"]
            return "HEARTBEAT", f"{beat.get('screen', '?')} · sample {beat.get('count', '?')}"
        for field in ("warning", "patched", "checkpoint", "hang", "exit", "unreadable"):
            if field in item:
                value = item[field]
                return field.upper(), self._format_hook_value(value)
        return "RECORD", self._format_hook_value(item)

    def _insert_event(self, parent: str, raw: str, item: dict) -> str:
        kind, summary = self._record_summary(item)
        count = ""
        iid = self.stream.insert(parent, "end", values=(self._record_time(item), kind, summary, count), tags=((self._record_tag(item),) if self._record_tag(item) else ()))
        self.feed_nodes[iid] = {"kind": "event", "entries": [(raw, item)]}
        if not parent:
            top_node = {"iid": iid, "signature": self._hook_signature(item), "entries": [(raw, item)], "kind": "event"}
            self._top_nodes.append(top_node)
            if top_node["signature"]:
                self._single_hooks[top_node["signature"]] = top_node
        return iid

    def expand_group(self, _event=None) -> None:
        iid = self.stream.focus()
        if not iid:
            selection = self.stream.selection()
            if not selection:
                return
            iid = selection[0]
        node = self.feed_nodes.get(iid)
        if not node or node.get("loaded"):
            return
        self._populate_group(iid, node)

    def _populate_group(self, iid: str, node: dict) -> None:
        if node.get("loaded"):
            return
        for child in self.stream.get_children(iid):
            self.stream.delete(child)
        entries = node["entries"]
        if node["kind"] == "group" and len(entries) > 100:
            for start in range(0, len(entries), 100):
                page_entries = entries[start:start + 100]
                end = start + len(page_entries)
                page = self.stream.insert(iid, "end", values=("", "DETAILS", f"Calls {start + 1}–{end}", f"{len(page_entries)} calls"), open=False)
                self.feed_nodes[page] = {"kind": "page", "entries": page_entries, "loaded": False, "label": f"Calls {start + 1}–{end}"}
                self.stream.insert(page, "end", text="", values=("", "", "Expand to inspect events", ""))
        else:
            for raw, item in entries:
                self._insert_event(iid, raw, item)
        node["loaded"] = True

    def show_selected(self, _event=None) -> None:
        selection = self.stream.selection()
        if not selection:
            return
        node = self.feed_nodes.get(selection[0])
        if not node:
            return
        if node["kind"] == "group":
            _raw, first = node["entries"][0]
            _last_raw, last = node["entries"][-1]
            first_kind, first_summary = self._record_summary(first)
            last_kind, last_summary = self._record_summary(last)
            category = "Repeated engine hook" if node.get("hook_trace") else "Repeated script procedure"
            text = f"{category} · {node['label']}\n{len(node['entries'])} calls · {self._record_time(first)}–{self._record_time(last)}. Expand the row to browse every occurrence.\n\nFirst: {first_kind} · {first_summary}\n\nLatest: {last_kind} · {last_summary}\n\nUse Copy event record to copy every raw occurrence."
        elif node["kind"] == "page":
            text = f"{node['label']} · {len(node['entries'])} events. Expand this row to inspect individual records."
        else:
            _raw, item = node["entries"][0]
            kind, summary = self._record_summary(item)
            text = f"{self._record_time(item)} · {kind}\n\n{summary}\n\nTelemetry fields:\n{self._human_record(item)}"
        self.details.configure(state="normal")
        self.details.delete("1.0", "end")
        self.details.insert("1.0", text)
        self.details.configure(state="disabled")

    def _show_feed_menu(self, event) -> str:
        iid = self.stream.identify_row(event.y)
        if iid:
            self.stream.selection_set(iid)
            self.stream.focus(iid)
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

    def copy_row_summary(self, _event=None) -> str:
        selection = self.stream.selection()
        if selection:
            values = self.stream.item(selection[0], "values")
            self._clipboard(" · ".join(str(value) for value in values if value))
        return "break"

    def copy_selected_records(self, _event=None) -> str:
        selection = self.stream.selection()
        if selection:
            node = self.feed_nodes.get(selection[0])
            if node and node.get("entries"):
                self._clipboard("\n".join(raw for raw, _item in node["entries"]))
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

    def send_status(self) -> None:
        if not self.session:
            messagebox.showinfo("No live session", "Select a session with runner metadata to read its live status.")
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
        if not self.session:
            messagebox.showinfo("No live session", "Select a session with runner metadata to send game controls.")
            return
        session = dict(self.session)
        if not session.get("port") or not session.get("token"):
            messagebox.showerror("Session unavailable", "This session file has no live control endpoint.")
            return
        if session.get("status") == "ended":
            messagebox.showinfo("Session ended", "This game session has ended. Select a live session to send controls.")
            return
        self._set_output(f"Sending {payload['command']}…")

        def work() -> None:
            try:
                request = Request(
                    f"http://127.0.0.1:{session['port']}/",
                    data=json.dumps(payload).encode("utf-8"),
                    headers={"Content-Type": "application/json", "x-f2-token": session["token"]},
                    method="POST",
                )
                with urlopen(request, timeout=30) as response:
                    result = json.loads(response.read().decode("utf-8"))
                self.worker_results.put((True, result, payload["command"]))
            except (OSError, URLError, ValueError) as exc:
                self.worker_results.put((False, str(exc), payload["command"]))

        threading.Thread(target=work, daemon=True).start()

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
        settings = {"geometry": self.root.geometry(), "topmost": self.topmost.get()}
        try:
            self.settings_path.write_text(json.dumps(settings, indent=2), encoding="utf-8")
        except OSError:
            pass
        self.server.shutdown()
        self.server.server_close()
        self.root.destroy()

    def _drain_results(self) -> None:
        try:
            while True:
                ok, result, command = self.worker_results.get_nowait()
                if ok and command == "observe":
                    self._update_targets(result)
                rendered = json.dumps(result, ensure_ascii=False, indent=2) if ok else str(result)
                self._set_output(rendered)
        except queue.Empty:
            pass
        self.root.after(100, self._drain_results)


def main() -> None:
    parser = argparse.ArgumentParser(description="Browse Fallout 2 runner telemetry and control a live session.")
    parser.add_argument("--workspace", type=Path, default=Path.cwd(), help="runner repository folder")
    parser.add_argument("--session-file", type=Path, help="select a runner session metadata file at launch")
    args = parser.parse_args()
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

    root = tk.Tk()
    try:
        F2Viewer(root, args.workspace.expanduser(), args.session_file.expanduser() if args.session_file else None, server)
    except Exception:
        server.server_close()
        raise
    threading.Thread(target=server.serve_forever, daemon=True).start()
    root.mainloop()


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
