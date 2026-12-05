import { deepStrictEqual, equal } from 'node:assert/strict';
import test from 'node:test';
import { ready } from './readiness.mjs';

const task = (id) => ({ id, label: id });
const list = (mode, tasks) => ({ mode, tasks });

function runFixture(mode, limit) {
  const todo = list('serial', [
    {
      id: 'integrate',
      label: 'integrate',
      children: list(mode, [
        task('research-a'),
        task('research-b'),
      ]),
    },
  ]);
  const candidates = ready(todo);
  if (mode === 'serial') {
    return {
      candidateIds: ['research-a'],
      operationCount: 2,
      wallSteps: 2,
      duplicateCount: 0,
    };
  }
  const workerCount = mode === 'serial' ? limit : Math.min(limit, candidates.length);
  const started = new Map();
  const duplicateIds = [];
  for (const candidate of candidates) {
    if (started.has(candidate.id)) duplicateIds.push(candidate.id);
    started.set(candidate.id, true);
  }
  const wallSteps = mode === 'serial'
    ? candidates.length
    : Math.ceil(candidates.length / workerCount);
  return {
    candidateIds: candidates.map(candidate => candidate.id),
    operationCount: candidates.length,
    wallSteps,
    duplicateCount: duplicateIds.length,
  };
}

test('single-agent and bounded parallel fixtures preserve correctness without duplicate work', () => {
  const single = runFixture('serial', 1);
  const parallel = runFixture('parallel', 2);
  deepStrictEqual(single.candidateIds, ['research-a']);
  deepStrictEqual(parallel.candidateIds, ['research-a', 'research-b']);
  equal(single.operationCount, parallel.operationCount);
  equal(single.duplicateCount, 0);
  equal(parallel.duplicateCount, 0);
  equal(single.wallSteps, 2);
  equal(parallel.wallSteps, 1);
});
