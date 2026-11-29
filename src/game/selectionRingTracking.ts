export interface SelectionRingVisibility {
  visible: boolean;
}

/** Hide only rings shown by the previous selection pass, not every ring ever cached. */
export function hideActiveSelectionRings<T extends SelectionRingVisibility>(activeRings: T[]): void {
  for (const ring of activeRings) ring.visible = false;
  activeRings.length = 0;
}

/** Mark a current selection ring as visible and include it in the next cleanup pass. */
export function showAndTrackSelectionRing<T extends SelectionRingVisibility>(
  activeRings: T[],
  ring: T,
): void {
  ring.visible = true;
  activeRings.push(ring);
}
