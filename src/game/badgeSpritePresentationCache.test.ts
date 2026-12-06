import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getBadgeSpriteCanvasRedrawPlan,
  isBadgeSpritePresentationCacheCurrent,
  updateBadgeSpritePresentationCache,
} from './badgeSpritePresentationCache';

const createCache = () => {
  const texture = {};
  const image = {};
  return updateBadgeSpritePresentationCache(
    undefined,
    texture,
    image,
    3,
    1.05,
    'Knight',
    '🐎',
    '100/120',
    0.83,
    false,
    false,
    '⚔️ 交戰中',
    false,
    true,
  );
};

test('identical badge presentation and texture identity can skip redundant redraws', () => {
  const cache = createCache();
  assert.equal(isBadgeSpritePresentationCacheCurrent(
    cache,
    cache.texture,
    cache.textureImage,
    cache.textureVersion,
    cache.scaleY,
    cache.title,
    cache.icon,
    cache.valueText,
    cache.ratio,
    cache.isEnemy,
    cache.isResource,
    cache.actionText,
    cache.isUnderAttack,
    cache.showHealthBar,
  ), true);
});

test('every visible badge input invalidates the cached presentation', () => {
  const cache = createCache();
  const values: Array<[string, unknown]> = [
    ['texture', {}],
    ['textureImage', {}],
    ['textureVersion', cache.textureVersion + 1],
    ['scaleY', cache.scaleY + 0.1],
    ['title', 'Champion'],
    ['icon', '⚔️'],
    ['valueText', '99/120'],
    ['ratio', cache.ratio - 0.01],
    ['isEnemy', true],
    ['isResource', true],
    ['actionText', '💤 待命中'],
    ['isUnderAttack', true],
    ['showHealthBar', false],
  ];

  for (const [field, value] of values) {
    const candidate = { ...cache, [field]: value };
    assert.equal(isBadgeSpritePresentationCacheCurrent(
      candidate,
      cache.texture,
      cache.textureImage,
      cache.textureVersion,
      cache.scaleY,
      cache.title,
      cache.icon,
      cache.valueText,
      cache.ratio,
      cache.isEnemy,
      cache.isResource,
      cache.actionText,
      cache.isUnderAttack,
      cache.showHealthBar,
    ), false, field + ' must invalidate the cached badge');
  }
});

test('texture replacement, texture image replacement, and upload version invalidate the cache', () => {
  const cache = createCache();
  assert.equal(isBadgeSpritePresentationCacheCurrent(
    cache, {}, cache.textureImage, cache.textureVersion,
    cache.scaleY, cache.title, cache.icon, cache.valueText, cache.ratio,
    cache.isEnemy, cache.isResource, cache.actionText, cache.isUnderAttack, cache.showHealthBar,
  ), false);
  assert.equal(isBadgeSpritePresentationCacheCurrent(
    cache, cache.texture, {}, cache.textureVersion,
    cache.scaleY, cache.title, cache.icon, cache.valueText, cache.ratio,
    cache.isEnemy, cache.isResource, cache.actionText, cache.isUnderAttack, cache.showHealthBar,
  ), false);
  assert.equal(isBadgeSpritePresentationCacheCurrent(
    cache, cache.texture, cache.textureImage, cache.textureVersion + 1,
    cache.scaleY, cache.title, cache.icon, cache.valueText, cache.ratio,
    cache.isEnemy, cache.isResource, cache.actionText, cache.isUnderAttack, cache.showHealthBar,
  ), false);
});

test('cache updates reuse the same record and Object.is stabilizes NaN ratios', () => {
  const cache = createCache();
  const nextTextureVersion = cache.textureVersion + 1;
  const updated = updateBadgeSpritePresentationCache(
    cache,
    cache.texture,
    cache.textureImage,
    nextTextureVersion,
    cache.scaleY,
    cache.title,
    cache.icon,
    cache.valueText,
    Number.NaN,
    cache.isEnemy,
    cache.isResource,
    cache.actionText,
    cache.isUnderAttack,
    cache.showHealthBar,
  );
  assert.equal(updated, cache);
  assert.equal(isBadgeSpritePresentationCacheCurrent(
    updated,
    cache.texture,
    cache.textureImage,
    nextTextureVersion,
    cache.scaleY,
    cache.title,
    cache.icon,
    cache.valueText,
    Number.NaN,
    cache.isEnemy,
    cache.isResource,
    cache.actionText,
    cache.isUnderAttack,
    cache.showHealthBar,
  ), true);
});


test('badge canvas redraws only the dynamic regions when live values change', () => {
  const cache = createCache();
  const plan = getBadgeSpriteCanvasRedrawPlan(cache, {
    title: cache.title,
    icon: cache.icon,
    valueText: '98/120',
    ratio: 0.81,
    isEnemy: cache.isEnemy,
    isResource: cache.isResource,
    actionText: '👣 行軍移動中',
    isUnderAttack: cache.isUnderAttack,
    showHealthBar: cache.showHealthBar,
  });

  assert.deepEqual(plan, {
    full: false,
    value: true,
    action: true,
    health: true,
  });
});

test('badge canvas skips invisible health-ratio changes when the health bar is hidden', () => {
  const cache = updateBadgeSpritePresentationCache(
    undefined, {}, {}, 1, 1.05, 'Knight', '🐎', '', 1,
    false, false, '👣 行軍移動中', false, false,
  );
  const plan = getBadgeSpriteCanvasRedrawPlan(cache, {
    title: cache.title,
    icon: cache.icon,
    valueText: cache.valueText,
    ratio: 0.98,
    isEnemy: cache.isEnemy,
    isResource: cache.isResource,
    actionText: cache.actionText,
    isUnderAttack: cache.isUnderAttack,
    showHealthBar: cache.showHealthBar,
  });

  assert.deepEqual(plan, {
    full: false,
    value: false,
    action: false,
    health: false,
  });
});

test('badge canvas falls back to a full redraw when static identity or layout changes', () => {
  const cache = createCache();
  const staticChanges = [
    { title: 'Champion' },
    { icon: '⚔️' },
    { isEnemy: true },
    { isResource: true },
    { isUnderAttack: true },
    { showHealthBar: false },
    { actionText: undefined },
  ];

  for (const change of staticChanges) {
    const plan = getBadgeSpriteCanvasRedrawPlan(cache, {
      title: cache.title,
      icon: cache.icon,
      valueText: cache.valueText,
      ratio: cache.ratio,
      isEnemy: cache.isEnemy,
      isResource: cache.isResource,
      actionText: cache.actionText,
      isUnderAttack: cache.isUnderAttack,
      showHealthBar: cache.showHealthBar,
      ...change,
    });
    assert.equal(plan.full, true, JSON.stringify(change));
  }
});
