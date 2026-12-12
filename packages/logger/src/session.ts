/**
 * Frontend log session id — shared by core and UserJournal without circular imports.
 */

let _sessionId = `s-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

export function getJournalSessionId(): string {
  return _sessionId;
}

/** Reset session id (tests only). */
export function _resetSessionIdForTests(): void {
  _sessionId = `s-test-${Math.random().toString(36).slice(2, 8)}`;
}
