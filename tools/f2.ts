#!/usr/bin/env node
// Start the game, put the player somewhere, and drive it one command at a time.
// `start` leaves a session process running, the other commands talk to it.
// Usage: node tools/f2.ts help

import { bundledEngine, runRoot } from './runtime-paths.ts';
import './profile.ts';
import { startVideo } from './session-video.ts';
import { resolveSessionGameDir } from './instance.ts';
import { isSessionProcessAlive, removeOwnedSession } from './session-liveness.ts';
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { render, writeDigest } from './digest.ts';
import { addFinding, describeSource } from './findings.ts';
import { Player, type Answer, type Ask } from './play.ts';
import { jumpsWithoutSayingSo, runSpec, type Spec } from './spec.ts';
import { crawl, defaultVerbs, verbs } from './crawl.ts';
import { sweep } from './sweep.ts';
import { GameDriver } from './driver.ts';
import { DurableRecordPolicy, isMeaningfulMessage } from './telemetry-policy.ts';
import { createAgentFeedPage, defaultAgentFeedFields, defaultAgentFeedTypes, parseAgentFeedList } from './agent-feed.ts';
import { settleCombatBeforeStop } from './combat-stop.ts';
import { matchExpectedError, type ExpectedErrorRule } from './expect.ts';

const help = `node tools/f2.ts <command>
  start [--map NAME.map] [--tile N] [--elevation E] [--character N]
                       new game, then jump there. Without --tile: the map's entry point
  goto --map NAME.map [--tile N] [--elevation E]
  observe [--radius N] player and nearby objects. "at" is the point to click
  click X Y [--right]  left click, or right click to switch the cursor
  drag X1 Y1 X2 Y2     hold the left button from one point to another (inventory, loot, steal)
  key K                one character, or space, enter, esc, up, down, left, right
  center TILE          scroll the view
  screenshot FILE.png  path relative to the session folder
  wait SECONDS         collect what the game says
  point TILE [--beside yes]  screen point of a hex
  setup FILE.json      items, variables, experience for the character (see USAGE.md)
  run SPEC.json              run a test spec, starting the game if needed; leaves the session open
  fight [--sturdy yes]       settle the current combat on the named live session
  sweep [--minutes N] [--targets N] [--fight no]  try everything on this map
  crawl [--allow VERBS] [--deny VERBS] [--config FILE.json] [--minutes N] [--maps N] [--seed N]
                       [--stay yes] keep exploring this map until the time limit, without repeating interactions
  status              current CE heartbeat, screen, action and latest telemetry
  listen              filtered live agent feed; defaults to meaningful events and 30 seconds
  sessions [--prune yes] list all active/stale CE sessions (with sessionId, profile, pid, port, gameDir)
  monitor [--seconds N] poll status during a run; print only progress changes and heartbeat checks
                       chaos monkey over several maps. Verbs: talk use items heal walk maps fight, skills sneak lockpick
                       steal traps firstaid doctor science repair. Default talk use items walk maps. Report: crawl.report.json
  hold on|off          manual control: no timeout kill and no automatic stop. The viewer turns it on
  interrupt            tell the running run, crawl or probe on this session to quit
  manual on|off        a person plays: real mouse and keyboard work, speed 100, commands from tests are refused
                       (that interrupts any running run, crawl or probe). "stop --force yes" ends it anyway
  stop

start also takes --label TEXT (what this run is, shown in the viewer; default F2_RUN_LABEL or the session id),
--setup FILE.json and --speed PERCENT (100 to 1000, default
1000 or "speed" in f2.local.json; 100 for watching), and --verbose yes to persist all telemetry.
Only one live session may use a game folder. To explicitly approve a parallel copy, pass --session <id> --instance yes.
By default session.jsonl keeps meaningful events and action evidence; the live viewer still receives the full feed.
listen [--types LIST] [--fields LIST] [--from now|start] [--seconds N] [--poll-ms N]
  types include dialog,event:meaningful,issue,action-done,heartbeat,intent,observe; event selects all events
  fields are message keys or dotted paths (e.g. map,player.tile,objects[].name); time and type are always included
The game always runs windowed in the background (windowed=1, --test-window=shown, never hidden or fullscreen).
The desktop telemetry viewer opens after every session start. There is no per-run opt-out.
  video on|off         record the game window to MP4 (on --speed 100 to 1000, default 100)
  speed PERCENT        change it while running
  trace on|off         toggle live opIf bytecode branch edge tracing (recorded in session.jsonl & digest.json)
  save NAME            checkpoint. Only while walking around: not in combat or dialog
  load NAME            back to a checkpoint. "start --checkpoint NAME" starts from one.
                       Warns if the mod or engine changed since it was saved
  (digest of a session: node tools/digest.ts [latest|FOLDER]. Written by run and at session end)
  saves [--all yes]    milestones (saves made by a spec "save" step) and whether they are stale

Game folder: --game-dir, F2_GAME_DIR, a profile (--profile NAME, F2_PROFILE, "profiles" in f2.local.json, see tools/profile.ts), or "gameDir" in f2.local.json.
Parallel sessions: pass --session <id> (or set F2_SESSION=<id>) on start and every follow-up command.
A session uses the configured game folder directly and launches the configured engine executable from its own build folder with the game folder as its working directory. The engine is never copied over the game's executable.
Only one session may use a game folder at a time. If it is busy, stop it or explicitly request a second copy with --session <id> --instance yes; copies live under _runs/f2-instances/<game>/<id>.
f2.local.json may also set "engineExe" (launched with the game folder as working directory)
and "compiler" (compile.exe, needed for setup).`;

const root = path.resolve(import.meta.dirname, '..');
function resolveSessionId(args: string[]): string | undefined {
  const idx = args.indexOf('--session');
  const raw = (idx >= 0 && args[idx + 1] ? args[idx + 1] : process.env.F2_SESSION)?.trim();
  if (!raw) return undefined;
  const clean = raw.replace(/[^a-zA-Z0-9_-]/g, '-');
  return clean || undefined;
}
// Isolated session file per --session / F2_SESSION (or per game folder when omitted) so parallel agents never hijack each other.
const activeSessionId = resolveSessionId(process.argv.slice(2));
const sessionSuffix = activeSessionId
  ? `-id-${activeSessionId}`
  : process.env.F2_GAME_DIR
    ? `-${path.basename(process.env.F2_GAME_DIR)}`
    : '';
const sessionFile = path.join(root, `.f2-session${sessionSuffix}.json`);
// What the test tools themselves do, across all sessions. The viewer shows it next to the game's telemetry.
const runnerLogFile = path.join(root, '.f2-runner.jsonl');
function runnerLog(event: string, detail = '') {
  try {
    if (fs.existsSync(runnerLogFile) && fs.statSync(runnerLogFile).size > 1_000_000) fs.renameSync(runnerLogFile, `${runnerLogFile}.old`);
    fs.appendFileSync(runnerLogFile, JSON.stringify({ time: new Date().toISOString(), runner: { event, session: activeSessionId ?? 'default', detail } }) + '\n');
  } catch {
    // Logging never stops a test.
  }
}
const keyCodes: Record<string, number> = { f6: 320, f7: 321, space: 32, enter: 13, esc: 27, up: 328, down: 336, left: 331, right: 333 };
const feedTypes = new Set(['monitor', 'float', 'popup', 'dialog', 'event', 'error', 'crash']);
// Engine debug lines worth showing. The rest only goes to the session record.
const issuePattern = /error|fatal|exception|can't find|cannot|could not|unable|invalid/i;
const takeoverText = 'interrupted: manual takeover';
const takeoverExit = 75;
const sleep = (milliseconds: number) => new Promise((resolve) => setTimeout(resolve, milliseconds));

type Message = { type: string; [field: string]: any };
type Request = { command: string; arguments: string[]; options: Record<string, string> };

// What a save depends on: the mod's scripts, maps and protos, and the engine. Content, not times.
function modFingerprint(gameDir: string) {
  const hash = createHash('sha1');
  const visit = (folder: string) => {
    if (!fs.existsSync(folder)) return;
    for (const entry of fs.readdirSync(folder, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const full = path.join(folder, entry.name);
      if (entry.isDirectory()) visit(full);
      else hash.update(path.relative(gameDir, full)).update(fs.readFileSync(full));
    }
  };
  const mods = path.join(gameDir, 'mods');
  if (fs.existsSync(mods)) {
    for (const folder of fs.readdirSync(mods, { withFileTypes: true })) {
      if (folder.isDirectory()) for (const part of ['scripts', 'MAPS', 'maps', 'proto']) visit(path.join(mods, folder.name, part));
    }
  }
  return hash.digest('hex').slice(0, 12);
}

function engineFingerprint(gameDir: string, engineExe?: string) {
  const file = engineExe ?? bundledEngine;
  if (!fs.existsSync(file)) return 'unknown';
  return `${fs.statSync(file).size}:${createHash('sha256').update(fs.readFileSync(file)).digest('hex')}`;
}

function readManifest(file: string) {
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : undefined;
}

// Reasons a milestone may no longer match the game it is loaded into. Empty means fine.
function staleness(gameDir: string, manifestPath: string, engineExe?: string) {
  const manifest = readManifest(manifestPath);
  if (!manifest) return ['no manifest, cannot tell if the mod or engine changed since this save'];
  const reasons: string[] = [];
  if (typeof manifest.patched !== 'boolean') reasons.push('checkpoint patch history is unknown');
  if (manifest.mod !== modFingerprint(gameDir)) {
    reasons.push(`mod scripts or maps changed since it was saved, the save still holds the old maps. Refresh: ${manifest.spec ? `node tools/f2.ts run ${manifest.spec}` : 'run the route that made it again'}`);
  }
  if (manifest.engine !== engineFingerprint(gameDir, engineExe)) reasons.push('the engine build changed since it was saved');
  return reasons;
}

function parse(argv: string[]): Request {
  const [command = 'help', ...rest] = argv;
  const request: Request = { command, arguments: [], options: {} };
  for (let index = 0; index < rest.length; index++) {
    if (!rest[index].startsWith('--')) request.arguments.push(rest[index]);
    else if (rest[index] === '--right') request.options.right = 'yes';
    else request.options[rest[index].slice(2)] = rest[++index] ?? '';
  }
  return request;
}

function folderBusy(gameDir: string) {
  const key = path.resolve(gameDir).toLowerCase();
  if (!fs.existsSync(root)) return false;
  for (const name of fs.readdirSync(root)) {
    if (!name.startsWith('.f2-session') || !name.endsWith('.json')) continue;
    try {
      const data = JSON.parse(fs.readFileSync(path.join(root, name), 'utf8'));
      if (!isSessionProcessAlive(data, isRunning)) continue;
      if (path.resolve(data.gameDir ?? '').toLowerCase() === key) return true;
    } catch {
      // A half-written session file is not a live game.
    }
  }
  return false;
}

// The configured source folder is the default. Copies are opt-in for parallel runs.
function resolveGameDir(sourceDir: string, options: Record<string, string>) {
  const instance = options.instance === 'yes' || process.env.F2_INSTANCE === 'yes';
  const shared = options.shared === 'yes' || process.env.F2_SHARED === 'yes';
  if (instance && shared) throw new Error('--instance yes and --shared yes cannot be used together');
  const busy = folderBusy(sourceDir);
  const gameDir = resolveSessionGameDir(sourceDir, activeSessionId, busy, instance);
  if (instance && folderBusy(gameDir)) {
    throw new Error(`instance folder is already in use (${gameDir}); choose a different --session <id>`);
  }
  return gameDir;
}

function profileDir(name: string) {
  const local = JSON.parse(fs.readFileSync(path.join(root, 'f2.local.json'), 'utf8'));
  const gameDir = local.profiles?.[name]?.gameDir;
  if (!gameDir) throw new Error(`this spec is for "${name}", which has no "profiles" entry with a gameDir in f2.local.json`);
  return path.resolve(root, gameDir);
}

// The profile folder itself or a private instance of it.
function isGameOf(gameDir: string, sourceDir: string) {
  const at = path.resolve(gameDir).toLowerCase();
  const source = path.resolve(sourceDir).toLowerCase();
  return at === source || path.dirname(at).endsWith(path.join('f2-instances', path.basename(source)));
}

function gameSettings(options: Record<string, string>) {
  const localFile = path.join(root, 'f2.local.json');
  const local = fs.existsSync(localFile) ? JSON.parse(fs.readFileSync(localFile, 'utf8')) : {};
  const requested = options['game-dir'] ?? process.env.F2_GAME_DIR ?? local.gameDir;
  if (!requested) throw new Error('no game folder: run npm start to set up folders, or use --game-dir or F2_GAME_DIR');
  const sourceDir = path.resolve(root, requested);
  const gameDir = resolveGameDir(sourceDir, options);
  // What one game folder needs, such as a slower speed for a mod that stalls when sped up.
  // Read the pin from the source folder. An instance does not carry its own engine path.
  const folderFile = path.join(sourceDir, 'f2-defaults.json');
  const folder = fs.existsSync(folderFile) ? JSON.parse(fs.readFileSync(folderFile, 'utf8')) : {};
  return {
    gameDir,
    // A run folder can pin its engine ("engineExe" in f2-defaults.json, relative to the folder), so a build someone else makes in the fork does not change its results.
    // --engine or F2_ENGINE_EXE picks one build for this start, then the folder pin, then f2.local.json.
    engineExe: options.engine ?? process.env.F2_ENGINE_EXE ? path.resolve(root, options.engine ?? process.env.F2_ENGINE_EXE!) : folder.engineExe ? path.resolve(sourceDir, folder.engineExe) : local.engineExe ? path.resolve(root, local.engineExe) : bundledEngine,
    compiler: local.compiler ? path.resolve(root, local.compiler) : undefined,
    speed: Number(options.speed ?? folder.speed ?? local.speed ?? 1000),
    // Probes cause errors on purpose and set F2_FINDINGS so the lasting list stays clean.
    findingsFile: process.env.F2_FINDINGS ?? (folder.findings ? path.resolve(sourceDir, folder.findings) : undefined),
    // Always run background windowed (never fullscreen, never hidden).
    windowMode: 'shown' as const,
  };
}

// ---- session process ----

async function serve(request: Request) {
  const { gameDir, engineExe, compiler, speed, windowMode } = gameSettings(request.options);
  let currentSpeed = speed;
  let speedModified = false;
  const gameExe = engineExe ? path.resolve(engineExe) : bundledEngine;
  if (!fs.existsSync(gameExe)) {
    throw new Error(engineExe ? `configured engine executable not found: ${gameExe}` : `bundled engine not found: ${gameExe}`);
  }

  // Records stay with the game copy, never in the repository.
  const runDir = path.join(runRoot(gameDir), 'f2-sessions', new Date().toISOString().replace(/[:.]/g, '-'));
  fs.mkdirSync(runDir, { recursive: true });
  const recordFile = path.join(runDir, 'session.jsonl');
  const verbose = ['yes', 'true', '1'].includes(request.options.verbose ?? '') || process.env.F2_VERBOSE === '1';
  const liveEntries: string[] = [];
  const recordPolicy = new DurableRecordPolicy(verbose);
  const record = (entry: object) => {
    const line = JSON.stringify({ time: new Date().toISOString(), ...entry });
    liveEntries.push(line);
    if (recordPolicy.shouldPersist(entry)) fs.appendFileSync(recordFile, line + '\n');
  };

  // What this run is, so records can be told apart later.
  const label = request.options.label ?? process.env.F2_RUN_LABEL ?? activeSessionId ?? 'unlabelled';
  record({ run: { label, session: activeSessionId ?? 'default', profile: process.env.F2_PROFILE, gameDir, engineExe: gameExe } });

  let agent: net.Socket | undefined;
  let game: ChildProcess | undefined;
  let screen = 'starting';
  let lastHeard = Date.now();
  let timeoutFailure = false;
  // Manual control: a person is using this session, so the runner must not end it.
  let held = false;
  let hangReported = false;
  let manual = false;
  // Counts takeovers, so a command that was waiting on the game can tell it was interrupted.
  let takeovers = 0;
  // Processes that have driven this session, and those told to stop doing so ("interrupt").
  const drivers = new Set<string>();
  const refused = new Set<string>();
  const hold = (on: boolean) => {
    if (held === on) return;
    held = on;
    record({ warning: on ? 'manual control: timeout kill and automatic stop are off' : 'manual control released: timeout kill and automatic stop are on' });
  };
  let lastHeartbeatAt = Date.now();
  let lastProgressAt = Date.now();
  let lastHeartbeatRecordAt = 0;
  let heartbeatCount = 0;
  let lastScreenChangeAt = Date.now();
  let lastIntent = '';
  let lastIntentAt = '';
  let lastTelemetry: { at: string; type: string; name?: string; detail?: string } | undefined;
  let lastActionDone: { at: string; reason?: string; from?: number; tile?: number } | undefined;
  let ended = '';
  const inbox: Message[] = [];
  let feed: Message[] = [];
  // What was about to be done, written down first. The last few make the steps of a finding.
  const trail: string[] = [];
  const scriptErrorFindings = new Set<string>();
  const expectedErrors: ExpectedErrorRule[] = [];
  let view: Message | undefined;
  let dialog: Message | undefined;
  const intend = (text: string) => {
    lastIntent = text;
    lastIntentAt = new Date().toISOString();
    record({ intent: text });
    trail.push(text);
    if (trail.length > 8) trail.shift();
  };
  const finding = (message: string) => {
    try {
      const settings = gameSettings(request.options);
      const source = describeSource(settings.gameDir, process.env.F2_PROFILE ? `profile:${process.env.F2_PROFILE}` : undefined);
      return addFinding({ message, map: view?.map ?? 'start', steps: trail, session: path.basename(runDir), source }, settings.findingsFile);
    } catch (error) {
      record({ warning: `could not update FINDINGS.md: ${(error as Error).message}` });
      return undefined;
    }
  };

  // An execution error names its script on the following line.
  let unnamedError = '';
  const onMessage = (message: Message) => {
    lastHeard = Date.now();
    hangReported = false;
    if (message.type === 'heartbeat') {
      const now = Date.now();
      const changed = screen !== message.screen;
      lastHeartbeatAt = now;
      heartbeatCount++;
      screen = message.screen;
      if (changed) lastScreenChangeAt = now;
      if (changed) lastProgressAt = now;
      if (changed || now - lastHeartbeatRecordAt >= 5000) {
        record({ heartbeat: { screen, ms: message.ms, count: heartbeatCount } });
        lastHeartbeatRecordAt = now;
      }
      return;
    }
    const nowIso = new Date().toISOString();
    const meaningfulEvent = message.type === 'event' && isMeaningfulMessage(message);
    if (message.type === 'dialog' || meaningfulEvent) lastProgressAt = Date.now();
    if (message.type === 'action-done') {
      lastActionDone = { at: nowIso, reason: message.reason, from: message.from, tile: message.tile };
      if (message.from !== undefined && message.tile !== undefined && message.from !== message.tile) lastProgressAt = Date.now();
    }
    if (['dialog', 'issue', 'error', 'crash', 'popup'].includes(message.type) || meaningfulEvent) {
      lastTelemetry = {
        at: nowIso,
        type: message.type,
        name: message.name,
        detail: message.type === 'event'
          ? [message.script, message.proc, message.id !== undefined ? `${message.id}=${message.to}` : undefined, message.tile !== undefined ? `tile ${message.tile}` : undefined].filter(Boolean).join(' ')
          : String(message.text ?? message.reply ?? '').slice(0, 100),
      };
    }
    const expectedError = matchExpectedError({ received: message }, expectedErrors);
    if (expectedError) {
      message.expected = true;
      if (expectedError.reason) message.expectedReason = expectedError.reason;
    }
    if (message.type === 'event' && (message.name === 'script_error' || message.name === 'script_error_summary')) {
      const signature = `${message.script}|${message.offset}|${message.message}`;
      if (!expectedError && message.name === 'script_error' && !scriptErrorFindings.has(signature)) {
        scriptErrorFindings.add(signature);
        const location = `${message.script}.${message.proc}+0x${Number(message.procOffset ?? 0).toString(16)} (bytecode 0x${Number(message.offset ?? 0).toString(16)}, opcode ${message.opcode})`;
        message.findingId = finding(`${message.message} [${location}]`);
      }
    }
    record({ received: message });
    if (message.type === 'observe') view = message;
    if (message.type === 'dialog') dialog = message;
    if (feedTypes.has(message.type)) feed.push(message);
    else if (message.type === 'log') {
      if (unnamedError) {
        finding(`${unnamedError} ${message.text.startsWith('Current script:') ? message.text.trim() : ''}`);
        unnamedError = '';
      }
      if (issuePattern.test(message.text) && !expectedError) {
        feed.push({ type: 'issue', text: message.text });
        if (message.text.includes('Error during execution')) unnamedError = message.text.trim();
        else finding(message.text);
      }
    } else inbox.push(message);
    if (message.type === 'crash') finding(`crash: exception ${message.code}`);
  };

  const send = (command: object) => {
    if (ended || !agent) throw new Error(ended || 'game not connected');
    record({ sent: command });
    agent.write(JSON.stringify(command) + '\n');
  };
  const captureTimeout = async (reason: string) => {
    if (timeoutFailure) return undefined;
    timeoutFailure = true;
    const file = path.join(runDir, `timeout-${Date.now()}.png`).replaceAll('\\', '/');
    let captured = false;
    try {
      send({ cmd: 'screenshot', file });
      const deadline = Date.now() + 2000;
      while (Date.now() < deadline) {
        const index = inbox.findIndex((message) => message.type === 'screenshot-done');
        if (index >= 0) {
          inbox.splice(index, 1);
          captured = fs.existsSync(file);
          break;
        }
        await sleep(50);
      }
    } catch {}
    record({ timeout: { reason, screenshot: captured ? file : undefined } });
    finding(`runner timeout: ${reason}${captured ? ` (screenshot ${file})` : ' (screenshot unavailable)'}`);
    return captured ? file : undefined;
  };
  const failTimeout = async (reason: string) => {
    if (held) {
      record({ warning: `session kept for manual control after timeout: ${reason}` });
      return `runner timeout: ${reason} (session kept, manual control)`;
    }
    const screenshot = await captureTimeout(reason);
    ended = `runner timeout: ${reason}${screenshot ? `; screenshot ${screenshot}` : ''}`;
    game?.kill();
    return ended;
  };
  const reply = async (type: string, seconds = type === 'action-done' ? 32 : 3): Promise<Message> => {
    const startedAt = takeovers;
    for (let attempt = 0; attempt < seconds * 20; attempt++) {
      if (takeovers !== startedAt) throw new Error(takeoverText);
      const index = inbox.findIndex((message) => message.type === type);
      if (index >= 0) return inbox.splice(index, 1)[0];
      const errorIndex = feed.findIndex((message) => message.type === 'error');
      if (errorIndex >= 0) throw new Error(String(feed.splice(errorIndex, 1)[0].message ?? 'engine rejected command'));
      if (ended) throw new Error(ended);
      if (type === 'action-done' && Date.now() - lastHeartbeatAt > 3000) throw new Error(await failTimeout(`heartbeat stalled for ${Date.now() - lastHeartbeatAt} ms while waiting for click completion`));
      await sleep(50);
    }
    throw new Error(await failTimeout(`no "${type}" from the game in ${seconds} s (screen ${screen})`));
  };
  const reach = async (wanted: string, seconds = 8) => {
    const startedAt = takeovers;
    for (let attempt = 0; attempt < seconds * 10 && screen !== wanted; attempt++) {
      if (takeovers !== startedAt) throw new Error(takeoverText);
      if (ended) throw new Error(ended);
      await sleep(100);
    }
    if (screen !== wanted) throw new Error(await failTimeout(`never reached ${wanted}, screen is ${screen}`));
  };
  const press = async (code: number, wait: number) => {
    send({ cmd: 'key', code });
    await sleep(wait);
  };

  const observe = async (radius?: string) => {
    send(radius ? { cmd: 'observe', radius: Number(radius) } : { cmd: 'observe' });
    return reply('observe');
  };

  const teleport = async (options: Record<string, string>) => {
    if (!options.map) throw new Error('--map is required');
    send({ cmd: 'teleport', map: options.map, tile: Number(options.tile ?? -1), elevation: Number(options.elevation ?? 0) });
    if (!(await reply('teleport')).ok) throw new Error(`cannot go to ${options.map}: unknown map, or not walking around (screen ${screen})`);
    // Reached by a jump, not by playing: results from here are "patched".
    patchedState = true;
    record({ patched: { map: options.map, tile: options.tile, elevation: options.elevation } });
    trail.length = 0;
    intend(`jump to ${options.map}${options.tile ? ` tile ${options.tile}` : ''}`);
    await sleep(2000);
    await ensureVaultSuit();
    return observe();
  };

  // Changes the character or the world by script. Test setup, marked in the record.
  let setups = 0;
  let vaultSuitGiven = false;
  const applySetup = async (setup: any, options: Record<string, string> = {}) => {
    if (!compiler) throw new Error('setup needs "compiler" in f2.local.json');
    if (!options.readonly && !options.skipVaultSuit) await ensureVaultSuit();
    const lines: string[] = [];
    for (const [pid, count = 1] of setup.items ?? []) {
      lines.push(`item := create_object_sid(${Number(pid)}, 0, 0, -1);`, `add_mult_objs_to_inven(dude_obj, item, ${Number(count)});`);
    }
    for (const [variable, value] of Object.entries(setup.globals ?? {})) lines.push(`set_global_var(${Number(variable)}, ${Number(value)});`);
    if (setup.experience) lines.push(`give_exp_points(${Number(setup.experience)});`);
    if (setup.heal) lines.push('critter_heal(dude_obj, 9999);');
    lines.push(...(setup.script ?? []), 'debug_msg("@eval 1 done");');

    const name = `setup-${++setups}`;
    // "declarations" go above the procedure: imports, exports, defines.
    const declarations = (setup.declarations ?? []).map((line: string) => `${line}\n`).join('');
    const source = `${declarations}procedure start;\nprocedure start begin\n   variable item;\n   ${lines.join('\n   ')}\nend\n`;
    fs.writeFileSync(path.join(runDir, `${name}.ssl`), source);
    try {
      execFileSync(compiler, [`${name}.ssl`, '-o', `${name}.int`], { cwd: runDir, stdio: 'pipe', windowsHide: true });
    } catch (error: any) {
      throw new Error(`setup script does not compile: ${error.stdout}`);
    }
    send({ cmd: 'eval', file: path.relative(gameDir, path.join(runDir, `${name}.int`)).replaceAll('\\', '/') });
    if (!(await reply('eval-done')).ran) throw new Error('setup did not run');
    // A read-only script (looking things up) does not change the game, so it is not a patch.
    if (!options.readonly) {
      patchedState = true;
      record({ patched: { setup } });
    }
    return { setup: 'done' };
  };

  // Unlock the Vault Suit + Pip-Boy once for manual play and patched tests so a fresh Tribal sprite
  // can equip and fire guns without missing-FRM errors. Equipped armor is preserved.
  const ensureVaultSuit = async () => {
    if (vaultSuitGiven || !compiler) return;
    if (screen !== 'field' && screen !== 'combat-player-turn') return;
    try {
      await applySetup({ script: ['set_pipboy_available(1);', 'refresh_pc_art;'] }, { skipVaultSuit: 'yes' });
      vaultSuitGiven = true;
    } catch {
      // Best effort: never block manual mode or jumps if eval cannot run right now.
    }
  };

  // Checkpoints are copies of one save slot, so they can be named and kept.
  const slotNumber = 9;
  const slotDir = path.join(gameDir, 'data', 'SAVEGAME', 'SLOT10');
  const checkpointDir = (name: string) => {
    if (!/^[\w.-]+$/.test(name ?? '') || /^\.+$/.test(name)) throw new Error('a checkpoint name is letters, digits, dot, dash');
    return path.join(runRoot(gameDir), 'f2-checkpoints', name);
  };
  // The game refuses to save in combat and cannot be asked during dialog.
  const needField = (what: string) => {
    if (screen !== 'field') throw new Error(`cannot ${what} now: only while walking around, screen is ${screen}`);
  };
  const useSlot = async () => {
    send({ cmd: 'slot', slot: slotNumber });
    await reply('slot');
  };
  // A milestone is a checkpoint with a manifest next to it (f2-checkpoints/NAME.json). The game has
  // ten save slots, a folder holds as many as wanted. A save keeps its own copy of every map it
  // touched, so one made before a mod change still has the old map: the manifest tells.
  let patchedState: boolean | null = false;
  const manifestFile = (name: string) => `${checkpointDir(name)}.json`;
  const save = async (name: string, options: Record<string, string> = {}) => {
    const target = checkpointDir(name);
    needField('save');
    await useSlot();
    fs.rmSync(slotDir, { recursive: true, force: true });
    await press(keyCodes.f6, 1000);
    for (let attempt = 0; attempt < 100 && !(screen === 'field' && fs.existsSync(path.join(slotDir, 'SAVE.DAT'))); attempt++) await sleep(100);
    if (!fs.existsSync(path.join(slotDir, 'SAVE.DAT'))) throw new Error('the game did not write a save');
    fs.rmSync(target, { recursive: true, force: true });
    fs.cpSync(slotDir, target, { recursive: true });
    const manifest = {
      name,
      milestone: options.milestone === 'yes',
      saved: new Date().toISOString(),
      spec: options.spec,
      step: options.step ? Number(options.step) : undefined,
      patched: patchedState,
      map: view?.map,
      mod: modFingerprint(gameDir),
      engine: engineFingerprint(gameDir, engineExe),
    };
    fs.writeFileSync(manifestFile(name), `${JSON.stringify(manifest, null, 1)}\n`);
    record({ checkpoint: name, milestone: manifest.milestone });
    return { saved: name };
  };
  const load = async (name: string) => {
    const source = checkpointDir(name);
    if (!fs.existsSync(source)) throw new Error(`no checkpoint "${name}"`);
    const warnings = staleness(gameDir, manifestFile(name), engineExe);
    for (const warning of warnings) {
      console.log(`WARNING ${name}: ${warning}`);
      record({ warning: `${name}: ${warning}` });
    }
    fs.rmSync(slotDir, { recursive: true, force: true });
    fs.cpSync(source, slotDir, { recursive: true });
    await useSlot();
    await press(keyCodes.f7, 1000);
    await reach('field', 12);
    trail.length = 0;
    intend(`load checkpoint ${name}`);
    const inherited = readManifest(manifestFile(name))?.patched;
    patchedState = typeof inherited === 'boolean' ? inherited : null;
    record({ loadedCheckpoint: name, patched: patchedState });
    const loaded = await observe();
    return warnings.length ? { ...loaded, warnings } : loaded;
  };

  let video: Awaited<ReturnType<typeof startVideo>> | undefined;
  let videoSpeed: number | undefined;
  const normalSpeed = () => manual && !speedModified ? Math.min(currentSpeed, 400) : currentSpeed;
  const applySpeed = () => send({ cmd: 'speed', percent: videoSpeed ?? normalSpeed() });

  const recording = async (action: string, percent: number) => {
    if (action === 'off') {
      if (!video) throw new Error('No recording in progress');
      const file = video.file;
      const error = await video.stop();
      if (error) throw new Error(error);
      return { saved: file, speed: normalSpeed() };
    }
    if (action !== 'on') throw new Error('Use video on or video off');
    if (!Number.isInteger(percent) || percent < 100 || percent > 1000) throw new Error('Video speed must be 100 to 1000');
    if (video) throw new Error('Already recording');
    if (!game?.pid || ended) throw new Error('No running game');
    const capture = await startVideo(game.pid, runDir);
    video = capture;
    void capture.done.then(error => {
      video = undefined;
      videoSpeed = undefined;
      if (!ended) {
        applySpeed();
        writeSession('ready', { manual });
      }
      record({ video: capture.file, error, recording: false });
      if (error) runnerLog('Video capture failed', error);
    });
    if (ended) void capture.stop();
    else {
      videoSpeed = percent;
      applySpeed();
    }
    await capture.ready;
    if (ended || !video) throw new Error('Game or recording ended');
    writeSession('ready', { manual });
    record({ video: capture.file, recording: true, percent });
    return { recording: capture.file, speed: percent };
  };

  const setManual = async (on: boolean) => {
    if (on === manual) return { manual };
    if (on) {
      hold(true);
      takeovers++;
    }
    manual = on;
    record({ warning: on ? 'manual mode: a person is playing' : 'observation mode: tests may drive the game again' });
    runnerLog(on ? 'manual mode on' : 'manual mode off');
    for (let i = inbox.length - 1; i >= 0; i--) if (inbox[i].type === 'action-done' || inbox[i].type === 'control') inbox.splice(i, 1);
    send({ cmd: 'control', manual: on ? 1 : 0 });
    applySpeed();
    writeSession('ready', { manual });
    const startedAt = Date.now();
    while (!inbox.some((message) => message.type === 'control')) {
      if (Date.now() - startedAt > 3000) throw new Error('the engine did not answer: it is older than manual mode, restart the game');
      await sleep(50);
    }
    if (on) await ensureVaultSuit();
    return { manual };
  };

  const run = async ({ command, arguments: values, options }: Request) => {
    switch (command) {
      case 'observe':
        return observe(options.radius);
      case 'goto':
        return teleport(options);
      case 'click': {
        const target = view?.objects.find((object: any) => object.at?.[0] === Number(values[0]) && object.at?.[1] === Number(values[1]));
        const cursor = view?.player.cursor === 1 ? 'pointer' : view?.player.cursor === 2 ? 'attack' : 'walk';
        intend(`${options.right ? 'right click' : `click (${cursor})`} ${target ? `${target.kind} ${target.name} at tile ${target.tile}` : `screen ${values[0]},${values[1]}`}`);
        send({ cmd: 'click', x: Number(values[0]), y: Number(values[1]), button: options.right ? 'right' : 'left' });
        return reply('action-done');
      }
      case 'drag': {
        const [fromX, fromY, toX, toY] = values.map(Number);
        intend(`drag ${fromX},${fromY} to ${toX},${toY}`);
        for (const [x, y, left] of [[fromX, fromY, 0], [fromX, fromY, 1], [toX, toY, 1], [toX, toY, 0]]) {
          send({ cmd: 'mouse', x, y, left, right: 0 });
          await sleep(60);
        }
        return { screen };
      }
      case 'key': {
        const code = keyCodes[values[0]] ?? (values[0]?.length === 1 ? values[0].charCodeAt(0) : Number(values[0]));
        const chosen = screen === 'dialog' ? dialog?.options[code - 49] : undefined;
        if (chosen !== undefined) intend(`say "${chosen.trim()}"`);
        else if (code !== keyCodes.esc) record({ intent: `press ${values[0]}` });
        await press(code, 150);
        return { screen };
      }
      case 'center':
        send({ cmd: 'center', tile: Number(values[0]) });
        return reply('center');
      case 'screenshot': {
        const file = path.resolve(runDir, values[0] ?? 'f2-now.png').replaceAll('\\', '/');
        send({ cmd: 'screenshot', file });
        await reply('screenshot-done');
        return { file };
      }
      case 'wait':
        await sleep(Number(values[0] ?? 2) * 1000);
        return { screen };
      case 'toward':
        send({ cmd: 'toward', tile: Number(values[0]) });
        return reply('point');
      case 'point':
        send({ cmd: 'point', tile: Number(values[0]), beside: options.beside ? 1 : 0 });
        return reply('point');
      case 'setup':
        return applySetup(options.json ? JSON.parse(options.json) : JSON.parse(fs.readFileSync(values[0], 'utf8')), options);
      case 'evidence': {
        const file = path.relative(gameDir, path.join(runDir, values[0])).replaceAll('\\', '/');
        send({ cmd: 'screenshot', file });
        await reply('screenshot-done');
        return { file: path.join(runDir, values[0]) };
      }
      case 'report':
        fs.writeFileSync(path.join(runDir, values[0]), options.json);
        return { file: path.join(runDir, values[0]) };
      case 'save':
        return save(values[0], options);
      case 'load':
        return load(values[0]);
      case 'saves': {
        const folder = path.join(runRoot(gameDir), 'f2-checkpoints');
        const files = fs.existsSync(folder) ? fs.readdirSync(folder).filter((file) => file.endsWith('.json')) : [];
        return files
          .map((file) => ({ manifest: readManifest(path.join(folder, file)), file }))
          .filter(({ manifest }) => manifest && (manifest.milestone || options.all))
          .map(({ manifest, file }) => ({ name: manifest.name, saved: manifest.saved, map: manifest.map, patched: manifest.patched, spec: manifest.spec, stale: staleness(gameDir, path.join(folder, file), engineExe) }));
      }
      case 'video':
        return recording(values[0], Number(options.speed ?? 100));
      case 'speed':
        if (video) throw new Error('Stop video before changing game speed');
        currentSpeed = Number(values[0]);
        speedModified = true;
        send({ cmd: 'speed', percent: currentSpeed });
        return reply('speed');
      case 'trace':
        send({ cmd: 'trace_branch', enabled: values[0] !== 'off' && values[0] !== '0', reset: options.reset === 'yes' });
        return reply('trace_branch');
      case 'editor':
        send({ cmd: 'editor' });
        return reply('editor');
      case 'skill':
        send({ cmd: 'get_skill', skill: Number(values[0]) });
        return reply('skill');
      case 'perk':
        send({ cmd: 'get_perk', perk: Number(values[0]) });
        return reply('perk');
      case 'skill_add':
        send({ cmd: 'skill_add', skill: Number(values[0]) });
        return reply('skill_add');
      case 'announce':
        send({ cmd: 'announce', text: options.text ?? String(values[0] ?? '') });
        return reply('announce');
      case 'inventory_list':
        send({ cmd: 'inventory_list' });
        return reply('inventory_list');
      case 'inventory_equip':
        send({ cmd: 'inventory_equip', pid: Number(values[0]), slot: String(values[1] ?? '') });
        return reply('inventory_equip');
      case 'inventory_use':
        send({ cmd: 'inventory_use', pid: Number(values[0]), ...(values[1] === undefined ? {} : { target: Number(values[1]) }), ...(options.seconds === undefined ? {} : { seconds: Number(options.seconds) }), action: options.action ?? 'use' });
        return reply('inventory_use');
      case 'reach':
        await reach(String(values[0]), Number(values[1] ?? 8));
        return { screen };
      case 'return-to-menu':
        send({ cmd: 'return_to_menu' });
        await reply('return_to_menu');
        await reach('main-menu', 60);
        return { screen };
      case 'note':
        {
          const note = JSON.parse(options.json ?? '{}');
          if (Array.isArray(note['expected-errors'])) expectedErrors.push(...note['expected-errors']);
          if (Array.isArray(note['step-start']?.expectedErrors)) expectedErrors.push(...note['step-start'].expectedErrors);
          record(note);
        }
        return { noted: true };
      case 'raw': {
        const payload = JSON.parse(options.json ?? '{}');
        if (options.expect) {
          for (let i = inbox.length - 1; i >= 0; i--) {
            if (inbox[i].type === options.expect) inbox.splice(i, 1);
          }
        }
        send(payload);
        return options.expect ? reply(String(options.expect)) : { sent: true };
      }
      case 'hold':
        hold(values[0] !== 'off');
        return { held };
      case 'interrupt':
        for (const driver of drivers) refused.add(driver);
        takeovers++;
        record({ warning: 'the running test was told to stop' });
        runnerLog('interrupt', `${drivers.size} driver(s) told to stop`);
        return { interrupted: drivers.size };
      case 'manual':
        return setManual(values[0] !== 'off');
      case 'stop':
        // "auto" is the runner cleaning up after a run or crawl. A person's stop always works.
        return options.auto && held ? { stopped: false, kept: 'manual control, use "stop" to end it' } : { stopped: true };
      default:
        throw new Error(`unknown command "${command}"`);
    }
  };

  let shuttingDown = false;
  const shutdown = async () => {
    shuttingDown = true;
    await video?.stop();
    runnerLog('session stopped');
    game?.kill();
    removeOwnedSession(sessionFile, token);
    setTimeout(() => process.exit(0), 200);
  };

  const token = randomBytes(16).toString('hex');
  let queue: Promise<unknown> = Promise.resolve();
  const control = http.createServer((incoming, outgoing) => {
    const url = new URL(incoming.url ?? '/', 'http://127.0.0.1');
    if (incoming.method === 'GET' && url.searchParams.get('token') === token) {
      // An older session of this run folder can be opened too: ?session=NAME.
      const sessionsFolder = path.join(runRoot(gameDir), 'f2-sessions');
      const asked = url.searchParams.get('session');
      const sessionFolder = asked && /^[\w.-]+$/.test(asked) ? path.join(sessionsFolder, asked) : runDir;
      if (url.pathname === '/sessions') {
        const names = fs.existsSync(sessionsFolder) ? fs.readdirSync(sessionsFolder).filter((name) => fs.existsSync(path.join(sessionsFolder, name, 'session.jsonl'))).sort().reverse() : [];
        outgoing.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ current: path.basename(runDir), names }));
      } else if (url.pathname === '/status') {
        const old = sessionFolder !== runDir;
        outgoing.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(old ? { status: 'finished' } : {
          status: ended ? 'ended' : 'running',
          screen,
          video: video?.file, videoSpeed,
          heartbeatAgeMs: Date.now() - lastHeartbeatAt,
          heartbeatCount,
          held,
          manual,
          verbose,
          progressAgeMs: Date.now() - lastProgressAt,
          screenChangedAt: new Date(lastScreenChangeAt).toISOString(),
          lastIntent,
          lastIntentAt,
          lastActionDone,
          lastTelemetry,
        }));
      } else if (url.pathname === '/digest') {
        let text = '';
        try {
          text = render(writeDigest(sessionFolder));
        } catch (error: any) {
          text = `no digest: ${error.message}`;
        }
        outgoing.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' }).end(text);
      } else if (url.pathname === '/agent-feed') {
        if (sessionFolder !== runDir) {
          outgoing.writeHead(410, { 'content-type': 'application/json' }).end(JSON.stringify({ error: 'agent feed is live-only; select the active session' }));
          return;
        }
        const page = createAgentFeedPage(
          liveEntries,
          url.searchParams.get('cursor') ?? 'now',
          url.searchParams.get('types') ?? undefined,
          url.searchParams.get('fields') ?? undefined,
          Boolean(ended),
        );
        outgoing.writeHead(page.status, { 'content-type': 'application/json' }).end(JSON.stringify(page.body));
      } else if (url.pathname === '/record') {
        const file = path.join(sessionFolder, 'session.jsonl');
        const from = Math.max(0, Number(url.searchParams.get('from') ?? 0));
        const lines = sessionFolder === runDir
          ? liveEntries.slice(from)
          : fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split('\n').slice(from, -1) : [];
        outgoing.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(lines));
      } else {
        outgoing.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(fs.readFileSync(path.join(import.meta.dirname, 'panel.html')));
      }
      return;
    }
    let body = '';
    incoming.on('data', (chunk) => (body += chunk));
    incoming.on('end', () => {
      if (incoming.headers['x-f2-token'] !== token) {
        outgoing.writeHead(403).end();
        return;
      }
      const request: Request = JSON.parse(body);
      // Takes effect at once, also while an earlier command is still waiting on the game.
      if (request.options.manual) hold(true);
      const handle = async () => {
        let answer: { ok: boolean; result?: any; error?: string; takeover?: boolean };
        // In manual mode only the person's own tools get through. An interrupted test stays out for good.
        const { client, manual: fromPerson, force } = request.options;
        if (!fromPerson && !force && !['manual', 'hold', 'interrupt', 'video'].includes(request.command) && (manual || refused.has(client))) {
          answer = { ok: false, error: takeoverText, takeover: true };
        } else {
          try {
            answer = { ok: true, result: await run(request) };
          } catch (error) {
            const message = (error as Error).message;
            answer = { ok: false, error: message, takeover: message === takeoverText };
          }
        }
        outgoing.end(JSON.stringify({ ...answer, feed: feed.splice(0), screen }));
        // A refused stop has no result: it must not shut anything down.
        if (request.command === 'stop' && answer.ok && answer.result?.stopped !== false) shutdown();
      };
      if (request.options.client && !request.options.manual) drivers.add(request.options.client);
      // The switches must not wait behind the command it is meant to interrupt.
      // Otherwise one command at a time, the game has one cursor.
      if (request.command === 'manual' || request.command === 'interrupt') void handle();
      else queue = queue.then(handle);
    });
  });

  let port = 0;
  const writeSession = (status: string, extra: object = {}) =>
    fs.writeFileSync(
      sessionFile,
      JSON.stringify({
        sessionId: activeSessionId ?? (process.env.F2_GAME_DIR ? path.basename(process.env.F2_GAME_DIR) : 'default'),
        profile: process.env.F2_PROFILE,
        verbose,
        video: video?.file, videoSpeed,
        pid: process.pid,
        port,
        token,
        status,
        gameDir,
        engineExe: gameExe,
        record: recordFile,
        ...extra,
      }),
    );

  const agentServer = net.createServer((connection) => {
    agent = connection;
    let buffer = '';
    connection.on('error', () => {});
    connection.on('data', (chunk) => {
      buffer += chunk;
      const lines = buffer.split('\n');
      buffer = lines.pop()!;
      for (const line of lines) {
        try {
          onMessage(JSON.parse(line));
        } catch {
          record({ unreadable: line });
        }
      }
    });
  });

  await new Promise<void>((resolve) => agentServer.listen(0, '127.0.0.1', resolve));
  await new Promise<void>((resolve) => control.listen(0, '127.0.0.1', resolve));
  port = (control.address() as net.AddressInfo).port;
  writeSession('starting');

  // Always enforce windowed mode (never fullscreen, never hidden).
  const cfgPath = path.join(gameDir, 'fallout2.cfg');
  if (fs.existsSync(cfgPath)) {
    const cfg = fs.readFileSync(cfgPath, 'utf8');
    if (/^windowed\s*=\s*0\b/m.test(cfg)) {
      fs.writeFileSync(cfgPath, cfg.replace(/^windowed\s*=\s*0\b/m, 'windowed=1'));
      record({ warning: 'fallout2.cfg had windowed=0; switched to windowed=1 for background windowed mode' });
    }
  }
  const resPath = path.join(gameDir, 'f2_res.ini');
  if (fs.existsSync(resPath)) {
    const res = fs.readFileSync(resPath, 'utf8');
    if (/^WINDOWED\s*=\s*0\b/m.test(res)) {
      fs.writeFileSync(resPath, res.replace(/^WINDOWED\s*=\s*0\b/m, 'WINDOWED=1'));
      record({ warning: 'f2_res.ini had WINDOWED=0; switched to WINDOWED=1 for background windowed mode' });
    }
  }

  const premadeIndex = Number(request.options.character ?? 0);
  game = spawn(gameExe, [`--test-agent=${(agentServer.address() as net.AddressInfo).port}`, '--test-window=shown', `--dev-new-game=${premadeIndex}`], {
    cwd: gameDir,
    env: process.env,
  });
  game.on('error', (error) => (ended = `game did not start: ${error.message}`));
  game.on('exit', (code) => {
    ended = `game exited with code ${code}`;
    void video?.stop();
    record({ exit: code });
    try {
      writeDigest(runDir);
    } catch {}
    feed.push({ type: 'crash', text: ended });
    // The process stays for reports, but it no longer counts as a running session.
    if (!shuttingDown) writeSession('ended');
    runnerLog('game closed', ended);
    // Long enough to write a report, then the runner goes too, so nothing stale blocks the next start.
    setTimeout(shutdown, 30_000).unref();
  });

  // A game stuck in a script loop stops sending heartbeats.
  setInterval(() => {
    if (!ended && !hangReported && agent && Date.now() - lastHeard > 60000) {
      hangReported = true;
      record({ hang: true });
      void failTimeout('hang: no heartbeat for 60 s');
    }
  }, 5000);

  try {
    await reach('field', 15);
    send({ cmd: 'speed', percent: speed });
    await reply('speed');
    await sleep(400);
    let view = request.options.map ? await teleport(request.options) : await observe();
    if (request.options.checkpoint) view = await load(request.options.checkpoint);
    if (request.options.setup) {
      await applySetup(JSON.parse(fs.readFileSync(path.resolve(request.options.setup), 'utf8')));
      view = await observe();
    }
    send({ cmd: 'loaded' });
    await reply('loaded');
    writeSession('ready', { start: { result: view, feed: feed.splice(0), screen } });
  } catch (error) {
    writeSession('failed', { error: (error as Error).message });
    game.kill();
    process.exit(1);
  }
}

// ---- command side ----

function print(answer: { result?: any; feed?: Message[]; screen?: string; error?: string }) {
  // A broken global script can repeat the same line every frame: print it once with a count.
  const speakers = new Set<string>();
  const lines = new Map<string, number>();
  const scriptErrors = new Map<string, Message>();
  for (const message of answer.feed ?? []) {
    if (!readSession()?.verbose && !isMeaningfulMessage(message)) continue;
    if (message.type === 'float') {
      if (speakers.has(message.name)) continue;
      speakers.add(message.name);
    }
    if (message.type === 'event' && (message.name === 'script_error' || message.name === 'script_error_summary')) {
      const key = `${message.script}|${message.offset}|${message.message}`;
      const known = scriptErrors.get(key);
      if (!known || Number(message.count ?? 1) >= Number(known.count ?? 1)) {
        scriptErrors.set(key, { ...known, ...message, findingId: message.findingId ?? known?.findingId });
      }
      continue;
    }
    const line = JSON.stringify(message);
    lines.set(line, (lines.get(line) ?? 0) + 1);
  }
  for (const [line, times] of lines) console.log(times > 1 ? `${line} x${times}` : line);
  for (const message of scriptErrors.values()) {
    const location = `${message.script}.${message.proc}+0x${Number(message.procOffset ?? 0).toString(16)} (bytecode 0x${Number(message.offset ?? 0).toString(16)}, opcode ${message.opcode})`;
    console.log(`${message.expected ? 'EXPECTED ERROR' : 'SCRIPT ERROR'} x${message.count ?? 1}${message.expectedReason ? ` (${message.expectedReason})` : ''}${message.findingId ? ` [${message.findingId}]` : ''} ${location}: ${message.message}`);
  }
  if (answer.error) console.log(`error: ${answer.error}`);
  const result = answer.result;
  for (const warning of result?.warnings ?? []) console.log(`WARNING: ${warning}`);
  if (result?.type === 'observe') {
    console.log(JSON.stringify({ map: result.map, screen: result.screen, player: result.player }));
    for (const object of result.objects) console.log(JSON.stringify(object));
    if (result.areas) console.log(JSON.stringify({ party: result.party, areas: result.areas }));
  } else if (result) {
    console.log(JSON.stringify(result));
  }
}

const readSession = () => (fs.existsSync(sessionFile) ? JSON.parse(fs.readFileSync(sessionFile, 'utf8')) : undefined);

function isRunning(pid: number) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

async function start(argv: string[], quiet = false) {
  if (parse(argv).options.viewer !== undefined) {
    throw new Error('the desktop telemetry viewer always opens; --viewer is not a supported option');
  }
  const existing = readSession();
  if (existing && isSessionProcessAlive(existing, isRunning)) {
    launchViewer();
    throw new Error(
      `session "${existing.sessionId ?? 'default'}" is already running (pid ${existing.pid}); use "stop" or pass --session <new-id>`,
    );
  }
  fs.rmSync(sessionFile, { force: true });
  gameSettings(parse(argv).options); // fail here, where the message is seen

  runnerLog('starting game', argv.slice(1).join(' '));
  const child = spawn(process.execPath, [import.meta.filename, 'serve', ...argv.slice(1)], { detached: true, stdio: 'ignore', windowsHide: true });
  child.unref();
  launchViewer();
  for (let attempt = 0; attempt < 1200; attempt++) {
    await sleep(100);
    const session = readSession();
    if (session?.status === 'ready') {
      runnerLog('game ready', session.gameDir);
      if (activeSessionId) console.log(`session id: ${activeSessionId}`);
      if (session.gameDir) console.log(`game folder: ${session.gameDir}`);
      console.log(`session record: ${session.record}`);
      if (!quiet) print(session.start);
      console.log(`live panel: http://127.0.0.1:${session.port}/panel?token=${session.token}`);
      return;
    }
    if (session?.status === 'failed') throw new Error(session.error);
    if (child.exitCode !== null) break;
  }
  throw new Error('session did not start');
}

function launchViewer() {
  const viewer = path.join(root, 'tools', 'f2-viewer.py');
  const interpreters = process.env.F2_VIEWER_PYTHON
    ? [process.env.F2_VIEWER_PYTHON]
    : process.platform === 'win32'
      ? ['pythonw', 'python']
      : ['python3'];
  const launch = (index: number) => {
    const python = interpreters[index];
    const child = spawn(python, [viewer, '--workspace', root, '--session-file', sessionFile], {
      cwd: root,
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
    });
    let fallbackTried = false;
    const fallback = () => {
      if (fallbackTried) return;
      fallbackTried = true;
      if (index + 1 < interpreters.length) launch(index + 1);
      else console.warn(`could not open desktop viewer; launch it manually with python tools/f2-viewer.py`);
    };
    child.once('error', fallback);
    child.once('exit', (code) => {
      if (code && code !== 0) fallback();
    });
    child.unref();
  };
  launch(0);
}

function listSessions(prune = false) {
  const files = fs.readdirSync(root).filter((name) => name.startsWith('.f2-session') && name.endsWith('.json'));
  const results: any[] = [];
  for (const name of files) {
    const full = path.join(root, name);
    try {
      const data = JSON.parse(fs.readFileSync(full, 'utf8'));
      const alive = isSessionProcessAlive(data, isRunning);
      if (prune && !alive) {
        fs.rmSync(full, { force: true });
        continue;
      }
      results.push({
        sessionId: data.sessionId ?? (name.replace(/^\.f2-session-?|\.json$/g, '') || 'default'),
        profile: data.profile,
        verbose: Boolean(data.verbose),
        file: name,
        pid: data.pid,
        alive,
        port: data.port,
        status: data.status,
        gameDir: data.gameDir,
        record: data.record,
      });
    } catch {
      if (prune) fs.rmSync(full, { force: true });
    }
  }
  return results;
}

async function ask(request: Request): Promise<Answer> {
  const session = readSession();
  if (!session || !isSessionProcessAlive(session, isRunning)) throw new Error('no session, use "start"');
  const response = await fetch(`http://127.0.0.1:${session.port}/`, {
    method: 'POST',
    headers: { 'x-f2-token': session.token },
    // Who is driving: a long run is this process, a one-off command belongs to the script that called it.
      body: JSON.stringify({ ...request, options: { ...request.options, client: String(['run', 'crawl', 'sweep', 'auto'].includes(process.argv[2]) ? process.pid : process.ppid) } }),
  });
  const answer = (await response.json()) as Answer & { takeover?: boolean };
  // A person took over: whatever was driving the game ends here.
  if (answer.takeover) {
    process.exitCode = takeoverExit;
    throw new Error(takeoverText);
  }
  return answer;
}

const command: Ask = (name, values = [], options = {}) => ask({ command: name, arguments: values.map(String), options });

async function statusSnapshot() {
  const session = readSession();
  if (!session || !isSessionProcessAlive(session, isRunning)) throw new Error('no session, use "start"');
  const response = await fetch(`http://127.0.0.1:${session.port}/status?token=${session.token}`);
  if (!response.ok) throw new Error(`status endpoint returned ${response.status}`);
  return response.json() as Promise<any>;
}

async function listenAgentFeed(request: Request) {
  const session = readSession();
  if (!session || !isSessionProcessAlive(session, isRunning)) throw new Error('no session, use "start"');
  const seconds = Number(request.options.seconds ?? 30);
  const pollMs = Number(request.options['poll-ms'] ?? 500);
  if (!Number.isInteger(seconds) || seconds < 1 || seconds > 600) throw new Error('--seconds must be an integer from 1 to 600');
  if (!Number.isInteger(pollMs) || pollMs < 100 || pollMs > 5000) throw new Error('--poll-ms must be an integer from 100 to 5000');
  const startFrom = request.options.from ?? 'now';
  if (startFrom !== 'now' && startFrom !== 'start') throw new Error('--from must be now or start');
  const types = parseAgentFeedList(request.options.types, defaultAgentFeedTypes, 'type');
  const fields = parseAgentFeedList(request.options.fields, defaultAgentFeedFields, 'field');
  let cursor = startFrom;
  const deadline = Date.now() + seconds * 1000;
  do {
    const url = new URL(`http://127.0.0.1:${session.port}/agent-feed`);
    url.searchParams.set('token', session.token);
    url.searchParams.set('cursor', cursor);
    url.searchParams.set('types', types.join(','));
    url.searchParams.set('fields', fields.join(','));
    const response = await fetch(url, { signal: AbortSignal.timeout(3000) });
    if (!response.ok) {
      const body = await response.json().catch(() => ({}));
      throw new Error(body.error ?? `agent feed endpoint returned ${response.status}`);
    }
    const page = await response.json() as { cursor: number; more: boolean; ended: boolean; entries: unknown[] };
    for (const entry of page.entries) console.log(JSON.stringify(entry));
    cursor = String(page.cursor);
    if (page.ended) break;
    const remaining = deadline - Date.now();
    if (remaining <= 0) break;
    if (!page.more) await sleep(Math.min(pollMs, remaining));
  } while (Date.now() < deadline);
}

async function fightCurrentSession(sturdy = false) {
  const player = new Player(command);
  await player.observe(1);
  if (!player.screen.startsWith('combat')) {
    console.log(`no combat to settle (screen=${player.screen})`);
    return { turns: 0, screen: player.screen };
  }
  const turns = await player.fight(sturdy);
  const result = { turns, screen: player.screen, hp: (await player.observe(1)).player.hp };
  console.log(`combat settled in ${turns} player turn(s); screen=${result.screen}, HP=${result.hp.join('/')}`);
  return result;
}

async function settleCombatAfterCommand(answer: Answer): Promise<Answer> {
  if (!answer.ok || !String(answer.screen ?? '').startsWith('combat')) return answer;
  const status = await statusSnapshot();
  if (status.manual) return answer;
  const player = new Player(command);
  await player.observe(1);
  if (!player.screen.startsWith('combat')) return answer;
  const turns = await player.fight(false);
  const current = await statusSnapshot();
  return {
    ...answer,
    screen: String(current.screen ?? player.screen),
    feed: [...answer.feed, ...player.said],
    result: { ...(answer.result && typeof answer.result === 'object' ? answer.result : { actionResult: answer.result }), combatTurns: turns },
  };
}

async function runMonitor(seconds: number) {
  const deadline = Date.now() + seconds * 1000;
  let signature = '';
  let lastLine = 0;
  while (Date.now() < deadline) {
    const status = await statusSnapshot();
    const next = JSON.stringify([status.status, status.screen, status.lastIntentAt, status.lastActionDone?.at, status.lastTelemetry?.at]);
    if (next !== signature || Date.now() - lastLine >= 5000) {
      const age = Math.max(0, Math.round(status.heartbeatAgeMs / 100) / 10);
      const event = status.lastTelemetry ? `${status.lastTelemetry.type}${status.lastTelemetry.name ? `:${status.lastTelemetry.name}` : ''}${status.lastTelemetry.detail ? ` ${status.lastTelemetry.detail}` : ''}` : 'none';
      console.log(`${new Date().toISOString()} ${status.status} screen=${status.screen} heartbeat=${age}s progress=${Math.round(status.progressAgeMs / 1000)}s action=${status.lastIntent || 'none'} latest=${event}`);
      signature = next;
      lastLine = Date.now();
    }
    if (status.heartbeatAgeMs > 3000) console.log(`WARNING heartbeat stale ${status.heartbeatAgeMs}ms; stop sending actions and inspect the session`);
    if (status.status !== 'running') break;
    await sleep(1000);
  }
}

// A refused start step must not run the spec on the wrong state.
async function must(pending: Promise<Answer>) {
  const answer = await pending;
  if (!answer.ok) throw new Error(answer.error);
  return answer;
}

async function startNewGameInSession(specFile: string, character = 0) {
  const before = await statusSnapshot();
  if (before.screen !== 'main-menu') {
    await must(command('return-to-menu'));
  }
  await must(command('key', ['n']));
  await must(command('reach', ['charscreen', 20]));
  if (!Number.isInteger(character) || character < 0 || character > 30) throw new Error('start.character must be a premade character index from 0 to 30');
  for (let index = 0; index < character; index++) await must(command('key', ['right']));
  await must(command('key', ['t']));
  const deadline = Date.now() + 5 * 60 * 1000;
  while (Date.now() < deadline) {
    const status = await statusSnapshot();
    if (status.screen === 'field') {
      await must(command('note', [], { json: JSON.stringify({ runStart: { spec: specFile, mode: 'new-game-in-existing-process', character } }) }));
      return;
    }
    if (status.screen === 'movie') {
      await must(command('key', ['esc']));
    }
    await sleep(250);
  }
  throw new Error('new game did not reach the field within five minutes; the existing process was left open');
}

async function runSpecFile(request: Request) {
  const file = request.arguments[0];
  if (!file) throw new Error('run needs a spec file');
  const spec: Spec = JSON.parse(fs.readFileSync(file, 'utf8'));
  const refused = jumpsWithoutSayingSo(spec);
  if (refused) throw new Error(refused);
  const session = readSession();
  const sessionIsRunning = Boolean(session && isSessionProcessAlive(session, isRunning));
  const startFreshGame = sessionIsRunning && !spec.start.checkpoint;
  // "profile" names the mod a spec is written for. Another game lacks its maps and scripts and fails in odd ways.
  const modDir = spec.profile ? profileDir(spec.profile) : undefined;
  const wrongMod = () => {
    const gameDir = readSession()?.gameDir;
    if (modDir && gameDir && !isGameOf(gameDir, modDir)) throw new Error(`this spec is for "${spec.profile}" (${modDir}), the running game is ${gameDir}. Stop it or pass another --session.`);
  };
  if (sessionIsRunning) wrongMod();
  if (startFreshGame) {
    await startNewGameInSession(path.basename(file), spec.start.character ?? 0);
  }
  const startedHere = !sessionIsRunning;
  if (startedHere) {
    const mod = spec.profile && !request.options.profile && !request.options['game-dir'] ? ['--profile', spec.profile] : [];
    const options = ['map', 'tile', 'elevation', 'character', 'checkpoint'] as const;
    const passed = ['speed', 'window', 'session', 'profile', 'game-dir', 'engine', 'instance'].flatMap((name) =>
      request.options[name] ? [`--${name}`, request.options[name]] : [],
    );
    const activeGameDir = sessionIsRunning && !request.options['game-dir'] && !request.options.profile && !spec.profile && session?.gameDir
      ? ['--game-dir', session.gameDir]
      : [];
    await start(['start', '--label', `spec: ${path.basename(file, '.json')}`, ...options.flatMap((name) => (spec.start[name] === undefined ? [] : [`--${name}`, String(spec.start[name])])), ...mod, ...activeGameDir, ...passed], true);
    wrongMod();
  } else if (spec.start.checkpoint) {
    await must(command('load', [spec.start.checkpoint]));
  } else if (spec.start.map) {
    await must(command('goto', [], { map: spec.start.map, ...(spec.start.tile === undefined ? {} : { tile: String(spec.start.tile) }) }));
  }
  if (spec.start.setup) await must(command('setup', [], { json: JSON.stringify(spec.start.setup) }));

  const driver = new GameDriver({ ask: command, recordFile: readSession()?.record, timeoutMs: 120_000 });
  const report = await runSpec(driver.ask, spec, async (name) => (await driver.ask('evidence', [name])).result.file, path.basename(file, '.json'), file);
  const written = await command('report', [`${path.basename(file, '.json')}.report.json`], { json: JSON.stringify(report, null, 1) });
  await command('note', [], { json: JSON.stringify({ result: { test: path.basename(file, '.json'), outcome: report.passed ? 'PASSED' : 'FAILED', ran: report.ran, of: report.of } }) });
  runnerLog(`test ${report.passed ? 'PASSED' : 'FAILED'}`, `${path.basename(file, '.json')}: ${report.ran} of ${report.of} steps`);
  console.log(`${report.passed ? 'PASSED' : 'FAILED'} ${spec.name}: ${report.ran} of ${report.of} steps run. Report: ${written.result.file}`);
  console.log(`\n${render(writeDigest(path.dirname(written.result.file)))}`);
  console.log(`Game session left running for follow-up tests. Stop it explicitly with: node tools/f2.ts stop${activeSessionId ? ` --session ${activeSessionId}` : ''}`);
  if (!report.passed) process.exitCode = 1;
}

async function runSweep(request: Request) {
  const driver = new GameDriver({ ask: command, recordFile: readSession()?.record, timeoutMs: 120_000 });
  const report = await sweep(driver.ask, {
    minutes: Number(request.options.minutes ?? 5),
    targets: Number(request.options.targets ?? 30),
    fight: request.options.fight !== 'no',
  });
  console.log(JSON.stringify(report, null, 1));
  await command('report', ['sweep.report.json'], { json: JSON.stringify(report, null, 1) }).catch(() => {});
}

async function runCrawl(request: Request) {
  const driver = new GameDriver({ ask: command, recordFile: readSession()?.record, timeoutMs: 120_000 });
  const config = request.options.config ? JSON.parse(fs.readFileSync(request.options.config, 'utf8')) : {};
  const list = (text?: string) => (text ? text.split(',').map((verb) => verb.trim()).filter(Boolean) : undefined);
  const modes = new Set(list(request.options.allow) ?? config.allow ?? defaultVerbs);
  for (const verb of list(request.options.deny) ?? config.deny ?? []) modes.delete(verb);
  const unknown = [...modes].filter((verb) => !verbs.includes(verb));
  if (unknown.length) throw new Error(`unknown verb ${unknown.join(', ')}, verbs are ${verbs.join(' ')}`);
  for (const name of ['seed', 'minutes', 'maps', 'targets', 'walks']) request.options[name] ??= config[name] === undefined ? undefined : String(config[name]);
  const seed = Number(request.options.seed ?? Date.now() % 100000);
  console.log(`crawl seed ${seed}, modes ${[...modes].join(',')}`);
  const report = await crawl(driver.ask, { minutes: Number(request.options.minutes ?? 10), maps: Number(request.options.maps ?? 3), modes, seed, targets: Number(request.options.targets ?? 30), walks: Number(request.options.walks ?? 8), stay: request.options.stay === 'yes' });
  const written = await command('report', ['crawl.report.json'], { json: JSON.stringify(report, null, 1) });
  console.log(`CRAWL ${report.maps.length} map(s), ${report.findings.length} finding(s), ${report.actions.length} actions, ${report.durationSeconds}s, ${report.idleWaits} idle waits${report.stayedToDeadline ? ', stayed to deadline' : ''}. Report: ${written.result.file}`);
  console.log('Game session left running for follow-up tests. Stop it explicitly with node tools/f2.ts stop.');
  console.log(`\n${render(writeDigest(path.dirname(written.result.file)))}`);
}

const argv = process.argv.slice(2);
const request = parse(argv);
if (argv.includes('--help') || argv.includes('-h')) request.command = 'help';
if (request.command !== 'serve' && request.command !== 'help' && request.command !== 'listen') {
  process.on('SIGINT', async () => {
    await command('stop').catch(() => {});
    process.exit(130);
  });
}
try {
  if (request.command === 'help') console.log(help);
  else if (request.command === 'serve') await serve(request);
  else if (request.command === 'start') await start(argv);
  else if (request.command === 'sessions') console.log(JSON.stringify(listSessions(request.options.prune === 'yes'), null, 2));
  else if (request.command === 'status') {
    let status = await statusSnapshot();
    if (status.screen?.startsWith('combat') && !status.manual) {
      await fightCurrentSession(false);
      status = await statusSnapshot();
    }
    console.log(JSON.stringify(status, null, 1));
  }
  else if (request.command === 'monitor') await runMonitor(Number(request.options.seconds ?? 30));
  else if (request.command === 'listen') await listenAgentFeed(request);
  else if (request.command === 'run') await runSpecFile(request);
  else if (request.command === 'crawl') await runCrawl(request);
  else if (request.command === 'sweep') await runSweep(request);
  else if (request.command === 'fight') await fightCurrentSession(request.options.sturdy === 'yes');
  else if (request.command === 'video') {
    const answer = await ask(request);
    print(answer);
    if (!answer.ok) process.exitCode = 1;
  }
  else if (request.command === 'stop') {
    if (request.options.force !== 'yes') {
      const current = await statusSnapshot();
      await settleCombatBeforeStop(current, async () => { await fightCurrentSession(false); });
      const final = await statusSnapshot();
      if (String(final.screen ?? '').startsWith('combat')) throw new Error(`combat remains active (screen=${final.screen}); refusing to stop this session`);
    }
    print(await ask(request));
  }
  else {
    const answer = await settleCombatAfterCommand(await ask(request));
    print(answer);
    if (!answer.ok) process.exitCode = 1;
  }
} catch (error) {
  console.error(`error: ${(error as Error).message}`);
  if (['start', 'run', 'crawl', 'sweep'].includes(request.command)) runnerLog(`${request.command} failed`, (error as Error).message);
  process.exitCode ||= 1;
}
