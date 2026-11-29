import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import {
  createUnitBuffRingBatch,
  createUnitRoleMarkerBatch,
} from './proceduralGraphics';

test('role marker batches use distinct crest and siege geometries with dynamic instance matrices', () => {
  const crest = createUnitRoleMarkerBatch('crest', 12);
  const siege = createUnitRoleMarkerBatch('siege', 12);

  assert.equal(crest.name, 'unitRoleCrestBatch');
  assert.equal(siege.name, 'unitRoleSiegeBatch');
  assert.equal(crest.count, 0);
  assert.equal(siege.count, 0);
  assert.notEqual(crest.geometry, siege.geometry);
  assert.notEqual(crest.material, siege.material, 'Crest and siege role markers keep their faction-role colors.');
  assert.equal((crest.material as THREE.MeshBasicMaterial).color.getHex(), 0xfacc15);
  assert.equal((siege.material as THREE.MeshBasicMaterial).color.getHex(), 0xf97316);
  assert.equal((crest.material as THREE.Material).transparent, true);
  assert.equal((siege.material as THREE.Material).transparent, true);

  const matrix = new THREE.Matrix4().compose(
    new THREE.Vector3(2, 0.034, -3),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0.7, 0)),
    new THREE.Vector3(1.4, 1.4, 1.4),
  );
  crest.setMatrixAt(0, matrix);
  crest.count = 1;
  crest.instanceMatrix.needsUpdate = true;
  const actual = new THREE.Matrix4();
  crest.getMatrixAt(0, actual);
  assert.ok(actual.elements.every((value, index) => Math.abs(value - matrix.elements[index]) < 1e-6));
});

test('buff ring batch shares one transparent horizontal ring geometry', () => {
  const batch = createUnitBuffRingBatch(16);
  assert.equal(batch.name, 'unitBuffRingBatch');
  assert.equal(batch.count, 0);
  assert.equal((batch.material as THREE.Material).transparent, true);
  assert.equal(batch.frustumCulled, false);

  const position = batch.geometry.attributes.position;
  const normal = batch.geometry.attributes.normal;
  assert.ok(position.count > 0);
  assert.ok(normal.count > 0);
  const averageAbsY = Array.from({ length: normal.count }, (_, i) => Math.abs(normal.getY(i)))
    .reduce((sum, value) => sum + value, 0) / normal.count;
  assert.ok(averageAbsY > 0.99, 'Buff ring geometry must remain horizontal after its X rotation.');
});

test('role and buff batches respect the requested fixed instance capacity', () => {
  const crest = createUnitRoleMarkerBatch('crest', 7);
  const buff = createUnitBuffRingBatch(9);
  assert.equal(crest.instanceMatrix.count, 7);
  assert.equal(buff.instanceMatrix.count, 9);
});


import {
  createUnitDecorationInstanceSnapshot,
  updateUnitDecorationInstanceSnapshot,
  UNIT_DECORATION_SHADOW_MATRIX_DIRTY,
  UNIT_DECORATION_RING_MATRIX_DIRTY,
  UNIT_DECORATION_RING_COLOR_DIRTY,
} from './unitDecorationBatch';

const allDecorationFlags =
  UNIT_DECORATION_SHADOW_MATRIX_DIRTY |
  UNIT_DECORATION_RING_MATRIX_DIRTY |
  UNIT_DECORATION_RING_COLOR_DIRTY;

function updateDecorationSnapshot(
  snapshot: ReturnType<typeof createUnitDecorationInstanceSnapshot>,
  overrides: Partial<{
    shadowX: number; shadowY: number; shadowZ: number; shadowScale: number;
    ringY: number; ringScale: number; colorR: number; colorG: number; colorB: number;
  }> = {},
) {
  return updateUnitDecorationInstanceSnapshot(
    snapshot,
    overrides.shadowX ?? (Number.isFinite(snapshot.shadowX) ? snapshot.shadowX : 10),
    overrides.shadowY ?? (Number.isFinite(snapshot.shadowY) ? snapshot.shadowY : 0.05),
    overrides.shadowZ ?? (Number.isFinite(snapshot.shadowZ) ? snapshot.shadowZ : -4),
    overrides.shadowScale ?? (Number.isFinite(snapshot.shadowScale) ? snapshot.shadowScale : 1),
    overrides.ringY ?? (Number.isFinite(snapshot.ringY) ? snapshot.ringY : 0.12),
    overrides.ringScale ?? (Number.isFinite(snapshot.ringScale) ? snapshot.ringScale : 1.2),
    overrides.colorR ?? (Number.isFinite(snapshot.colorR) ? snapshot.colorR : 0.2),
    overrides.colorG ?? (Number.isFinite(snapshot.colorG) ? snapshot.colorG : 0.5),
    overrides.colorB ?? (Number.isFinite(snapshot.colorB) ? snapshot.colorB : 0.8),
  );
}

test('unit decoration cache: first write uploads both matrices and ring color', () => {
  const snapshot = createUnitDecorationInstanceSnapshot();
  assert.equal(updateDecorationSnapshot(snapshot), allDecorationFlags);
});

test('unit decoration cache: stationary units skip duplicate matrix and color uploads', () => {
  const snapshot = createUnitDecorationInstanceSnapshot();
  updateDecorationSnapshot(snapshot);
  assert.equal(updateDecorationSnapshot(snapshot), 0);
});

test('unit decoration cache: movement updates shadow and ring matrices but not faction color', () => {
  const snapshot = createUnitDecorationInstanceSnapshot();
  updateDecorationSnapshot(snapshot);
  assert.equal(
    updateDecorationSnapshot(snapshot, { shadowX: 11 }),
    UNIT_DECORATION_SHADOW_MATRIX_DIRTY | UNIT_DECORATION_RING_MATRIX_DIRTY,
  );
});

test('unit decoration cache: shadow height/scale and ring height/scale invalidate only their matrix', () => {
  const snapshot = createUnitDecorationInstanceSnapshot();
  updateDecorationSnapshot(snapshot);

  assert.equal(updateDecorationSnapshot(snapshot, { shadowY: 0.08 }), UNIT_DECORATION_SHADOW_MATRIX_DIRTY);
  assert.equal(updateDecorationSnapshot(snapshot, { ringY: 0.16 }), UNIT_DECORATION_RING_MATRIX_DIRTY);
  assert.equal(updateDecorationSnapshot(snapshot, { shadowScale: 0.9 }), UNIT_DECORATION_SHADOW_MATRIX_DIRTY);
  assert.equal(updateDecorationSnapshot(snapshot, { ringScale: 1.3 }), UNIT_DECORATION_RING_MATRIX_DIRTY);
});

test('unit decoration cache: faction ring color changes without rewriting matrices', () => {
  const snapshot = createUnitDecorationInstanceSnapshot();
  updateDecorationSnapshot(snapshot);
  assert.equal(updateDecorationSnapshot(snapshot, { colorR: 0.9 }), UNIT_DECORATION_RING_COLOR_DIRTY);
});


import {
  createUnitRoleMarkerTransformSnapshot,
  updateUnitRoleMarkerTransformSnapshot,
} from './unitDecorationBatch';

function makeTransform() {
  return {
    position: { x: 2, y: 0.034, z: -3 },
    quaternion: { x: 0, y: 0, z: 0, w: 1 },
    scale: { x: 1, y: 1, z: 1 },
  };
}

test('role marker transform cache: stationary composed transforms skip matrix refresh', () => {
  const snapshot = createUnitRoleMarkerTransformSnapshot();
  const root = makeTransform();
  const marker = makeTransform();
  marker.position.y = 0.034;
  assert.equal(updateUnitRoleMarkerTransformSnapshot(snapshot, root, marker), true);
  assert.equal(updateUnitRoleMarkerTransformSnapshot(snapshot, root, marker), false);
});

test('role marker transform cache: root movement, rotation and scale invalidate the matrix', () => {
  const snapshot = createUnitRoleMarkerTransformSnapshot();
  const root = makeTransform();
  const marker = makeTransform();
  updateUnitRoleMarkerTransformSnapshot(snapshot, root, marker);

  root.position.x += 1;
  assert.equal(updateUnitRoleMarkerTransformSnapshot(snapshot, root, marker), true);
  assert.equal(updateUnitRoleMarkerTransformSnapshot(snapshot, root, marker), false);

  root.quaternion.y = 0.3826834324;
  root.quaternion.w = 0.9238795325;
  assert.equal(updateUnitRoleMarkerTransformSnapshot(snapshot, root, marker), true);
  root.scale.x = 1.2;
  assert.equal(updateUnitRoleMarkerTransformSnapshot(snapshot, root, marker), true);
});

test('role marker transform cache: marker-local transform invalidates independently', () => {
  const snapshot = createUnitRoleMarkerTransformSnapshot();
  const root = makeTransform();
  const marker = makeTransform();
  updateUnitRoleMarkerTransformSnapshot(snapshot, root, marker);

  marker.position.y += 0.01;
  assert.equal(updateUnitRoleMarkerTransformSnapshot(snapshot, root, marker), true);
  marker.quaternion.z = 0.2;
  assert.equal(updateUnitRoleMarkerTransformSnapshot(snapshot, root, marker), true);
  marker.scale.z = 1.1;
  assert.equal(updateUnitRoleMarkerTransformSnapshot(snapshot, root, marker), true);
  assert.equal(updateUnitRoleMarkerTransformSnapshot(snapshot, root, marker), false);
});


import {
  createUnitVisualChildTransformSnapshot,
  updateUnitVisualChildTransformSnapshot,
  updateUnitVisualChildWorldMatrix,
} from './unitDecorationBatch';

test('buff ring transform cache: stationary instances skip duplicate world-matrix uploads', () => {
  const snapshot = createUnitVisualChildTransformSnapshot();
  const root = makeTransform();
  const buffRing = makeTransform();
  buffRing.position.y = 0.04;
  buffRing.scale.x = 0.9;
  buffRing.scale.y = 0.9;
  buffRing.scale.z = 0.9;

  assert.equal(updateUnitVisualChildTransformSnapshot(snapshot, root, buffRing), true);
  assert.equal(updateUnitVisualChildTransformSnapshot(snapshot, root, buffRing), false);
});

test('buff ring transform cache: unit movement and temporary ring changes invalidate the matrix', () => {
  const snapshot = createUnitVisualChildTransformSnapshot();
  const root = makeTransform();
  const buffRing = makeTransform();
  updateUnitVisualChildTransformSnapshot(snapshot, root, buffRing);

  root.position.z += 2;
  assert.equal(updateUnitVisualChildTransformSnapshot(snapshot, root, buffRing), true);
  assert.equal(updateUnitVisualChildTransformSnapshot(snapshot, root, buffRing), false);

  buffRing.scale.x = 1.1;
  assert.equal(updateUnitVisualChildTransformSnapshot(snapshot, root, buffRing), true);
  buffRing.position.y = 0.06;
  assert.equal(updateUnitVisualChildTransformSnapshot(snapshot, root, buffRing), true);
});


test('unit visual world-matrix sync updates only the requested child, not the full rig', () => {
  const root = new THREE.Group();
  const marker = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial());
  const unrelatedChild = new THREE.Group();
  const unrelatedGrandchild = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial());
  unrelatedChild.add(unrelatedGrandchild);
  root.add(marker, unrelatedChild);

  root.position.set(4, 0.5, -2);
  root.rotation.y = 0.7;
  root.scale.set(1.2, 1.1, 0.9);
  marker.position.set(0.1, 0.034, 0.05);
  marker.rotation.x = 0.2;
  marker.scale.set(0.9, 0.9, 0.9);

  // Capture the untouched sibling's prior world matrix to prove it is not visited.
  const siblingBefore = unrelatedChild.matrixWorld.clone();
  updateUnitVisualChildWorldMatrix(root, marker);

  const optimizedMatrix = marker.matrixWorld.clone();
  const fullUpdateRoot = root.clone(true);
  fullUpdateRoot.updateMatrixWorld(true);
  const referenceMarker = fullUpdateRoot.children[0];
  assert.ok(referenceMarker instanceof THREE.Mesh);
  assert.ok(
    optimizedMatrix.elements.every(
      (value, index) => Math.abs(value - referenceMarker.matrixWorld.elements[index]) < 1e-6,
    ),
    'the optimized marker matrix must match a full hierarchy update',
  );
  assert.deepEqual(unrelatedChild.matrixWorld.elements, siblingBefore.elements);
  assert.deepEqual(unrelatedGrandchild.matrixWorld.elements, new THREE.Matrix4().elements);
});

test('unit visual world-matrix sync can reuse an already refreshed root', () => {
  const root = new THREE.Group();
  const marker = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial());
  root.add(marker);
  root.position.set(-3, 0.2, 7);
  root.rotation.y = -0.4;
  root.updateWorldMatrix(true, false);

  marker.position.y = 0.034;
  updateUnitVisualChildWorldMatrix(root, marker, true);

  const expected = new THREE.Matrix4().compose(
    new THREE.Vector3(-3, 0.2, 7),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(0, -0.4, 0)),
    new THREE.Vector3(1, 1, 1),
  ).multiply(new THREE.Matrix4().compose(
    new THREE.Vector3(0, 0.034, 0),
    new THREE.Quaternion(),
    new THREE.Vector3(1, 1, 1),
  ));
  assert.ok(
    marker.matrixWorld.elements.every((value, index) => Math.abs(value - expected.elements[index]) < 1e-6),
  );
});
