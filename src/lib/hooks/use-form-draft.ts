"use client";

import { useCallback, useEffect, useState } from "react";

/**
 * Persists in-progress "create" form data in localStorage so refreshing or navigating
 * back does not lose unsaved inputs.
 */
export function useFormDraft<T extends Record<string, any>>(
  storageKey: string,
  enabled: boolean
) {
  const [hasSavedDraft, setHasSavedDraft] = useState(false);

  const readDraft = useCallback((): T | null => {
    if (!enabled || typeof window === "undefined") return null;
    try {
      const raw = window.localStorage.getItem(storageKey);
      if (!raw) return null;
      return JSON.parse(raw) as T;
    } catch {
      return null;
    }
  }, [storageKey, enabled]);

  const saveDraft = useCallback(
    (data: T) => {
      if (!enabled || typeof window === "undefined") return;
      try {
        window.localStorage.setItem(storageKey, JSON.stringify(data));
        setHasSavedDraft(true);
      } catch {
        // Ignore storage quota errors
      }
    },
    [storageKey, enabled]
  );

  const clearDraft = useCallback(() => {
    if (typeof window === "undefined") return;
    try {
      window.localStorage.removeItem(storageKey);
      setHasSavedDraft(false);
    } catch {
      // Ignore
    }
  }, [storageKey]);

  useEffect(() => {
    if (!enabled || typeof window === "undefined") return;
    setHasSavedDraft(Boolean(window.localStorage.getItem(storageKey)));
  }, [storageKey, enabled]);

  return {
    hasSavedDraft,
    readDraft,
    saveDraft,
    clearDraft,
  };
}
