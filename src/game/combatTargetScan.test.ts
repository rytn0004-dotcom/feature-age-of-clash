import test from 'node:test';
import assert from 'node:assert/strict';
import {
  COMBAT_TARGET_SCAN_INTERVAL_SECONDS,
  COMBAT_RETARGET_SCAN_INTERVAL_SECONDS,
  getInitialCombatRetargetPhaseSeconds,
  consumeCombatTargetScanCooldown,
  type CombatTargetScanState,
} from './combatTargetScan';

test('smart retarget phases are deterministic and distributed within the original 0.85s interval', () => {
  const ids = Array.from({ length: 96 }, (_, index) => 'retarget-unit-' + index);
  const phases = ids.map((id) => getInitialCombatRetargetPhaseSeconds(id));
  const repeated = ids.map((id) => getInitialCombatRetargetPhaseSeconds(id));

  assert.deepEqual(phases, repeated, 'the same unit ID must always receive the same initial phase');
  assert.ok(phases.every((phase) =>
    Number.isFinite(phase) &&
    phase >= 0 &&
    phase < COMBAT_RETARGET_SCAN_INTERVAL_SECONDS
  ));
  assert.ok(
    Math.max(...phases) - Math.min(...phases) > COMBAT_RETARGET_SCAN_INTERVAL_SECONDS * 0.9,
    'a large army should cover nearly the full retarget interval',
  );
  assert.ok(
    new Set(phases).size > 90,
    'unit IDs should not collapse into a small number of synchronized retarget buckets',
  );
});

test('nearby target scans run immediately or after a stable initial phase', () => {
  const unit: CombatTargetScanState = { id: 'unit_alpha' };
  const first = consumeCombatTargetScanCooldown(unit, 0.01);

  assert.equal(typeof first, 'boolean');
  assert.ok(
    unit.combatTargetScanCooldown! >= 0 &&
      unit.combatTargetScanCooldown! <= COMBAT_TARGET_SCAN_INTERVAL_SECONDS,
  );
  const repeated: CombatTargetScanState = { id: 'unit_alpha' };
  assert.equal(consumeCombatTargetScanCooldown(repeated, 0.01), first);
  assert.equal(repeated.combatTargetScanCooldown, unit.combatTargetScanCooldown);
});

test('nearby target scans respect a stable per-unit cadence', () => {
  const unit: CombatTargetScanState = { id: 'unit_cadence' };
  assert.equal(consumeCombatTargetScanCooldown(unit, 1), true);

  const interval = unit.combatTargetScanCooldown!;
  assert.ok(interval >= 0.12 && interval <= COMBAT_TARGET_SCAN_INTERVAL_SECONDS);
  assert.equal(consumeCombatTargetScanCooldown(unit, 0.05), false);
  assert.ok(Math.abs(unit.combatTargetScanCooldown! - (interval - 0.05)) < 1e-9);
  assert.equal(consumeCombatTargetScanCooldown(unit, interval - 0.05), true);
  assert.equal(unit.combatTargetScanCooldown, interval);
});

test('initial phases and recurring intervals are deterministic for each unit ID', () => {
  const ids = ['unit_a', 'unit_b', 'unit_c', 'unit_d', 'unit_e', 'unit_f'];
  const createSchedule = () => ids.map((id) => {
    const unit: CombatTargetScanState = { id };
    consumeCombatTargetScanCooldown(unit, 0);
    const initial = unit.combatTargetScanCooldown!;
    consumeCombatTargetScanCooldown(unit, 1);
    return [initial, unit.combatTargetScanCooldown!];
  });

  assert.deepEqual(createSchedule(), createSchedule());
  const schedules = createSchedule();
  assert.ok(schedules.every(([phase, interval]) =>
    phase >= 0 &&
    phase <= COMBAT_TARGET_SCAN_INTERVAL_SECONDS &&
    interval >= 0.12 &&
    interval <= COMBAT_TARGET_SCAN_INTERVAL_SECONDS
  ));
});

test('invalid delta times cannot poison the scan timer', () => {
  const unit: CombatTargetScanState = {
    id: 'unit_nan',
    combatTargetScanCooldown: 0.05,
  };

  assert.equal(consumeCombatTargetScanCooldown(unit, Number.NaN), false);
  assert.equal(unit.combatTargetScanCooldown, 0.05);
  assert.equal(consumeCombatTargetScanCooldown(unit, -1), false);
  assert.equal(unit.combatTargetScanCooldown, 0.05);
});


test('nearby target scan caches the deterministic interval for recurring updates', () => {
  const unit: CombatTargetScanState = { id: 'unit_cached_schedule' };

  assert.equal(consumeCombatTargetScanCooldown(unit, 1), true);
  const cachedInterval = unit.combatTargetScanIntervalSeconds;
  assert.ok(Number.isFinite(cachedInterval));
  assert.equal(unit.combatTargetScanCooldown, cachedInterval);

  assert.equal(consumeCombatTargetScanCooldown(unit, cachedInterval!), true);
  assert.equal(unit.combatTargetScanIntervalSeconds, cachedInterval);
  assert.equal(unit.combatTargetScanCooldown, cachedInterval);
});


test('nearby target scan cached fast path matches the reference countdown at boundaries', () => {
  const interval = 0.16;
  const cases = [
    { cooldown: interval, dt: 0 },
    { cooldown: interval, dt: interval / 2 },
    { cooldown: interval / 2, dt: interval / 2 },
    { cooldown: 0, dt: 0 },
    { cooldown: -0.01, dt: 0 },
    { cooldown: interval / 2, dt: interval },
    { cooldown: interval, dt: interval * 2 },
  ];

  for (const [index, entry] of cases.entries()) {
    const actual: CombatTargetScanState = {
      id: 'fast-path-' + index,
      combatTargetScanCooldown: entry.cooldown,
      combatTargetScanIntervalSeconds: interval,
    };
    const expected: CombatTargetScanState = { ...actual };

    const actualReady = consumeCombatTargetScanCooldown(actual, entry.dt);
    const safeDt = Number.isFinite(entry.dt) ? Math.max(0, entry.dt) : 0;
    const currentCooldown = Math.max(0, expected.combatTargetScanCooldown!);
    const remaining = Math.max(0, currentCooldown - safeDt);
    let expectedReady = false;
    if (remaining > 0) {
      expected.combatTargetScanCooldown = remaining;
    } else {
      expected.combatTargetScanCooldown = interval;
      expectedReady = true;
    }

    assert.equal(actualReady, expectedReady, 'readiness should match case ' + index);
    assert.equal(
      actual.combatTargetScanCooldown,
      expected.combatTargetScanCooldown,
      'countdown should match case ' + index,
    );
    assert.equal(actual.combatTargetScanIntervalSeconds, interval);
  }
});

test('sequential runtime unit IDs distribute 400 smart-retarget scans across the full interval', () => {
  const ids = Array.from({ length: 400 }, (_, index) => 'unit_' + index);
  const phases = ids.map((id) => getInitialCombatRetargetPhaseSeconds(id));
  const bins = Array.from({ length: 10 }, () => 0);

  for (const phase of phases) {
    assert.ok(
      Number.isFinite(phase) &&
      phase >= 0 &&
      phase < COMBAT_RETARGET_SCAN_INTERVAL_SECONDS,
      'every unit must receive a valid phase inside the unchanged interval',
    );
    const bin = Math.min(
      bins.length - 1,
      Math.floor((phase / COMBAT_RETARGET_SCAN_INTERVAL_SECONDS) * bins.length),
    );
    bins[bin]++;
  }

  assert.equal(new Set(phases).size, 400, 'sequential IDs must not share a scan phase');
  assert.ok(bins.every((count) => count >= 20 && count <= 60),
    '400 sequential IDs should be spread across all ten phase bands: ' + bins.join(','));
  const ordered = [...phases].sort((a, b) => a - b);
  let maximumGap = ordered[0] - 0;
  for (let index = 1; index < ordered.length; index++) {
    maximumGap = Math.max(maximumGap, ordered[index] - ordered[index - 1]);
  }
  maximumGap = Math.max(maximumGap, COMBAT_RETARGET_SCAN_INTERVAL_SECONDS - ordered[ordered.length - 1]);
  assert.ok(
    maximumGap < COMBAT_RETARGET_SCAN_INTERVAL_SECONDS * 0.05,
    'no part of the retarget interval should become a large synchronized gap',
  );
});
