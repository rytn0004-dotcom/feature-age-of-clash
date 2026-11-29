import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { disposeUnitVisualResources } from './proceduralGraphics';

test('unit visual cleanup disposes owned geometry, materials and badge texture exactly once', () => {
  const root = new THREE.Group();
  const ownedGeometry = new THREE.BoxGeometry(1, 1, 1);
  const sharedGeometry = new THREE.SphereGeometry(1, 8, 6);
  const ownedMaterial = new THREE.MeshStandardMaterial({ color: 0x334455 });
  const sharedMaterial = new THREE.MeshBasicMaterial({ color: 0x667788 });
  const badgeTexture = new THREE.Texture();
  const badgeMaterial = new THREE.SpriteMaterial({ map: badgeTexture });
  const badge = new THREE.Sprite(badgeMaterial);
  const events = { ownedGeometry: 0, sharedGeometry: 0, ownedMaterial: 0, sharedMaterial: 0, badgeTexture: 0, badgeMaterial: 0 };

  ownedGeometry.addEventListener('dispose', () => events.ownedGeometry++);
  sharedGeometry.addEventListener('dispose', () => events.sharedGeometry++);
  ownedMaterial.addEventListener('dispose', () => events.ownedMaterial++);
  sharedMaterial.addEventListener('dispose', () => events.sharedMaterial++);
  badgeTexture.addEventListener('dispose', () => events.badgeTexture++);
  badgeMaterial.addEventListener('dispose', () => events.badgeMaterial++);

  root.add(new THREE.Mesh(ownedGeometry, ownedMaterial));
  root.add(new THREE.Mesh(sharedGeometry, sharedMaterial));
  root.add(badge);
  root.userData.unitBadge = badge;
  root.userData.unitOwnedVisualGeometries = [ownedGeometry];
  root.userData.unitOwnedVisualMaterials = [ownedMaterial, badgeMaterial];

  // Shared art caches are deliberately absent from the owned-resource lists.
  disposeUnitVisualResources(root);
  assert.deepEqual(events, {
    ownedGeometry: 1,
    sharedGeometry: 0,
    ownedMaterial: 1,
    sharedMaterial: 0,
    badgeTexture: 1,
    badgeMaterial: 1,
  });
  assert.equal(root.userData.unitOwnedVisualGeometries, undefined);
  assert.equal(root.userData.unitOwnedVisualMaterials, undefined);
  assert.equal(root.userData.unitVisualResourcesDisposed, true);

  disposeUnitVisualResources(root);
  assert.deepEqual(events, {
    ownedGeometry: 1,
    sharedGeometry: 0,
    ownedMaterial: 1,
    sharedMaterial: 0,
    badgeTexture: 1,
    badgeMaterial: 1,
  });
});

test('unit visual cleanup safely handles meshes with no tracked resources', () => {
  const root = new THREE.Group();
  assert.doesNotThrow(() => disposeUnitVisualResources(root));
  assert.equal(root.userData.unitVisualResourcesDisposed, true);
});
