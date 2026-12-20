import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';
import fs from 'node:fs';

const execute = promisify(execFile);
const hidden = { windowsHide: true, timeout: 5000 };

async function windowInput(pid: number) {
  const { stdout } = await execute('powershell.exe', [
    '-NoProfile', '-NonInteractive', '-Command', `(Get-Process -Id ${pid}).MainWindowHandle.ToInt64()`,
  ], hidden);
  const handle = stdout.trim();
  if (!/^[1-9]\d*$/.test(handle)) throw new Error('No game window found. Start the game before recording.');
  return ['-f', 'gdigrab', '-framerate', '30', '-draw_mouse', '0', '-i', 'hwnd=' + handle];
}

async function encoder() {
  try {
    await execute('ffmpeg', ['-version'], hidden);
    return 'ffmpeg';
  } catch {
    try {
      return (await execute('python', ['-c', 'import imageio_ffmpeg as f; print(f.get_ffmpeg_exe())'], hidden)).stdout.trim();
    } catch {
      throw new Error('Recording needs FFmpeg. Run python -m pip install imageio-ffmpeg');
    }
  }
}

export async function startVideo(pid: number, directory: string) {
  return encodeVideo(await encoder(), await windowInput(pid), directory);
}

export function encodeVideo(executable: string, input: string[], directory: string) {
  const file = path.join(directory, 'video-' + Date.now() + '.mp4');
  const child = spawn(executable, [
    '-n', '-loglevel', 'error', '-progress', 'pipe:1', ...input, '-an',
    '-vf', 'pad=ceil(iw/2)*2:ceil(ih/2)*2', '-c:v', 'libx264', '-preset', 'veryfast',
    '-pix_fmt', 'yuv420p', '-movflags', '+frag_keyframe+empty_moov', '-g', '60', file,
  ], { windowsHide: true });
  let errors = '';
  let stopping = false;
  child.stderr.on('data', data => { errors = (errors + data).slice(-2000); });
  child.on('error', error => { errors = error.message; });
  child.stdin.on('error', () => {}); // The window can close just before a stop request.
  const done = new Promise<string | undefined>(resolve => {
    child.once('close', code => {
      const saved = fs.existsSync(file) && fs.statSync(file).size > 0;
      resolve(code === 0 && saved ? undefined : errors.trim() || 'Video capture failed');
    });
  });
  function stop() {
    if (!stopping) {
      stopping = true;
      child.stdin.end('q\n');
      const timer = setTimeout(() => child.kill(), 5000);
      void done.then(() => clearTimeout(timer));
    }
    return done;
  }
  const ready = new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error('Timed out waiting for the first video frame'));
      void stop();
    }, 10000);
    child.stdout.on('data', data => {
      if (/frame=\s*[1-9]/.test(String(data))) {
        clearTimeout(timer);
        resolve();
      }
    });
    void done.then(error => {
      clearTimeout(timer);
      reject(new Error(error || 'Recorder exited before capturing a frame'));
    });
  });
  return { file, ready, stop, done };
}
