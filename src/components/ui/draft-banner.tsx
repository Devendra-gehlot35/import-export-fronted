"use client";

import { RotateCcw, Save } from "lucide-react";

interface DraftBannerProps {
  visible: boolean;
  onDiscard: () => void;
}

export function DraftBanner({ visible, onDiscard }: DraftBannerProps) {
  if (!visible) return null;

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-2.5 text-xs text-amber-900">
      <div className="flex items-center gap-2 font-medium">
        <Save size={14} className="text-amber-700 shrink-0" />
        <span>
          Draft auto-saved locally — your unsaved changes are safe if you refresh or go back.
        </span>
      </div>

      <button
        type="button"
        onClick={onDiscard}
        className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-amber-800 hover:bg-amber-100/60"
      >
        <RotateCcw size={12} />
        Discard Draft
      </button>
    </div>
  );
}
