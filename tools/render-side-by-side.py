#!/usr/bin/env python3
"""Render a single side-by-side MP4: gameplay video (left) + synced telemetry feed (right).

Usage:
    python tools/render-side-by-side.py --session-dir <session-dir> [--video <clip.mp4>]
        [--out <output.mp4>] [--start-iso <ISO-8601>] [--title <text>] [--keep-raw]

By default, writes `<session-dir>/side-by-side.mp4` and removes the raw gameplay-only clip
after a successful render (pass --keep-raw to keep it).
"""
from __future__ import annotations

import argparse
import json
import subprocess
import sys
from datetime import datetime
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont


def parse_ts(s: str) -> float:
    return datetime.fromisoformat(s.replace("Z", "+00:00")).timestamp()


def find_mono_font() -> str:
    candidates = [
        r"C:\Windows\Fonts\consola.ttf",
        r"C:\Windows\Fonts\lucon.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf",
        "/System/Library/Fonts/Menlo.ttc",
    ]
    for p in candidates:
        if Path(p).exists():
            return p
    return ""


def wrap_line(text: str, max_chars: int = 58) -> list[str]:
    words = text.split(" ")
    lines: list[str] = []
    cur = ""
    for w in words:
        if len(cur) + len(w) + (1 if cur else 0) <= max_chars:
            cur = (cur + " " + w).strip()
        else:
            if cur:
                lines.append(cur)
            cur = w
    if cur:
        lines.append(cur)
    return lines or [""]


def load_events(jsonl: Path, t_start: float) -> list[list]:
    raw_events: list[tuple[float, str, str]] = []
    recent_monitors: list[tuple[float, str]] = []

    for line in jsonl.read_text(encoding="utf-8", errors="replace").splitlines():
        line = line.strip()
        if not line:
            continue
        try:
            o = json.loads(line)
        except json.JSONDecodeError:
            continue
        rec = o.get("received")
        if not rec or "time" not in o:
            continue
        rt = rec.get("type")
        if rt not in ("monitor", "log", "float", "dialog"):
            continue

        if rt == "dialog":
            text = f"DIALOG: {rec.get('reply', '')}"
        elif rt == "float":
            text = f"{rec.get('name', '')}: {rec.get('text', '')}"
        else:
            text = rec.get("text") or ""
        text = " ".join(text.strip().splitlines())
        if not text:
            continue

        ts = parse_ts(o["time"])
        if rt == "monitor":
            recent_monitors.append((ts, text))
        elif rt == "log":
            # Drop echoed monitor lines that some CE builds emit as both monitor and log.
            if any(abs(ts - mts) <= 0.35 and mtxt == text for mts, mtxt in recent_monitors[-12:]):
                continue
        raw_events.append((ts, rt, text))

    # Collapse consecutive identical log bursts
    events: list[list] = []
    for ts, rt, text in raw_events:
        if ts - t_start < -20:
            continue
        rel = max(0.0, ts - t_start)
        if rt == "log" and events and events[-1][1] == "log" and events[-1][2] == text:
            events[-1][3] += 1
        else:
            events.append([rel, rt, text, 1])
    return events


def render_side_by_side(
    video: Path,
    jsonl: Path,
    out_mp4: Path,
    start_iso: str | None = None,
    title: str = "TELEMETRY FEED",
    panel_w: int = 640,
    target_h: int = 480,
    keep_raw: bool = False,
) -> None:
    t_start = parse_ts(start_iso) if start_iso else None
    if t_start is None:
        # Infer video start from session.jsonl recording event if present
        for line in jsonl.read_text(encoding="utf-8", errors="replace").splitlines():
            try:
                o = json.loads(line)
            except json.JSONDecodeError:
                continue
            if "video" in o and o.get("recording") is True and "time" in o:
                t_start = parse_ts(o["time"])
    if t_start is None:
        # Fall back to first timestamp in jsonl
        first = json.loads(jsonl.read_text(encoding="utf-8").splitlines()[0])
        t_start = parse_ts(first["time"])

    events = load_events(jsonl, t_start)

    probe = subprocess.check_output([
        "ffprobe", "-v", "error", "-select_streams", "v:0",
        "-show_entries", "stream=width,height,duration",
        "-of", "json", str(video),
    ]).decode()
    meta = json.loads(probe)["streams"][0]
    w, h = int(meta["width"]), int(meta["height"])
    scale_w = int(round(w * target_h / h))
    if scale_w % 2 == 1:
        scale_w += 1
    fps = 30
    duration = float(meta["duration"])
    total_frames = int(round(duration * fps))

    font_path = find_mono_font()
    if font_path:
        font_hdr = ImageFont.truetype(font_path, 16)
        font_sub = ImageFont.truetype(font_path, 12)
        font_row = ImageFont.truetype(font_path, 12)
    else:
        font_hdr = font_sub = font_row = ImageFont.load_default()

    def render_panel(t: float) -> Image.Image:
        img = Image.new("RGB", (panel_w, target_h), (14, 17, 23))
        d = ImageDraw.Draw(img)
        d.rectangle([0, 0, panel_w, 48], fill=(22, 27, 34))
        d.line([0, 48, panel_w, 48], fill=(48, 54, 61), width=1)
        d.text((16, 8), title, fill=(230, 237, 243), font=font_hdr)
        d.text((16, 28), f"t = {t:5.2f}s / {duration:.2f}s  |  side-by-side", fill=(139, 148, 158), font=font_sub)
        d.ellipse([panel_w - 28, 16, panel_w - 14, 30], fill=(248, 81, 73))

        visible = [e for e in events if e[0] <= t]
        rows = []
        for rel, rt, text, cnt in visible:
            label = f"{text}  (x{cnt})" if cnt > 1 else text
            rows.append((rel, rt, wrap_line(label, 58)))

        row_hs = [len(wr) * 16 + 6 for _, _, wr in rows]
        max_h = target_h - 62
        start_idx = 0
        total_h = sum(row_hs)
        while total_h > max_h and start_idx < len(rows) - 1:
            total_h -= row_hs[start_idx]
            start_idx += 1

        y = 58
        for rel, rt, wrapped in rows[start_idx:]:
            if rt == "log":
                badge, bcol, tcol = "ERR", (248, 81, 73), (255, 161, 152)
            elif rt == "float":
                badge, bcol, tcol = "FLT", (210, 153, 34), (242, 204, 96)
            elif rt == "dialog":
                badge, bcol, tcol = "DLG", (88, 166, 255), (185, 220, 255)
            else:
                badge, bcol, tcol = "MON", (63, 185, 80), (230, 237, 243)
            rh = len(wrapped) * 16 + 6
            if rt == "log":
                d.rectangle([10, y - 2, panel_w - 10, y + rh - 4], fill=(42, 18, 20))
            d.text((14, y), f"{rel:4.1f}s", fill=(110, 118, 129), font=font_sub)
            d.text((58, y), f"[{badge}]", fill=bcol, font=font_sub)
            for li, wl in enumerate(wrapped):
                d.text((104, y + li * 16), wl, fill=tcol, font=font_row)
            y += rh

        d.line([0, 0, 0, target_h], fill=(48, 54, 61), width=2)
        return img

    cmd = [
        "ffmpeg", "-y",
        "-i", str(video),
        "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{panel_w}x{target_h}", "-r", str(fps), "-i", "-",
        "-filter_complex", f"[0:v]scale={scale_w}:{target_h}[g];[g][1:v]hstack=inputs=2[v]",
        "-map", "[v]",
        "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "21", "-preset", "fast",
        "-shortest",
        str(out_mp4),
    ]
    proc = subprocess.Popen(cmd, stdin=subprocess.PIPE, stderr=subprocess.PIPE)
    assert proc.stdin is not None
    for i in range(total_frames):
        proc.stdin.write(render_panel(i / fps).tobytes())
    proc.stdin.close()
    _, err = proc.communicate()
    if proc.returncode != 0:
        raise RuntimeError(err.decode(errors="replace")[-1000:])

    if not keep_raw and video.resolve() != out_mp4.resolve() and video.exists():
        video.unlink()


def main() -> int:
    ap = argparse.ArgumentParser(description="Render side-by-side gameplay + telemetry MP4.")
    ap.add_argument("--session-dir", type=Path, help="Session folder containing session.jsonl and video-*.mp4")
    ap.add_argument("--video", type=Path, help="Raw gameplay MP4 (defaults to latest MP4 in --session-dir)")
    ap.add_argument("--jsonl", type=Path, help="session.jsonl path (defaults to <session-dir>/session.jsonl)")
    ap.add_argument("--out", type=Path, help="Output MP4 (defaults to <session-dir>/side-by-side.mp4)")
    ap.add_argument("--start-iso", help="ISO-8601 timestamp when video recording started")
    ap.add_argument("--title", default="TELEMETRY FEED", help="Header text for telemetry panel")
    ap.add_argument("--keep-raw", action="store_true", help="Keep the raw gameplay-only clip after compositing")
    args = ap.parse_args()

    if not args.session_dir and (not args.video or not args.jsonl):
        ap.error("provide --session-dir, or both --video and --jsonl")

    sdir = args.session_dir
    jsonl = args.jsonl or (sdir / "session.jsonl")
    video = args.video
    if not video:
        mp4s = sorted(
            [p for p in sdir.glob("*.mp4") if "side-by-side" not in p.name],
            key=lambda p: p.stat().st_mtime,
            reverse=True,
        )
        if not mp4s:
            print(f"No raw MP4 found in {sdir}", file=sys.stderr)
            return 2
        video = mp4s[0]

    out_mp4 = args.out or (video.parent / "side-by-side.mp4")
    render_side_by_side(
        video=video,
        jsonl=jsonl,
        out_mp4=out_mp4,
        start_iso=args.start_iso,
        title=args.title,
        keep_raw=args.keep_raw,
    )
    print(f"saved: {out_mp4} ({out_mp4.stat().st_size} bytes)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
