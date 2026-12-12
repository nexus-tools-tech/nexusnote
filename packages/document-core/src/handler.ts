import type { Component } from 'svelte';
import type { DocumentKind } from './kinds.js';
import type { TabState } from './tab.js';

export interface OutlineItem {
  id: string;
  title: string;
  level: number;
  page?: number;
}

export interface StatusBarInfo {
  left?: string;
  right?: string;
}

export interface DocumentHandler {
  id: string;
  match(kind: DocumentKind): boolean;
  editable: boolean;
  ViewerComponent: Component<{ tab: TabState }>;
  getOutline?(tab: TabState): OutlineItem[];
  getStatusBar?(tab: TabState): StatusBarInfo;
  onActivate?(tab: TabState): void;
  onDeactivate?(tab: TabState): void;
}
