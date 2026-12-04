import { createHash, randomBytes } from 'node:crypto';
import { readFile, writeFile, rename, mkdir, rm, rmdir } from 'node:fs/promises';
import { parseMarkdown, renderMarkdown } from './markdown.mjs';

function revisionPath(file) {
  return file + '.queue.json';
}

function claimPath(file) {
  return file + '.claim';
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
    return await action();
  } finally {
    await rmdir(lock);
  }
}

function hash(value) {
  return createHash('sha256').update(value).digest('hex');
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
  if (state.sha === sha) return state;
  if (state.previousSha === sha) {
    return {
      revision: state.previousRevision ?? state.revision - 1,
      sha,
      operations: state.operations,
    };
  }
  throw new Error('File revision metadata does not match the tree');
}

export async function claim(file, run, options = {}) {
  if (typeof run !== 'string' || !run.trim()) {
    throw new Error('A run ID is required');
  }
  if (options.force) {
    throw new Error('Forced claim is unsafe; confirm the previous run is inactive and remove its claim manually');
  }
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
  const text = await readFile(file, 'utf8');
  return (await readRevision(file, text)).revision;
}

export async function verifyClaim(file, run, expectedRevision) {
  if (typeof run !== 'string' || !run) {
    throw new Error('A run ID is required');
  }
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

export async function mutateTree(file, run, expectedRevision, operationId, mutate) {
  if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0) {
    throw new Error('A nonnegative integer revision is required');
  }
  if (typeof operationId !== 'string' || !operationId.trim()) {
    throw new Error('An operation ID is required');
  }
  return withWriteLock(file, () => mutateLocked(file, run, expectedRevision, operationId, mutate));
}

async function mutateLocked(file, run, expectedRevision, operationId, mutate) {
  await verifyClaim(file, run, expectedRevision);
  const text = await readFile(file, 'utf8');
  const state = await readRevision(file, text);
  if (operationId) {
    const completed = state.operations.find(operation => operation.id === operationId);
    if (completed) return { ...completed.result, replay: true, revision: state.revision };
  }

  const document = parseMarkdown(text);
  const result = await mutate(document);
  const output = typeof result?.text === 'string' ? result.text : renderMarkdown(document);
  parseMarkdown(output);
  if (output !== text) {
    await atomicWrite(file, output);
  }
  const nextState = {
    revision: state.revision + (output === text ? 0 : 1),
    sha: hash(output),
    previousRevision: state.revision,
    previousSha: state.sha,
    operations: [
      ...state.operations,
      ...(operationId ? [{ id: operationId, result: { revision: state.revision + (output === text ? 0 : 1) } }] : []),
    ],
  };
  await atomicWrite(revisionPath(file), JSON.stringify(nextState));
  return {
    text: output,
    revision: nextState.revision,
    replay: false,
  };
}

export async function release(file, run) {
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
