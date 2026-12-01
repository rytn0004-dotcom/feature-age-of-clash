import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FORMATION_REGROUP_ABANDON_STALL_SECONDS,
  getFormationNarrowPassageTrafficScaleForMember,
  type FormationNarrowPassage,
  type FormationTrafficMember,
} from './formationMovement';
import {
  buildFormationNarrowPassageTrafficScales,
  clearFormationTrafficBatchScratch,
  createFormationTrafficBatchScratch,
} from './formationTrafficBatch';

function referenceBlockedIds(
  members: readonly FormationTrafficMember[],
  passage: FormationNarrowPassage,
): Map<string, number> {
  const expected = new Map<string, number>();
  for (const member of members) {
    if (getFormationNarrowPassageTrafficScaleForMember(member, members, passage) === 0) {
      expected.set(member.id, 0);
    }
  }
  return expected;
}

function sortedEntries(values: Map<string, number>): Array<[string, number]> {
  return [...values.entries()].sort(([first], [second]) =>
    first < second ? -1 : first > second ? 1 : 0,
  );
}

function makeRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

function makeMembers(count: number, random: () => number): FormationTrafficMember[] {
  const members: FormationTrafficMember[] = [];
  const forcedAlong = [-6.8, -6.7999999, -3.0000001, -3, -0.4, 0, 0.4, 0.4000000000000001, 3];

  for (let index = 0; index < count; index++) {
    const along = index < forcedAlong.length
      ? forcedAlong[index]
      : random() * 12 - 6;
    const lateral = index < forcedAlong.length
      ? 0
      : random() * 5 - 2.5;
    let stuckDuration: number | undefined;
    const status = index % 17;
    if (status === 0) stuckDuration = FORMATION_REGROUP_ABANDON_STALL_SECONDS;
    else if (status === 1) stuckDuration = 1.8;
    else if (status === 2) stuckDuration = Number.POSITIVE_INFINITY;
    else if (status === 3) stuckDuration = Number.NaN;
    else stuckDuration = 0;

    members.push({
      id: "unit-" + String(index).padStart(4, '0'),
      x: index % 31 === 0 ? Number.NaN : along,
      z: index % 37 === 0 ? Number.POSITIVE_INFINITY : lateral,
      stuckDuration,
    });
  }
  return members;
}

function assertMatchesReference(
  members: readonly FormationTrafficMember[],
  passage: FormationNarrowPassage,
): void {
  const scratch = createFormationTrafficBatchScratch();
  const actual = new Map<string, number>([['stale-entry', 0]]);
  const expected = referenceBlockedIds(members, passage);
  buildFormationNarrowPassageTrafficScales(members, passage, actual, scratch);
  assert.deepEqual(sortedEntries(actual), sortedEntries(expected));

  const reversed = [...members].reverse();
  const reversedExpected = referenceBlockedIds(reversed, passage);
  buildFormationNarrowPassageTrafficScales(reversed, passage, actual, scratch);
  assert.deepEqual(sortedEntries(actual), sortedEntries(reversedExpected));
  assert.deepEqual(sortedEntries(actual), sortedEntries(expected));
}

test('formation traffic batch matches the reference selector across small and large deterministic rosters', () => {
  const random = makeRandom(0x5eed2026);
  const passage = {
    x: 0,
    z: 0,
    directionX: 1,
    directionZ: 0,
    width: 1.8,
    halfLength: 3,
  };

  for (const count of [1, 16, 17, 64, 400]) {
    assertMatchesReference(makeMembers(count, random), passage);
  }
});

test('formation traffic batch preserves exact corridor-boundary and entrance-queue decisions', () => {
  const passage = {
    x: 0,
    z: 0,
    directionX: 1,
    directionZ: 0,
    width: 1.8,
    halfLength: 3,
  };
  const members: FormationTrafficMember[] = [
    { id: 'a-current', x: 0, z: 0 },
    { id: 'b-exact-tie', x: 0.4, z: 0 },
    { id: 'c-over-tie', x: 0.4000000000000001, z: 0 },
    { id: 'd-lower-tie', x: -0.4, z: 0 },
    { id: 'e-entrance-a', x: -6.8, z: 0 },
    { id: 'f-entrance-b', x: -5.4, z: 0 },
    { id: 'g-entrance-outside', x: -6.8000001, z: 0 },
    { id: 'h-abandoned', x: 0, z: 0, stuckDuration: FORMATION_REGROUP_ABANDON_STALL_SECONDS },
    { id: 'i-invalid', x: Number.NaN, z: 0 },
    ...Array.from({ length: 24 }, (_, index) => ({
      id: "extra-" + String(index).padStart(2, '0'),
      x: (index % 6) * 0.1 - 0.2,
      z: (index % 3) * 0.1,
      stuckDuration: 0,
    })),
  ];
  assertMatchesReference(members, passage);
});

test('formation traffic batch reuses output maps and projection records between regroup refreshes', () => {
  const scratch = createFormationTrafficBatchScratch();
  const output = new Map<string, number>();
  const members: FormationTrafficMember[] = Array.from({ length: 80 }, (_, index) => ({
    id: "unit-" + String(index).padStart(3, '0'),
    x: (index % 10) * 0.05,
    z: Math.floor(index / 10) * 0.04,
    stuckDuration: 0,
  }));
  const passage = {
    x: 0.2,
    z: 0.15,
    directionX: 1,
    directionZ: 0,
    width: 1.8,
    halfLength: 2.5,
  };

  buildFormationNarrowPassageTrafficScales(members, passage, output, scratch);
  const firstProjection = scratch.projectionPool[0];
  const projectionCount = scratch.byAlong.length;
  assert.ok(firstProjection);
  assert.ok(projectionCount > 0);

  buildFormationNarrowPassageTrafficScales([...members].reverse(), passage, output, scratch);
  assert.strictEqual(scratch.projectionPool[0], firstProjection);
  assert.equal(scratch.byAlong.length, projectionCount);
  assert.equal(output.has('stale-entry'), false);
  assert.deepEqual(sortedEntries(output), sortedEntries(referenceBlockedIds(members, passage)));

  // A small squad uses the reference path, but must not retain the previous
  // large squad's sorted projection arrays between group refreshes.
  buildFormationNarrowPassageTrafficScales(members.slice(0, 8), passage, output, scratch);
  assert.equal(scratch.byId.length, 0);
  assert.equal(scratch.byAlong.length, 0);
  assert.equal(scratch.queuedMemberIds.length, 0);

  clearFormationTrafficBatchScratch(scratch);
  assert.equal(scratch.projectionPool.length, 0);
  assert.equal(scratch.byId.length, 0);
  assert.equal(scratch.byAlong.length, 0);
  assert.equal(scratch.queuedMemberIds.length, 0);
  assert.equal(scratch.fenwickTree.length, 1);
});

test('formation traffic batch treats malformed passage geometry as non-blocking', () => {
  const members = makeMembers(40, makeRandom(77));
  const malformedPassages: FormationNarrowPassage[] = [
    { x: 0, z: 0, directionX: Number.NaN, directionZ: 0, width: 1.8, halfLength: 3 },
    { x: Number.NaN, z: 0, directionX: 1, directionZ: 0, width: 1.8, halfLength: 3 },
    { x: 0, z: 0, directionX: 1, directionZ: 0, width: Number.NaN, halfLength: 3 },
    { x: 0, z: 0, directionX: 1, directionZ: 0, width: 1.8, halfLength: Number.NaN },
  ];

  for (const passage of malformedPassages) assertMatchesReference(members, passage);
});
