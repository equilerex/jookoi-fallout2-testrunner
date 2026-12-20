import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { ActionRecord, OutcomeRecord, WorkspaceIndex } from './schema.ts';

const DELIVERY_SCHEMA_VERSION = 1;
const TARGET_DELIVERY_BYTES = 4 * 1024 * 1024;

interface OutcomeDeliveryRef {
  file: string;
  sha256: string;
  outcomeCount: number;
}

interface OutcomeDeliveryManifest {
  version: typeof DELIVERY_SCHEMA_VERSION;
  files: OutcomeDeliveryRef[];
}

type StoredWorkspaceIndex = Omit<WorkspaceIndex, 'actions'> & {
  actions: ActionRecord[];
  outcomeDeliveries: OutcomeDeliveryManifest;
};

interface OutcomeDelivery {
  actionId: string;
  outcome: OutcomeRecord;
}

interface OutcomeDeliveryFile {
  version: typeof DELIVERY_SCHEMA_VERSION;
  graphHash: string;
  deliveries: OutcomeDelivery[];
}

export interface WorkspaceLoadProgress {
  phase: 'manifest' | 'outcome-delivery';
  processedFiles: number;
  totalFiles: number;
  loadedOutcomes: number;
  file?: string;
  elapsedMs: number;
}

function digest(content: string | Buffer): string {
  return crypto.createHash('sha256').update(content).digest('hex');
}

function serializedDelivery(graphHash: string, deliveries: OutcomeDelivery[]): string {
  return `${JSON.stringify({ version: DELIVERY_SCHEMA_VERSION, graphHash, deliveries } satisfies OutcomeDeliveryFile)}\n`;
}

/** Persist a regular, bounded index manifest and independently readable outcome deliveries. */
export function writeWorkspaceIndex(
  workDir: string,
  index: WorkspaceIndex,
  targetDeliveryBytes = TARGET_DELIVERY_BYTES,
): { parts: number; outcomes: number } {
  if (!Number.isSafeInteger(targetDeliveryBytes) || targetDeliveryBytes < 256) {
    throw new Error('target outcome delivery size must be an integer of at least 256 bytes');
  }
  fs.mkdirSync(workDir, { recursive: true });
  const indexPath = path.join(workDir, 'index.json');
  let previousRefs: OutcomeDeliveryRef[] = [];
  if (fs.existsSync(indexPath)) {
    try {
      const previous = JSON.parse(fs.readFileSync(indexPath, 'utf8')) as Partial<StoredWorkspaceIndex>;
      previousRefs = previous.outcomeDeliveries?.files ?? [];
    } catch { /* A corrupt prior index must not block writing a fresh one. */ }
  }

  const deliveryDir = path.join(workDir, 'outcome-deliveries');
  fs.mkdirSync(deliveryDir, { recursive: true });
  const generation = `${index.source.graphHash.slice(0, 16)}-${Date.now().toString(36)}`;
  const generationDir = path.join(deliveryDir, generation);
  fs.mkdirSync(generationDir, { recursive: true });

  const refs: OutcomeDeliveryRef[] = [];
  let batch: OutcomeDelivery[] = [];
  const emptyBatchBytes = Buffer.byteLength(serializedDelivery(index.source.graphHash, []), 'utf8');
  let batchBytes = emptyBatchBytes;
  const flush = () => {
    if (!batch.length) return;
    const file = `part-${String(refs.length + 1).padStart(5, '0')}.json`;
    const content = serializedDelivery(index.source.graphHash, batch);
    const tempPath = path.join(generationDir, `${file}.tmp`);
    fs.writeFileSync(tempPath, content);
    fs.renameSync(tempPath, path.join(generationDir, file));
    refs.push({ file: path.posix.join('outcome-deliveries', generation, file), sha256: digest(content), outcomeCount: batch.length });
    batch = [];
    batchBytes = emptyBatchBytes;
  };

  for (const action of index.actions) {
    for (const outcome of action.outcomes) {
      const delivery = { actionId: action.id, outcome };
      const deliveryBytes = Buffer.byteLength(JSON.stringify(delivery), 'utf8');
      const nextBytes = batchBytes + deliveryBytes + (batch.length ? 1 : 0);
      if (nextBytes > targetDeliveryBytes && batch.length) flush();
      const resultingBytes = batchBytes + deliveryBytes + (batch.length ? 1 : 0);
      if (resultingBytes > targetDeliveryBytes) {
        throw new Error(`outcome ${outcome.id} exceeds the ${targetDeliveryBytes}-byte delivery limit`);
      }
      batch.push(delivery);
      batchBytes = resultingBytes;
    }
  }
  flush();

  const stored: StoredWorkspaceIndex = {
    ...index,
    actions: index.actions.map((action) => ({ ...action, outcomes: [] })),
    outcomeDeliveries: { version: DELIVERY_SCHEMA_VERSION, files: refs },
  };
  const content = `${JSON.stringify(stored, null, 2)}\n`;
  const tempIndex = `${indexPath}.tmp`;
  fs.writeFileSync(tempIndex, content);
  fs.renameSync(tempIndex, indexPath);

  for (const ref of previousRefs) {
    const previousPath = path.resolve(workDir, ref.file);
    const allowedRoot = path.resolve(deliveryDir) + path.sep;
    if (previousPath.startsWith(allowedRoot) && fs.existsSync(previousPath)) fs.unlinkSync(previousPath);
  }
  return { parts: refs.length, outcomes: refs.reduce((sum, ref) => sum + ref.outcomeCount, 0) };
}

/** Load the index manifest and all outcome deliveries, validating completeness and content. */
export function loadWorkspaceIndex(indexPath: string, onProgress?: (progress: WorkspaceLoadProgress) => void): WorkspaceIndex {
  const startedAt = Date.now();
  const absoluteIndexPath = path.resolve(indexPath);
  const workDir = path.dirname(absoluteIndexPath);
  const stored = JSON.parse(fs.readFileSync(absoluteIndexPath, 'utf8')) as StoredWorkspaceIndex;
  if (!stored.outcomeDeliveries) {
    onProgress?.({ phase: 'manifest', processedFiles: 1, totalFiles: 1, loadedOutcomes: 0, elapsedMs: Date.now() - startedAt });
    return stored;
  }
  if (stored.outcomeDeliveries.version !== DELIVERY_SCHEMA_VERSION || !Array.isArray(stored.outcomeDeliveries.files)) {
    throw new Error('unsupported outcome delivery manifest');
  }

  const actionById = new Map(stored.actions.map((action) => [action.id, action]));
  const seenOutcomeIds = new Set<string>();
  let loadedCount = 0;
  for (const [fileIndex, ref] of stored.outcomeDeliveries.files.entries()) {
    const filePath = path.resolve(workDir, ref.file);
    const allowedRoot = path.resolve(workDir, 'outcome-deliveries') + path.sep;
    if (!filePath.startsWith(allowedRoot)) throw new Error(`outcome delivery escapes its workspace: ${ref.file}`);
    const content = fs.readFileSync(filePath);
    if (digest(content) !== ref.sha256) throw new Error(`outcome delivery checksum mismatch: ${ref.file}`);
    const deliveryFile = JSON.parse(content.toString('utf8')) as OutcomeDeliveryFile;
    if (deliveryFile.version !== DELIVERY_SCHEMA_VERSION || deliveryFile.graphHash !== stored.source.graphHash) {
      throw new Error(`outcome delivery identity mismatch: ${ref.file}`);
    }
    if (deliveryFile.deliveries.length !== ref.outcomeCount) throw new Error(`outcome delivery count mismatch: ${ref.file}`);
    for (const delivery of deliveryFile.deliveries) {
      const action = actionById.get(delivery.actionId);
      if (!action) throw new Error(`outcome delivery references unknown action: ${delivery.actionId}`);
      if (seenOutcomeIds.has(delivery.outcome.id)) throw new Error(`duplicate delivered outcome: ${delivery.outcome.id}`);
      seenOutcomeIds.add(delivery.outcome.id);
      action.outcomes.push(delivery.outcome);
      loadedCount++;
    }
    onProgress?.({
      phase: 'outcome-delivery',
      processedFiles: fileIndex + 1,
      totalFiles: stored.outcomeDeliveries.files.length,
      loadedOutcomes: loadedCount,
      file: ref.file,
      elapsedMs: Date.now() - startedAt,
    });
  }
  if (stored.outcomeDeliveries.files.reduce((sum, ref) => sum + ref.outcomeCount, 0) !== loadedCount) {
    throw new Error('outcome delivery manifest is incomplete');
  }
  return stored;
}
