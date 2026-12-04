import { createHash, randomBytes } from 'node:crypto';
import { readFile, writeFile, rename, mkdir, rm, rmdir, realpath, stat, unlink, readdir } from 'node:fs/promises';
import { hostname } from 'node:os';
import { parseMarkdown, renderMarkdown } from './markdown.mjs';

function revisionPath(file) {
  return file + '.queue.json';
}

function claimPath(file) {
  return file + '.claim';
}

async function canonicalPath(file) {
  const resolved = await realpath(file);
  if ((await stat(resolved)).nlink !== 1) {
    throw new Error('Task tree must not have hard links');
  }
  return resolved;
}

async function withWriteLock(file, action) {
  const lock = file + '.queue-write-lock';
  try {
    await mkdir(lock);
  } catch (error) {
    if (error.code === 'EEXIST') throw new Error('Tree transaction is locked');
    throw error;
  }
  try {
    await writeFile(lock + '/owner.json', JSON.stringify({ pid: process.pid, host: hostname() }), { flag: 'wx' });
    return await action();
  } finally {
    await rm(lock + '/owner.json', { force: true });
    await rmdir(lock);
  }
}

export async function recoverTree(file, confirmedInactive) {
  if (confirmedInactive !== true) throw new Error('Recovery requires confirmation that the writer is inactive');
  file = await canonicalPath(file);
  const recoveryLock = file + '.queue-recovery-lock';
  try {
    await mkdir(recoveryLock);
  } catch (error) {
    if (error.code === 'EEXIST') throw new Error('Tree recovery is locked');
    throw error;
  }
  try {
    const lock = file + '.queue-write-lock';
    const owner = await readJson(lock + '/owner.json', null);
    if (!owner || owner.host !== hostname() || !Number.isSafeInteger(owner.pid) || owner.pid <= 0) {
      throw new Error('Cannot verify the transaction owner; inspect the lock manually');
    }
    try {
      process.kill(owner.pid, 0);
    } catch (error) {
      if (error.code !== 'ESRCH') throw error;
      const entries = await readdir(lock);
      if (entries.length !== 1 || entries[0] !== 'owner.json') {
        throw new Error('Unexpected transaction lock contents; inspect manually');
      }
      await unlink(lock + '/owner.json');
      await rmdir(lock);
      return { recovered: true };
    }
    throw new Error('Transaction owner is still running');
  } finally {
    await rmdir(recoveryLock);
  }
}

function hash(value) {
  return createHash('sha256').update(value).digest('hex');
}

function canonicalJson(value) {
  if (Array.isArray(value)) return '[' + value.map(canonicalJson).join(',') + ']';
  if (value && typeof value === 'object') {
    return '{' + Object.keys(value).sort()
      .map(key => JSON.stringify(key) + ':' + canonicalJson(value[key])).join(',') + '}';
  }
  const encoded = JSON.stringify(value);
  if (encoded === undefined) throw new Error('Operation identity must contain JSON values');
  return encoded;
}

async function readJson(file, fallback) {
  try {
    return JSON.parse(await readFile(file, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return fallback;
    throw error;
  }
}

async function atomicWrite(file, text) {
  const temporary = file + '.tmp-' + process.pid + '-' + randomBytes(6).toString('hex');
  await writeFile(temporary, text, { encoding: 'utf8', flag: 'wx' });
  await rename(temporary, file);
}

async function readRevision(file, text) {
  const state = await readJson(revisionPath(file), null);
  if (!state) return { revision: 0, sha: hash(text), operations: [] };
  const sha = hash(text);
  if (state.pending) {
    if (state.pending.sha === sha) return state.pending;
    if (state.sha === sha) {
      const { pending, ...previous } = state;
      return previous;
    }
    throw new Error('File revision metadata does not match the tree');
  }
  if (state.sha === sha) return state;
  throw new Error('File revision metadata does not match the tree');
}

export async function claim(file, run, options = {}) {
  if (typeof run !== 'string' || !run.trim()) {
    throw new Error('A run ID is required');
  }
  if (options.force) {
    throw new Error('Forced claim is unsafe; confirm the previous run is inactive and remove its claim manually');
  }
  file = await canonicalPath(file);
  return withWriteLock(file, async () => {
    const lock = claimPath(file);
    try {
      await mkdir(lock);
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      const owner = await readJson(lock + '/claim.json', null);
      if (owner?.run === run) {
        return { run, owner: run, claimed: true, revision: await getRevision(file) };
      }
      throw new Error('Tree is claimed by run: ' + (owner?.run ?? 'unknown'));
    }

    try {
      const text = await readFile(file, 'utf8');
      const state = await readRevision(file, text);
      const claim = {
        run,
        claimedAt: new Date().toISOString(),
        revision: state.revision,
      };
      await atomicWrite(lock + '/claim.json', JSON.stringify(claim));
      return { run, owner: run, claimed: true, revision: state.revision };
    } catch (error) {
      await rm(lock, { recursive: true, force: true });
      throw error;
    }
  });
}

export async function claimTree(file, run, options = {}) {
  return claim(file, run, options);
}

export async function getRevision(file) {
  file = await canonicalPath(file);
  const text = await readFile(file, 'utf8');
  return (await readRevision(file, text)).revision;
}

export async function verifyClaim(file, run, expectedRevision) {
  if (typeof run !== 'string' || !run) {
    throw new Error('A run ID is required');
  }
  file = await canonicalPath(file);
  const owner = await readJson(claimPath(file) + '/claim.json', null);
  if (owner?.run !== run) {
    throw new Error('Tree is not claimed by run: ' + run);
  }
  const revision = await getRevision(file);
  if (expectedRevision !== undefined && revision !== expectedRevision) {
    throw new Error('Stale file revision: expected ' + expectedRevision + ', found ' + revision);
  }
  return { run, revision };
}

export async function mutateTree(file, run, expectedRevision, operationId, mutate, operation) {
  if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0) {
    throw new Error('A nonnegative integer revision is required');
  }
  if (typeof operationId !== 'string' || !operationId.trim()) {
    throw new Error('An operation ID is required');
  }
  file = await canonicalPath(file);
  const fingerprint = operation === undefined ? null : hash(canonicalJson(operation));
  return withWriteLock(file, () => mutateLocked(file, run, expectedRevision, operationId, mutate, fingerprint));
}

async function mutateLocked(file, run, expectedRevision, operationId, mutate, fingerprint) {
  await verifyClaim(file, run);
  const text = await readFile(file, 'utf8');
  const state = await readRevision(file, text);
  const completed = state.operations.find(operation => operation.id === operationId);
  if (completed) {
    if (!fingerprint || !completed.fingerprint || completed.fingerprint !== fingerprint) {
      throw new Error('Operation ID was already used for a different or unverifiable request');
    }
    if (expectedRevision !== completed.expectedRevision && expectedRevision !== state.revision) {
      throw new Error('Stale file revision: expected ' + expectedRevision + ', found ' + state.revision);
    }
    return { text, ...completed.result, replay: true, revision: state.revision };
  }
  if (expectedRevision !== state.revision) {
    throw new Error('Stale file revision: expected ' + expectedRevision + ', found ' + state.revision);
  }

  const document = parseMarkdown(text);
  const result = await mutate(document);
  const output = typeof result?.text === 'string' ? result.text : renderMarkdown(document);
  parseMarkdown(output);
  const nextState = {
    revision: state.revision + (output === text ? 0 : 1),
    sha: hash(output),
    operations: [
      ...state.operations,
      { id: operationId, fingerprint, expectedRevision, result: { revision: state.revision + (output === text ? 0 : 1) } },
    ],
  };
  if (output !== text) {
    await atomicWrite(revisionPath(file), JSON.stringify({ ...state, pending: nextState }));
    await atomicWrite(file, output);
  }
  await atomicWrite(revisionPath(file), JSON.stringify(nextState));
  return {
    text: output,
    revision: nextState.revision,
    replay: false,
  };
}

export async function release(file, run) {
  file = await canonicalPath(file);
  return withWriteLock(file, async () => {
    const owner = await readJson(claimPath(file) + '/claim.json', null);
    if (!owner) {
      throw new Error('Tree is not claimed');
    }
    if (owner.run !== run) {
      throw new Error('Cannot release tree claimed by run: ' + owner.run);
    }
    await rm(claimPath(file), { recursive: true });
    return { run, released: true };
  });
}

export async function releaseTree(file, run) {
  return release(file, run);
}
