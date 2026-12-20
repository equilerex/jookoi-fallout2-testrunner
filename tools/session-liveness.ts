import fs from 'node:fs';

export interface SessionDescriptorIdentity {
  pid?: number;
  status?: string;
}

/** An ended session descriptor must not claim or terminate a PID later reused by another process. */
export function isSessionProcessAlive(session: SessionDescriptorIdentity, isPidAlive: (pid: number) => boolean): boolean {
  return session.status !== 'ended' && typeof session.pid === 'number' && isPidAlive(session.pid);
}

/** A replacement runner may have claimed this ID during the report grace period. */
export function removeOwnedSession(file: string, token: string): void {
  let current;
  try {
    current = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    // A missing file or a replacement in the middle of writing is no longer ours.
    if ((error as NodeJS.ErrnoException).code === 'ENOENT' || error instanceof SyntaxError) return;
    throw error;
  }
  if (current?.token === token) fs.rmSync(file, { force: true });
}
