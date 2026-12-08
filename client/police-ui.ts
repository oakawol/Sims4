/** Saved values must never create invalid repeat counts in HUD or world labels. */
export function wantedLevel(value:unknown):number {
  return typeof value==='number'&&Number.isFinite(value)?Math.max(0,Math.min(5,Math.floor(value))):0;
}
