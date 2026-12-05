import assert from 'node:assert/strict';
import test from 'node:test';
import {
  syncDyingUnitMeshRootTransform,
  syncUnitMeshRootTransform,
  type UnitMeshRootTarget,
} from './unitFramePresentation';

function createMesh(): UnitMeshRootTarget {
  return {
    position: {
      x: 1,
      y: 0,
      z: 2,
      set(x: number, y: number, z: number) {
        this.x = x;
        this.y = y;
        this.z = z;
      },
    },
    visible: true,
    userData: { unitAnimationAccumulator: 0.03 },
  };
}

test('moving unit root transform is deferred until the final simulation substep', () => {
  const mesh = createMesh();
  const unit = { x: 8, z: 9 };
  assert.equal(syncUnitMeshRootTransform(mesh, unit, false), false);
  assert.deepEqual(mesh.position, { x: 1, y: 0, z: 2, set: mesh.position.set });
  assert.equal(mesh.visible, true);

  assert.equal(syncUnitMeshRootTransform(mesh, unit, true), true);
  assert.deepEqual([mesh.position.x, mesh.position.y, mesh.position.z], [8, 0, 9]);
  assert.equal(mesh.visible, true);
});

test('garrison hides only at the frame boundary and never accumulates animation time', () => {
  const mesh = createMesh();
  const unit = { x: 8, z: 9, garrisonedInBuildingId: 'barracks-1' };
  assert.equal(syncUnitMeshRootTransform(mesh, unit, false), false);
  assert.equal(mesh.visible, true);
  assert.equal(mesh.userData.unitAnimationAccumulator, 0);

  assert.equal(syncUnitMeshRootTransform(mesh, unit, true), true);
  assert.equal(mesh.visible, false);
  assert.equal(mesh.userData.unitAnimationAccumulator, 0);
});

test('un-garrisoned mesh becomes visible and snaps to its latest position at the frame boundary', () => {
  const mesh = createMesh();
  mesh.visible = false;
  const unit = { x: 12, z: -4 };
  assert.equal(syncUnitMeshRootTransform(mesh, unit, false), false);
  assert.equal(mesh.visible, false);
  assert.equal(syncUnitMeshRootTransform(mesh, unit, true), true);
  assert.equal(mesh.visible, true);
  assert.deepEqual([mesh.position.x, mesh.position.y, mesh.position.z], [12, 0, -4]);
});

test('a unit killed on a non-final substep places its dying effect at its real death position', () => {
  const mesh = createMesh();
  syncDyingUnitMeshRootTransform(mesh, 17, -6);
  assert.deepEqual([mesh.position.x, mesh.position.y, mesh.position.z], [17, 0, -6]);
});
