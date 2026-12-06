export interface BadgeSpritePresentationCache<TTexture extends object = object> {
  texture: TTexture;
  textureImage: unknown;
  textureVersion: number;
  scaleY: number;
  title: string;
  icon: string;
  valueText: string;
  ratio: number;
  isEnemy: boolean;
  isResource: boolean;
  actionText: string | undefined;
  isUnderAttack: boolean;
  showHealthBar: boolean;
}

export interface BadgeSpritePresentationValues {
  title: string;
  icon: string;
  valueText: string;
  ratio: number;
  isEnemy: boolean;
  isResource: boolean;
  actionText: string | undefined;
  isUnderAttack: boolean;
  showHealthBar: boolean;
}

export interface BadgeSpriteCanvasRedrawPlan {
  /** The static badge presentation or canvas layout changed, so redraw every layer. */
  full: boolean;
  /** Refresh the upper-right HP/value label. */
  value: boolean;
  /** Refresh the action/status pill. */
  action: boolean;
  /** Refresh the health bar. */
  health: boolean;
}

/**
 * Keep the cached background/name raster intact when only live badge values change.
 * Presence/layout and static identity changes still request a full redraw.
 */
export function getBadgeSpriteCanvasRedrawPlan<TTexture extends object>(
  previous: BadgeSpritePresentationCache<TTexture> | undefined,
  next: BadgeSpritePresentationValues,
): BadgeSpriteCanvasRedrawPlan {
  if (!previous) return { full: true, value: true, action: true, health: true };

  const nextHeight = next.showHealthBar ? 80 : next.actionText ? 58 : 36;
  const previousHeight = previous.showHealthBar ? 80 : previous.actionText ? 58 : 36;
  const full =
    previousHeight !== nextHeight ||
    !!previous.actionText !== !!next.actionText ||
    previous.title !== next.title ||
    previous.icon !== next.icon ||
    previous.isEnemy !== next.isEnemy ||
    previous.isResource !== next.isResource ||
    previous.isUnderAttack !== next.isUnderAttack ||
    previous.showHealthBar !== next.showHealthBar;

  if (full) return { full: true, value: true, action: true, health: true };
  return {
    full: false,
    value: previous.valueText !== next.valueText,
    action: previous.actionText !== next.actionText,
    health: next.showHealthBar && !Object.is(previous.ratio, next.ratio),
  };
}

/**
 * Exact presentation identity lets repeated building/resource badge updates
 * skip Canvas2D work and CanvasTexture uploads when nothing visible changed.
 * Object.is keeps stable NaN inputs from forcing an endless redraw loop.
 */
export function isBadgeSpritePresentationCacheCurrent<TTexture extends object>(
  cache: BadgeSpritePresentationCache<TTexture> | undefined,
  texture: TTexture,
  textureImage: unknown,
  textureVersion: number,
  scaleY: number,
  title: string,
  icon: string,
  valueText: string,
  ratio: number,
  isEnemy: boolean,
  isResource: boolean,
  actionText: string | undefined,
  isUnderAttack: boolean,
  showHealthBar: boolean,
): cache is BadgeSpritePresentationCache<TTexture> {
  return !!cache &&
    cache.texture === texture &&
    Object.is(cache.textureImage, textureImage) &&
    cache.textureVersion === textureVersion &&
    Object.is(cache.scaleY, scaleY) &&
    cache.title === title &&
    cache.icon === icon &&
    cache.valueText === valueText &&
    Object.is(cache.ratio, ratio) &&
    cache.isEnemy === isEnemy &&
    cache.isResource === isResource &&
    cache.actionText === actionText &&
    cache.isUnderAttack === isUnderAttack &&
    cache.showHealthBar === showHealthBar;
}

/** Mutates one per-sprite cache record; only first use allocates the record. */
export function updateBadgeSpritePresentationCache<TTexture extends object>(
  cache: BadgeSpritePresentationCache<TTexture> | undefined,
  texture: TTexture,
  textureImage: unknown,
  textureVersion: number,
  scaleY: number,
  title: string,
  icon: string,
  valueText: string,
  ratio: number,
  isEnemy: boolean,
  isResource: boolean,
  actionText: string | undefined,
  isUnderAttack: boolean,
  showHealthBar: boolean,
): BadgeSpritePresentationCache<TTexture> {
  const next = cache ?? {
    texture,
    textureImage,
    textureVersion,
    scaleY,
    title,
    icon,
    valueText,
    ratio,
    isEnemy,
    isResource,
    actionText,
    isUnderAttack,
    showHealthBar,
  };
  next.texture = texture;
  next.textureImage = textureImage;
  next.textureVersion = textureVersion;
  next.scaleY = scaleY;
  next.title = title;
  next.icon = icon;
  next.valueText = valueText;
  next.ratio = ratio;
  next.isEnemy = isEnemy;
  next.isResource = isResource;
  next.actionText = actionText;
  next.isUnderAttack = isUnderAttack;
  next.showHealthBar = showHealthBar;
  return next;
}
