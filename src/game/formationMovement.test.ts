import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FORMATION_REGROUP_ABANDON_STALL_SECONDS,
  FORMATION_REGROUP_STALL_SECONDS,
  findNarrowPassageOnRoute,
  getFormationCohesionSpeedScale,
  getFormationMoveProgress,
  getFormationNarrowPassageTrafficScale,
  getFormationNarrowPassageTrafficScaleForMember,
  getFormationTacticalSlot,
  hasFormationShieldWallComposition,
  groupStalledFormationUnits,
  measureFormationRegroup,
  shouldRefreshFormationTacticalSlot,
  shouldAiCavalryDisengage,
} from './formationMovement';

const origin = { x: 0, z: 0 };
const goal = { x: 100, z: 0 };

const member = (id: string, x: number, stuckDuration = 0) => ({
  id,
  x,
  z: 0,
  stuckDuration,
  formationOrderOrigin: origin,
  formationOrderGoal: goal,
});

test('formation regroup: stalled units are grouped once with stable priority and bounded thresholds', () => {
  const grouped = groupStalledFormationUnits([
    { id: 'tie-b', formationGroupId: 'alpha', hp: 100, stuckDuration: 2.8 },
    { id: 'fresh', formationGroupId: 'alpha', hp: 100, stuckDuration: 1.79 },
    { id: 'tie-a', formationGroupId: 'alpha', hp: 100, stuckDuration: 2.8 },
    { id: 'threshold', formationGroupId: 'alpha', hp: 100, stuckDuration: FORMATION_REGROUP_STALL_SECONDS },
    { id: 'abandoned', formationGroupId: 'alpha', hp: 100, stuckDuration: FORMATION_REGROUP_ABANDON_STALL_SECONDS },
    { id: 'dead', formationGroupId: 'alpha', hp: 0, stuckDuration: 3.2 },
    { id: 'other-group', formationGroupId: 'beta', hp: 100, stuckDuration: 2.1 },
    { id: 'no-group', hp: 100, stuckDuration: 3.2 },
  ]);

  assert.deepEqual([...grouped.keys()].sort(), ['alpha', 'beta']);
  assert.deepEqual(grouped.get('alpha')?.map((unit) => unit.id), ['tie-a', 'tie-b', 'threshold']);
  assert.deepEqual(grouped.get('beta')?.map((unit) => unit.id), ['other-group']);
});

test('formation movement: progress is projected onto the shared order vector and clamped', () => {
  assert.equal(getFormationMoveProgress(25, 7, origin, goal), 0.25);
  assert.equal(getFormationMoveProgress(-5, 0, origin, goal), 0);
  assert.equal(getFormationMoveProgress(120, 0, origin, goal), 1);
  assert.equal(getFormationMoveProgress(5, 0, origin, origin), 1);
  assert.equal(getFormationMoveProgress(Number.NaN, 0, origin, goal), 0);
});

test('formation regroup: one blocked member slows the advance of the rest of the squad', () => {
  const state = measureFormationRegroup([
    member('front', 62),
    member('screen', 45),
    member('straggler', 12, FORMATION_REGROUP_STALL_SECONDS),
  ]);

  assert.ok(state);
  assert.equal(state.activeMemberCount, 3);
  assert.equal(state.stalledMemberCount, 1);
  assert.equal(state.slowestProgress, 0.12);
  assert.ok(
    getFormationCohesionSpeedScale(0.62, state.slowestProgress, true) < 0.4,
    'units far ahead should slow down while the blocked member is recovering',
  );
  assert.equal(
    getFormationCohesionSpeedScale(0.12, state.slowestProgress, true),
    1,
    'the straggler itself must not be slowed further',
  );
});

test('formation regroup: a permanently blocked unit cannot hold the army indefinitely', () => {
  const state = measureFormationRegroup([
    member('front', 62),
    member('screen', 45),
    member('unreachable', 2, FORMATION_REGROUP_ABANDON_STALL_SECONDS),
  ]);

  assert.equal(state, null);
});

test('formation regroup: a single unit or a healthy group does not enter regroup mode', () => {
  assert.equal(measureFormationRegroup([member('solo', 10, 3)]), null);
  assert.equal(measureFormationRegroup([member('a', 10), member('b', 12)]), null);
  assert.equal(getFormationCohesionSpeedScale(0.8, 0.1, false), 1);
});

test('formation regroup: speed scale is bounded and never accelerates a member', () => {
  assert.equal(getFormationCohesionSpeedScale(0.5, 0.5, true), 1);
  assert.ok(getFormationCohesionSpeedScale(1, 0, true) >= 0.25);
  assert.ok(getFormationCohesionSpeedScale(1, 0, true) <= 1);
});


test('formation terrain flow: detects a sustained narrow section on an A* route', () => {
  const route = [{ x: 0, z: 0 }, { x: 20, z: 0 }];
  const passage = findNarrowPassageOnRoute(route, (x) => (x >= 6 && x <= 14 ? 2 : 12));

  assert.ok(passage);
  assert.ok(passage.x >= 6 && passage.x <= 14);
  assert.equal(passage.width, 2);
  assert.ok(passage.halfLength >= 1.6);
  assert.ok(Math.abs(passage.directionX - 1) < 0.001);
  assert.ok(Math.abs(passage.directionZ) < 0.001);
});

test('formation terrain flow: open routes and endpoint-only constrictions are ignored', () => {
  assert.equal(
    findNarrowPassageOnRoute(
      [{ x: 0, z: 0 }, { x: 20, z: 0 }],
      () => 12,
    ),
    null,
  );
  assert.equal(
    findNarrowPassageOnRoute(
      [{ x: 0, z: 0 }, { x: 20, z: 0 }],
      (x) => (x < 2 || x > 18 ? 1.5 : 12),
    ),
    null,
  );
});

test('formation terrain flow: a clear unit passes while the next unit queues at the entrance', () => {
  const passage = {
    x: 5,
    z: 0,
    directionX: 1,
    directionZ: 0,
    width: 1.8,
    halfLength: 1.8,
  };
  const members = [
    { id: 'front', x: 5.5, z: 0 },
    { id: 'next', x: 2.3, z: 0 },
  ];

  assert.equal(getFormationNarrowPassageTrafficScale('front', members, passage), 1);
  assert.equal(getFormationNarrowPassageTrafficScale('next', members, passage), 0);
});


test('formation terrain flow: only active occupants ahead hold an in-passage unit', () => {
  const passage = {
    x: 0,
    z: 0,
    directionX: 1,
    directionZ: 0,
    width: 1.8,
    halfLength: 3,
  };
  const current = { id: 'middle', x: 0, z: 0 };
  const behind = { id: 'behind', x: -1.5, z: 0 };
  const ahead = { id: 'ahead', x: 1.5, z: 0 };

  assert.equal(
    getFormationNarrowPassageTrafficScale('middle', [behind, current], passage),
    1,
    'a unit behind the current member must not block its passage',
  );
  assert.equal(
    getFormationNarrowPassageTrafficScale('middle', [behind, current, ahead], passage),
    0,
    'an active unit ahead consumes the one-unit corridor capacity',
  );
});

test('formation terrain flow: lateral, invalid and abandoned members do not consume passage capacity', () => {
  const passage = {
    x: 0,
    z: 0,
    directionX: 1,
    directionZ: 0,
    width: 1.8,
    halfLength: 3,
  };
  const current = { id: 'current', x: 0, z: 0 };
  const irrelevantMembers = [
    current,
    { id: 'outside', x: 1, z: 5 },
    { id: 'invalid', x: Number.NaN, z: 0 },
    { id: 'abandoned', x: 1, z: 0, stuckDuration: FORMATION_REGROUP_ABANDON_STALL_SECONDS },
  ];
  assert.equal(getFormationNarrowPassageTrafficScale('current', irrelevantMembers, passage), 1);
  assert.equal(getFormationNarrowPassageTrafficScale('missing', irrelevantMembers, passage), 1);
});

test('formation passage traffic: dense rosters preserve ahead and entrance capacity decisions', () => {
  const passage = {
    x: 0,
    z: 0,
    directionX: 1,
    directionZ: 0,
    width: 1.8,
    halfLength: 3,
  };
  const aheadMembers = Array.from({ length: 400 }, (_, index) => ({
    id: `unit-${String(index + 1).padStart(3, '0')}`,
    x: 1.5,
    z: 0,
  }));
  const inPassage = { id: 'unit-000', x: 0, z: 0 };
  assert.equal(
    getFormationNarrowPassageTrafficScaleForMember(inPassage, [inPassage, ...aheadMembers], passage),
    0,
    'an in-corridor member must yield once the ahead capacity is saturated',
  );

  const tail = { id: 'unit-tail', x: 2.8, z: 0 };
  assert.equal(
    getFormationNarrowPassageTrafficScaleForMember(tail, [tail, ...aheadMembers], passage),
    1,
    'members behind the current unit must not block its movement',
  );

  const entrance = { id: 'unit-entrance', x: -4, z: 0 };
  assert.equal(
    getFormationNarrowPassageTrafficScaleForMember(entrance, [entrance, ...aheadMembers], passage),
    0,
    'an entrance queue must yield once the corridor occupancy reaches capacity',
  );
});

test('formation combat slots retain deterministic role ranks with large shuffled squads', () => {
  const members = Array.from({ length: 160 }, (_, index) => ({
    id: `melee-${String(index).padStart(3, '0')}`,
    category: index % 4 === 0 ? 'ranged' as const : 'melee' as const,
  }));
  const input = {
    unitId: 'melee-073',
    members,
    category: 'melee' as const,
    groupOrigin: { x: 0, z: 0 },
    memberPosition: { x: 0, z: 0 },
    target: { x: 24, z: 7, radius: 0.5 },
    attackRange: 1.8,
    unitRadius: 0.4,
  };
  const first = getFormationTacticalSlot(input);
  const second = getFormationTacticalSlot({ ...input, members: members.slice().reverse() });
  assert.ok(first && second);
  assert.equal(first.shieldWall, true);
  assert.ok(Math.abs(first.x - second.x) < 1e-9);
  assert.ok(Math.abs(first.z - second.z) < 1e-9);
  assert.ok(Math.abs(first.lateralOffset - second.lateralOffset) < 1e-9);
});

test('formation terrain flow: exited and permanently unreachable units do not reserve passage capacity', () => {
  const passage = {
    x: 5,
    z: 0,
    directionX: 1,
    directionZ: 0,
    width: 1.8,
    halfLength: 1.8,
  };
  assert.equal(
    getFormationNarrowPassageTrafficScale(
      'next',
      [{ id: 'front', x: 8.5, z: 0 }, { id: 'next', x: 2.3, z: 0 }],
      passage,
    ),
    1,
  );
  assert.equal(
    getFormationNarrowPassageTrafficScale(
      'next',
      [
        { id: 'trapped', x: 5, z: 0, stuckDuration: FORMATION_REGROUP_ABANDON_STALL_SECONDS },
        { id: 'next', x: 2.3, z: 0 },
      ],
      passage,
    ),
    1,
  );
});


test('combat tactics: tactical slot output can be reused without changing slot calculations', () => {
  const input = {
    unitId: 'inf-01',
    members: [
      { id: 'inf-01', category: 'melee' as const },
      { id: 'inf-02', category: 'melee' as const },
      { id: 'archer-01', category: 'ranged' as const },
    ],
    category: 'melee' as const,
    groupOrigin: { x: 0, z: 0 },
    memberPosition: { x: 1, z: 2 },
    target: { x: 20, z: 3, radius: 0.45 },
    attackRange: 1.8,
    unitRadius: 0.4,
  };
  const output = {
    x: -1,
    z: -1,
    role: 'frontline' as const,
    lateralOffset: -1,
    distanceFromTarget: -1,
    shieldWall: false,
  };

  const expected = getFormationTacticalSlot(input);
  const reused = getFormationTacticalSlot(input, output);
  assert.ok(expected && reused);
  assert.equal(reused, output);
  assert.deepEqual(reused, expected);

  const movedInput = {
    ...input,
    memberPosition: { x: 4, z: 5 },
    target: { x: 26, z: 9, radius: 0.8 },
  };
  const movedExpected = getFormationTacticalSlot(movedInput);
  const movedReused = getFormationTacticalSlot(movedInput, output);
  assert.ok(movedExpected && movedReused);
  assert.equal(movedReused, output);
  assert.deepEqual(movedReused, movedExpected);
});

test('combat tactics: infantry slots form a stable frontline without exceeding melee range', () => {
  const members = [
    { id: 'inf-03', category: 'melee' as const },
    { id: 'inf-01', category: 'melee' as const },
    { id: 'inf-02', category: 'melee' as const },
    { id: 'archer-01', category: 'ranged' as const },
  ];
  const slot = getFormationTacticalSlot({
    unitId: 'inf-01',
    members,
    category: 'melee',
    groupOrigin: { x: 0, z: 0 },
    memberPosition: { x: 0, z: 0 },
    target: { x: 20, z: 0, radius: 0.45 },
    attackRange: 1.8,
    unitRadius: 0.4,
  });

  assert.ok(slot);
  assert.equal(slot.role, 'frontline');
  assert.ok(slot.distanceFromTarget <= 0.45 + 1.8 - 0.22 + 0.001);
  assert.ok(slot.lateralOffset < 0, 'stable ID sorting places the first infantry slot on the left side');
});

test('combat tactics: ranged units stay behind the target approach line while inside weapon range', () => {
  const members = [
    { id: 'archer-01', category: 'ranged' as const },
    { id: 'archer-02', category: 'ranged' as const },
    { id: 'inf-01', category: 'melee' as const },
  ];
  const slot = getFormationTacticalSlot({
    unitId: 'archer-02',
    members,
    category: 'ranged',
    groupOrigin: { x: 0, z: 0 },
    memberPosition: { x: 0, z: 0 },
    target: { x: 30, z: 0, radius: 0.5 },
    attackRange: 8,
    unitRadius: 0.4,
  });

  assert.ok(slot);
  assert.equal(slot.role, 'backline');
  assert.ok(slot.x < 30);
  assert.ok(slot.distanceFromTarget <= 8 + 0.5 - 0.22 + 0.001);
  assert.ok(slot.distanceFromTarget >= 5);
});

test('combat tactics: cavalry alternates across both flanks without stacking on the same point', () => {
  const members = Array.from({ length: 4 }, (_, index) => ({
    id: 'cav-' + (index + 1),
    category: 'cavalry' as const,
  }));
  const slots = members.map((member) =>
    getFormationTacticalSlot({
      unitId: member.id,
      members,
      category: 'cavalry',
      groupOrigin: { x: 0, z: 0 },
      memberPosition: { x: 0, z: 0 },
      target: { x: 20, z: 0, radius: 0.45 },
      attackRange: 2.4,
      unitRadius: 0.58,
    }),
  );

  assert.ok(slots.every(Boolean));
  assert.equal(slots[0]!.role, 'flank');
  assert.ok(slots[0]!.lateralOffset < 0);
  assert.ok(slots[1]!.lateralOffset > 0);
  assert.ok(slots[2]!.lateralOffset < 0);
  assert.ok(Math.abs(slots[2]!.lateralOffset) > Math.abs(slots[0]!.lateralOffset));
  assert.ok(new Set(slots.map((slot) => slot!.x.toFixed(2) + ':' + slot!.z.toFixed(2))).size > 2);
  assert.ok(slots.every((slot) => slot!.distanceFromTarget <= 2.4 + 0.45 - 0.22 + 0.001));
});

test('combat tactics: target motion refreshes slots only after the hysteresis threshold', () => {
  assert.equal(
    shouldRefreshFormationTacticalSlot('target-a', { x: 10, z: 10 }, 'target-a', 12, 10),
    false,
  );
  assert.equal(
    shouldRefreshFormationTacticalSlot('target-a', { x: 10, z: 10 }, 'target-a', 14, 10),
    true,
  );
  assert.equal(
    shouldRefreshFormationTacticalSlot('target-a', { x: 10, z: 10 }, 'target-b', 10, 10),
    true,
  );
});

test('combat tactics: squared slot-refresh threshold preserves exact and diagonal boundaries', () => {
  const anchor = { x: 0, z: 0 };
  assert.equal(shouldRefreshFormationTacticalSlot('target-a', anchor, 'target-a', 3.2499, 0), false);
  assert.equal(shouldRefreshFormationTacticalSlot('target-a', anchor, 'target-a', 3.25, 0), true);
  assert.equal(shouldRefreshFormationTacticalSlot('target-a', anchor, 'target-a', 3.2501, 0), true);

  // The square-root fallback keeps JavaScript Math.hypot's exact floating result.
  assert.equal(shouldRefreshFormationTacticalSlot('target-a', anchor, 'target-a', 1.95, 2.6, 3.25), true);
  assert.equal(shouldRefreshFormationTacticalSlot('target-a', anchor, 'target-a', 1.9501, 2.6, 3.25), true);
});

test('combat tactics: workers and non-member units never receive tactical combat slots', () => {
  const members = [{ id: 'worker-01', category: 'worker' as const }];
  assert.equal(
    getFormationTacticalSlot({
      unitId: 'worker-01',
      members,
      category: 'worker',
      groupOrigin: { x: 0, z: 0 },
      memberPosition: { x: 0, z: 0 },
      target: { x: 20, z: 0, radius: 0.5 },
      attackRange: 1,
      unitRadius: 0.32,
    }),
    null,
  );
});


test('combat tactics: mixed infantry and ranged squads compact the frontline into a shield wall', () => {
  const mixedMembers = [
    { id: 'inf-01', category: 'melee' as const },
    { id: 'inf-02', category: 'melee' as const },
    { id: 'archer-01', category: 'ranged' as const },
  ];
  const first = getFormationTacticalSlot({
    unitId: 'inf-01',
    members: mixedMembers,
    category: 'melee',
    groupOrigin: { x: 0, z: 0 },
    memberPosition: { x: 0, z: 0 },
    target: { x: 20, z: 0, radius: 0.45 },
    attackRange: 1.8,
    unitRadius: 0.4,
  });
  const second = getFormationTacticalSlot({
    unitId: 'inf-02',
    members: mixedMembers,
    category: 'melee',
    groupOrigin: { x: 0, z: 0 },
    memberPosition: { x: 0, z: 0 },
    target: { x: 20, z: 0, radius: 0.45 },
    attackRange: 1.8,
    unitRadius: 0.4,
  });
  assert.ok(first && second);
  assert.equal(first.shieldWall, true);
  assert.equal(second.shieldWall, true);
  assert.ok(Math.abs(first.lateralOffset - second.lateralOffset) <= 1.051);

  const unsupported = getFormationTacticalSlot({
    unitId: 'inf-01',
    members: mixedMembers.slice(0, 2),
    category: 'melee',
    groupOrigin: { x: 0, z: 0 },
    memberPosition: { x: 0, z: 0 },
    target: { x: 20, z: 0, radius: 0.45 },
    attackRange: 1.8,
    unitRadius: 0.4,
  });
  assert.equal(unsupported?.shieldWall, false, 'the compact shield wall is only formed to screen ranged allies');
});

test('AI cavalry: disengages only when wounded and locally outnumbered', () => {
  const base = {
    hp: 45,
    maxHp: 100,
    nearbyEnemyCount: 3,
    nearbyAllyCount: 1,
  };
  assert.equal(shouldAiCavalryDisengage(base), true);
  assert.equal(shouldAiCavalryDisengage({ ...base, nearbyEnemyCount: 1 }), false);
  assert.equal(shouldAiCavalryDisengage({ ...base, nearbyEnemyCount: 2, nearbyAllyCount: 2 }), false);
  assert.equal(shouldAiCavalryDisengage({ ...base, hp: 90 }), false);
  assert.equal(shouldAiCavalryDisengage({ ...base, personality: 'defensive' }), true);
  assert.equal(shouldAiCavalryDisengage({ ...base, personality: 'hard' }), false);
  assert.equal(shouldAiCavalryDisengage({ ...base, maxHp: 0 }), false);
});

test('combat tactics: shield-wall composition requires two melee screen units and ranged support', () => {
  assert.equal(hasFormationShieldWallComposition([]), false);
  assert.equal(hasFormationShieldWallComposition([
    { id: 'inf-01', category: 'melee' },
    { id: 'archer-01', category: 'ranged' },
  ]), false);
  assert.equal(hasFormationShieldWallComposition([
    { id: 'inf-01', category: 'melee' },
    { id: 'inf-02', category: 'melee' },
  ]), false);
  assert.equal(hasFormationShieldWallComposition([
    { id: 'inf-01', category: 'melee' },
    { id: 'inf-02', category: 'melee' },
    { id: 'archer-01', category: 'ranged' },
  ]), true);
  assert.equal(hasFormationShieldWallComposition([
    { id: 'cav-01', category: 'cavalry' },
    { id: 'inf-01', category: 'melee' },
    { id: 'archer-01', category: 'ranged' },
    { id: 'inf-02', category: 'melee' },
  ]), true);
});

test('combat tactics: invalid scalar target coordinates force a safe slot refresh', () => {
  assert.equal(
    shouldRefreshFormationTacticalSlot('target-a', { x: 10, z: 10 }, 'target-a', Number.NaN, 10),
    true,
  );
  assert.equal(
    shouldRefreshFormationTacticalSlot('target-a', { x: 10, z: 10 }, 'target-a', 10, Number.POSITIVE_INFINITY),
    true,
  );
  assert.equal(
    shouldRefreshFormationTacticalSlot('target-a', { x: Number.NaN, z: 10 }, 'target-a', 10, 10),
    true,
  );
  assert.equal(
    shouldRefreshFormationTacticalSlot('target-a', { x: 10, z: Number.POSITIVE_INFINITY }, 'target-a', 10, 10),
    true,
  );
  assert.equal(
    shouldRefreshFormationTacticalSlot('target-a', { x: 10, z: 10 }, 'target-a', 10, 10, -1),
    true,
  );
});

test('formation terrain flow: optional live start point avoids a route copy without changing detection', () => {
  const start = { x: 0, z: 0 };
  const route = [{ x: 8, z: 0 }, { x: 20, z: 0 }];
  const widthAt = (x: number) => (x >= 6 && x <= 14 ? 2 : 12);

  const copiedRoute = findNarrowPassageOnRoute([start, ...route], widthAt);
  const directRoute = findNarrowPassageOnRoute(route, widthAt, 3.25, start);
  assert.deepEqual(directRoute, copiedRoute);
});

test('formation terrain flow: precomputed member traffic scale matches the ID wrapper', () => {
  const passage = {
    x: 0,
    z: 0,
    directionX: 1,
    directionZ: 0,
    width: 1.8,
    halfLength: 3,
  };
  const members = [
    { id: 'front', x: 2, z: 0, stuckDuration: 0 },
    { id: 'middle', x: 0, z: 0, stuckDuration: 0 },
    { id: 'back', x: -2, z: 0, stuckDuration: 0 },
    { id: 'abandoned', x: 1, z: 0, stuckDuration: 5 },
    { id: 'outside', x: 1, z: 5, stuckDuration: 0 },
  ];

  for (const member of members) {
    assert.equal(
      getFormationNarrowPassageTrafficScaleForMember(member, members, passage),
      getFormationNarrowPassageTrafficScale(member.id, members, passage),
    );
  }
  assert.equal(
    getFormationNarrowPassageTrafficScaleForMember(members[3], members, passage),
    1,
  );
});

