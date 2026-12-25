import React from 'react';
import { Loader2 } from 'lucide-react';

export default function SpinnerOverlay({ visible, label, message }) {
  const displayText = label || message || 'Processing PDF locally...';
  const isVisible = visible !== undefined ? Boolean(visible) : Boolean(message || label);
  if (!isVisible) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/45 px-4 backdrop-blur-[2px]">
      <div className="flex w-full max-w-xs flex-col items-center rounded-2xl border border-zinc-800 bg-zinc-900 p-6 text-center text-white shadow-2xl">
        <Loader2 className="h-8 w-8 animate-spin text-studio-400" />
        <p className="mt-3 text-sm font-semibold">{displayText}</p>
        <p className="mt-1 text-xs text-zinc-400">Everything runs offline in your browser.</p>
      </div>
    </div>
  );
}
