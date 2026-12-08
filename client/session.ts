/** A damaged browser entry must not prevent starting or joining a town. */
export function readSavedSession(): { token: string } | undefined {
  try {
    const saved = JSON.parse(localStorage.getItem('indore-session') || 'null');
    if (saved && typeof saved.token === 'string' && saved.token.trim()) return saved;
  } catch { /* The title menu remains available when browser storage is unavailable. */ }
  return undefined;
}
