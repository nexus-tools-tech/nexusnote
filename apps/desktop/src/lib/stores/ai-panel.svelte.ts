/**
 * AI panel visibility store.
 */

const STORAGE_KEY = 'nexusnote-ai-panel-open';

function loadOpen(): boolean {
  try {
    const v = localStorage.getItem(STORAGE_KEY);
    if (v !== null) return v === 'true';
  } catch {
    // ignore
  }
  return true;
}

let aiPanelOpen = $state(loadOpen());

export function getAiPanelOpen(): boolean {
  return aiPanelOpen;
}

export function setAiPanelOpen(open: boolean): void {
  aiPanelOpen = open;
  try {
    localStorage.setItem(STORAGE_KEY, String(open));
  } catch {
    // ignore
  }
}

export function toggleAiPanel(): void {
  setAiPanelOpen(!aiPanelOpen);
}

export function openAiPanel(): void {
  setAiPanelOpen(true);
}

export function closeAiPanel(): void {
  setAiPanelOpen(false);
}
