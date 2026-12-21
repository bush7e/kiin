'use client';

import { useEffect, useState } from 'react';

/**
 * useState that survives leaving the page and coming back in the same tab (user, 18 ธ.ค. 2569: "จำข้อมูล"):
 * open a person / request from page 3 of a list, press back, and you are on page 3 with the same search and filters.
 * Kept in sessionStorage (gone when the tab closes, cleared at logout). Only page numbers, search words and filter choices go here.
 */
export function useRemembered<T extends object>(key: string, initial: T) {
  const storageKey = `svp:list:${key}`;
  const [value, setValue] = useState<T>(() => {
    if (typeof window === 'undefined') return initial;
    try {
      const raw = sessionStorage.getItem(storageKey);
      return raw ? { ...initial, ...JSON.parse(raw) } as T : initial;
    } catch {
      return initial;
    }
  });
  useEffect(() => {
    try {
      sessionStorage.setItem(storageKey, JSON.stringify(value));
    } catch {
      /* storage full or blocked — just do not remember */
    }
  }, [storageKey, value]);
  return [value, setValue] as const;
}

/** Forget every remembered list (called at logout so the next person on this PC starts clean). */
export function forgetLists() {
  try {
    for (const k of Object.keys(sessionStorage)) if (k.startsWith('svp:list:')) sessionStorage.removeItem(k);
  } catch {
    /* ignore */
  }
}
