import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, unlinkSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { startVideo } from './session-video.ts';

// Opt in because this opens a real test window. Never capture the desktop.
test('record a synthetic Windows session and decode the MP4', {
  skip: process.platform !== 'win32' || !process.env.F2_VIDEO_TEST,
  timeout: 30000,
}, async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'f2-video-'));
  const window = spawn('python', ['-c', `
import tkinter as tk
root = tk.Tk()
root.title("F2 video test")
root.geometry("320x240")
root.configure(bg="red")
root.after(500, lambda: print("ready", flush=True))
root.after(25000, root.destroy)
root.mainloop()
`], { windowsHide: true });
  try {
    await once(window.stdout, 'data');
    const clip = await startVideo(window.pid!, dir);
    try {
      await clip.ready;
      await new Promise(resolve => setTimeout(resolve, 1100));
      assert.equal(await clip.stop(), undefined);
      assert.ok(readFileSync(clip.file).includes(Buffer.from('ftyp')));
      const ffmpeg = process.env.F2_TEST_FFMPEG || 'ffmpeg';
      const pixel = execFileSync(ffmpeg, ['-v', 'error', '-i', clip.file, '-frames:v', '1',
        '-vf', 'scale=1:1', '-pix_fmt', 'rgb24', '-f', 'rawvideo', '-']);
      assert.ok(pixel[0] > 180 && pixel[1] < 60 && pixel[2] < 60, String([...pixel]));
      unlinkSync(clip.file);
      rmdirSync(dir);
    } finally {
      await clip.stop();
    }
  } finally {
    window.kill();
  }
});
