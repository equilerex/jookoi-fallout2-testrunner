export interface SessionDescriptorIdentity {
  pid?: number;
  status?: string;
}

/** An ended session descriptor must not claim or terminate a PID later reused by another process. */
export function isSessionProcessAlive(session: SessionDescriptorIdentity, isPidAlive: (pid: number) => boolean): boolean {
  return session.status !== 'ended' && typeof session.pid === 'number' && isPidAlive(session.pid);
}
