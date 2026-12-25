"use client";

import type { GeneratedNode, Insight, Mistake } from "./types";

const KEY = "same-mistake/v1";

interface Snapshot {
  mistakes: Mistake[];
  insights: Insight[];
  generatedNodes: GeneratedNode[];
}

const EMPTY: Snapshot = { mistakes: [], insights: [], generatedNodes: [] };

export function load(): Snapshot {
  if (typeof window === "undefined") return EMPTY;
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return EMPTY;
    const parsed = JSON.parse(raw) as Snapshot;
    return {
      mistakes: Array.isArray(parsed.mistakes) ? parsed.mistakes : [],
      insights: Array.isArray(parsed.insights) ? parsed.insights : [],
      generatedNodes: Array.isArray(parsed.generatedNodes) ? parsed.generatedNodes : [],
    };
  } catch {
    return EMPTY;
  }
}

export function save(snapshot: Snapshot): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(KEY, JSON.stringify(snapshot));
}

export function newId(): string {
  return Math.random().toString(36).slice(2, 10);
}
