import type { ExpectedErrorRule } from './expect.ts';

/** Intentional negative cases exercised by the CE feature probe. */
export const featureProbeExpectedErrors: ExpectedErrorRule[] = [
  {
    script: 'gl_f2nullprobe',
    proc: 'null_probe_target',
    pattern: 'op_obj_pid: obj is NULL',
    reason: 'intentional negative test: script_error telemetry probe',
    matchUnattributed: true,
  },
  {
    script: 'gl_f2features',
    pattern: 'add_trait\\(\\) - invalid trait id',
    reason: 'intentional negative test: invalid trait id returns -1',
    matchUnattributed: true,
  },
];
