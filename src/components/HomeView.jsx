import React from 'react';
import {
  ArrowRightLeft,
  ArrowUpRight,
  Droplets,
  FilePenLine,
  Lock,
  Merge,
  Minimize2,
  ScanText,
  Scissors,
  Sparkles,
  Users,
} from 'lucide-react';
import DropZone from './DropZone';

const UTILITIES = [
  {
    id: 'editor',
    name: 'Edit & OCR Studio',
    tag: 'Auto OCR + Font Match',
    description:
      'Edit native or scanned JPG PDFs in place with matched fonts, paper blending, redaction, signatures, and page controls.',
    icon: FilePenLine,
    chip: 'bg-studio-500/15 text-studio-700',
  },
  {
    id: 'convert',
    name: 'Convert All Formats',
    tag: 'Word / Excel / Img ⇄ PDF',
    description:
      'Convert Word (.docx), Excel (.xlsx/.csv), Images, HTML & Text to PDF — or export PDFs to Word, Excel, PNG/JPG, and Text.',
    icon: ArrowRightLeft,
    chip: 'bg-emerald-500/15 text-emerald-700',
  },
  {
    id: 'merge',
    name: 'Merge PDFs',
    tag: 'Drag & Reorder',
    description: 'Combine multiple PDFs in any order with instant local assembly.',
    icon: Merge,
    chip: 'bg-violet-500/15 text-violet-700',
  },
  {
    id: 'split',
    name: 'Split & Extract',
    tag: 'Range or ZIP',
    description: 'Pull out custom page ranges like 1-3, 5 or burst every page into a ZIP.',
    icon: Scissors,
    chip: 'bg-amber-500/15 text-amber-800',
  },
  {
    id: 'watermark',
    name: 'Watermark',
    tag: 'Custom Stamp',
    description: 'Add centered diagonal watermarks with opacity, angle, and color controls.',
    icon: Droplets,
    chip: 'bg-sky-500/15 text-sky-700',
  },
  {
    id: 'compress',
    name: 'Compress PDF',
    tag: 'Shrink Offline',
    description: 'Reduce file size using configurable JPEG quality and render scale presets.',
    icon: Minimize2,
    chip: 'bg-rose-500/15 text-rose-700',
  },
];

export default function HomeView({ onSelectTool, onQuickOpenEditor, visitorCount }) {
  return (
    <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6 sm:py-12">
      {/* Split Hero Card */}
      <section className="overflow-hidden rounded-3xl border border-zinc-200/80 bg-zinc-950 text-white shadow-panel">
        <div className="grid items-center gap-8 p-6 sm:p-10 lg:grid-cols-12">
          <div className="lg:col-span-6">
            <div className="inline-flex items-center gap-2 rounded-full border border-studio-500/30 bg-studio-500/10 px-3 py-1 text-xs font-semibold text-studio-300">
              <Lock className="h-3.5 w-3.5" />
              100% Client-Side &bull; Zero Uploads
            </div>
            <h1 className="mt-4 text-3xl font-extrabold tracking-tight text-white sm:text-4xl">
              Edit any PDF so it still looks{' '}
              <span className="text-studio-400">completely original.</span>
            </h1>
            <p className="mt-3 text-sm leading-relaxed text-zinc-400 sm:text-base">
              Automatic high-accuracy OCR scans JPG and image-based PDFs on the fly, matching the
              surrounding font family, weight, ink shade, and paper tone directly in your browser.
            </p>

            <div className="mt-6 flex flex-wrap gap-3 text-xs text-zinc-300">
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-1.5">
                <ScanText className="h-3.5 w-3.5 text-studio-400" />
                Auto OCR for scanned PDFs
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-1.5">
                <Sparkles className="h-3.5 w-3.5 text-amber-400" />
                Seamless font &amp; paper match
              </span>
            </div>
          </div>

          <div className="lg:col-span-6">
            <DropZone
              onFiles={(files) => onQuickOpenEditor(files[0])}
              title="Drop a PDF to open in DocuCraft Studio"
              subtitle="Supports native PDFs, scanned documents, and JPG-to-PDF files"
              buttonLabel="Open PDF in Editor"
            />
          </div>
        </div>
      </section>

      {/* Bento Tool Launcher */}
      <section className="mt-10" aria-label="PDF tools">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-xs font-bold uppercase tracking-widest text-zinc-500">
            Workspace Tools
          </h2>
          <span className="text-xs text-zinc-500">Runs offline &bull; No limits</span>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {UTILITIES.map(({ id, name, tag, description, icon: Icon, chip }, idx) => (
            <button
              key={id}
              type="button"
              onClick={() => onSelectTool(id)}
              className={`group flex flex-col justify-between rounded-2xl border border-zinc-200 bg-white p-5 text-left shadow-sm transition hover:-translate-y-0.5 hover:border-studio-500 hover:shadow-md focus:outline-none focus:ring-2 focus:ring-studio-500 ${
                idx === 0 ? 'sm:col-span-2 lg:col-span-1' : ''
              }`}
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div className={`flex h-10 w-10 items-center justify-center rounded-xl ${chip}`}>
                    <Icon className="h-5 w-5" />
                  </div>
                  <span className="rounded-full bg-stone-100 px-2.5 py-0.5 text-[11px] font-semibold text-zinc-600">
                    {tag}
                  </span>
                </div>
                <h3 className="mt-4 flex items-center gap-1 text-base font-bold text-zinc-900 group-hover:text-studio-700">
                  {name}
                  <ArrowUpRight className="h-4 w-4 opacity-0 transition group-hover:opacity-100" />
                </h3>
                <p className="mt-1.5 text-sm leading-relaxed text-zinc-600">{description}</p>
              </div>
            </button>
          ))}
        </div>
      </section>

      {/* Footer with live visitor counter */}
      <footer className="mt-10 flex flex-wrap items-center justify-between gap-3 border-t border-zinc-200/80 pt-5 text-xs text-zinc-500">
        <span>DocuCraft Studio &bull; Lifetime free, 100% client-side PDF toolkit</span>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-zinc-200 bg-white px-3 py-1 font-semibold text-zinc-700 shadow-sm">
          <Users className="h-3.5 w-3.5 text-studio-600" />
          {visitorCount !== null ? `${visitorCount.toLocaleString()} total visitors` : 'Counting visitors...'}
        </span>
      </footer>
    </main>
  );
}
