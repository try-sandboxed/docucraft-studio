import React from 'react';
import {
  ArrowRightLeft,
  Droplets,
  FilePenLine,
  Layers,
  Merge,
  Minimize2,
  Scissors,
  ShieldCheck,
  Users,
} from 'lucide-react';

const NAV_TABS = [
  { id: 'editor', label: 'Edit', icon: FilePenLine },
  { id: 'convert', label: 'Convert', icon: ArrowRightLeft },
  { id: 'merge', label: 'Merge', icon: Merge },
  { id: 'split', label: 'Split', icon: Scissors },
  { id: 'watermark', label: 'Watermark', icon: Droplets },
  { id: 'compress', label: 'Compress', icon: Minimize2 },
];

export default function Navbar({ activeTool, onSelectTool, onGoHome, visitorCount }) {
  return (
    <header className="sticky top-0 z-40 border-b border-zinc-800 bg-zinc-950 text-zinc-100">
      <div className="mx-auto flex h-14 max-w-[1640px] items-center justify-between gap-3 px-3 sm:px-6">
        <button
          type="button"
          onClick={onGoHome}
          className="flex shrink-0 items-center gap-2.5 text-left focus:outline-none"
        >
          <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-studio-400 to-emerald-600 text-zinc-950 shadow-sm">
            <Layers className="h-4 w-4 stroke-[2.4]" />
          </div>
          <div className="leading-none">
            <span className="block text-sm font-extrabold tracking-tight text-white sm:text-base">
              DocuCraft <span className="font-semibold text-studio-400">Studio</span>
            </span>
            <span className="mt-0.5 hidden text-[10px] font-medium uppercase tracking-widest text-zinc-400 sm:block">
              Private Local Workspace
            </span>
          </div>
        </button>

        {/* Direct studio tool switcher */}
        <nav
          aria-label="Workspace tools"
          className="hidden items-center gap-1 rounded-xl border border-zinc-800 bg-zinc-900/90 p-1 md:flex"
        >
          {NAV_TABS.map(({ id, label, icon: Icon }) => {
            const active = activeTool === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => onSelectTool(id)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  active
                    ? 'bg-studio-500 text-zinc-950 shadow-sm'
                    : 'text-zinc-300 hover:bg-zinc-800 hover:text-white'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {label}
              </button>
            );
          })}
        </nav>

        <div className="flex shrink-0 items-center gap-2">
          {visitorCount !== null && (
            <div
              title="Total website visitors"
              className="hidden items-center gap-1.5 rounded-full border border-zinc-800 bg-zinc-900 px-2.5 py-1 text-[11px] font-semibold text-zinc-300 sm:inline-flex"
            >
              <Users className="h-3.5 w-3.5 text-studio-400" />
              <span>{visitorCount.toLocaleString()}</span>
            </div>
          )}
          <div className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-medium text-emerald-300 sm:px-3 sm:text-xs">
            <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
            <span className="hidden xl:inline">100% Private — Files never leave your device</span>
            <span className="xl:hidden">100% Private</span>
          </div>
        </div>
      </div>
    </header>
  );
}
