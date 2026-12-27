// Is there a saved copy of this match that holds everything logged so far?
// exportedAt: when the data in the last saved file was gathered.
// changedAt: when anything in the match (event, note, flag, team) last changed.
export function isBackedUp(meta) {
  return Boolean(meta?.exportedAt) && meta.exportedAt >= (meta.changedAt ?? 0);
}
