import React, { useEffect, useRef } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Copy,
  FilePlus2,
  RotateCcw,
  RotateCw,
  Trash2,
} from 'lucide-react';
import { renderPageToCanvas } from '../lib/pdfjs';

function PageThumb({ pdfDoc, pageMeta, index, isActive, onSelect }) {
  const canvasRef = useRef(null);

  useEffect(() => {
    if (!canvasRef.current) return;
    if (pageMeta.isBlank) {
      const ctx = canvasRef.current.getContext('2d');
      canvasRef.current.width = 110;
      canvasRef.current.height = 142;
      canvasRef.current.style.width = '110px';
      canvasRef.current.style.height = '142px';
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, 110, 142);
      ctx.fillStyle = '#a1a1aa';
      ctx.font = '11px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('Blank Page', 55, 74);
      return;
    }
    if (!pdfDoc) return;
    renderPageToCanvas(
      pdfDoc,
      pageMeta.originalIndex + 1,
      canvasRef.current,
      0.22,
      pageMeta.rotation
    ).catch(() => {});
  }, [pdfDoc, pageMeta.originalIndex, pageMeta.rotation, pageMeta.isBlank]);

  return (
    <button
      type="button"
      onClick={onSelect}
      className={`group flex w-full flex-col items-center rounded-xl border p-2 transition ${
        isActive
          ? 'border-studio-500 bg-zinc-800/90 ring-1 ring-studio-400'
          : 'border-zinc-800 bg-zinc-900/60 hover:border-zinc-700 hover:bg-zinc-800/50'
      }`}
    >
      <div className="relative overflow-hidden rounded border border-zinc-700 bg-white shadow">
        <canvas
          ref={canvasRef}
          className={`block max-h-[146px] max-w-[114px] object-contain ${
            pageMeta.deleted ? 'opacity-30 grayscale' : ''
          }`}
        />
        {pageMeta.deleted && (
          <span className="absolute inset-0 flex items-center justify-center bg-red-600/25 text-[10px] font-bold uppercase text-red-700">
            Deleted
          </span>
        )}
      </div>
      <span
        className={`mt-1.5 text-[11px] font-semibold ${
          isActive ? 'text-studio-300' : 'text-zinc-400'
        }`}
      >
        Page {index + 1}
        {pageMeta.rotation ? ` (${pageMeta.rotation}°)` : ''}
      </span>
    </button>
  );
}

export default function PageThumbnailRail({
  pdfDoc,
  pages,
  currentPageIdx,
  onSelectPage,
  onRotatePage,
  onToggleDeletePage,
  onDuplicatePage,
  onMovePage,
  onInsertBlankPage,
}) {
  return (
    <aside className="flex h-full w-44 shrink-0 flex-col border-r border-zinc-800 bg-zinc-900 text-zinc-100">
      <div className="flex items-center justify-between border-b border-zinc-800 px-3 py-2.5">
        <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">
          Pages ({pages.filter((p) => !p.deleted).length})
        </span>
        <button
          type="button"
          onClick={onInsertBlankPage}
          title="Insert blank page after current page"
          className="inline-flex items-center gap-1 rounded-md border border-zinc-700 bg-zinc-800 px-2 py-1 text-[11px] font-semibold text-zinc-200 hover:border-studio-500 hover:text-studio-300"
        >
          <FilePlus2 className="h-3.5 w-3.5 text-studio-400" />
          Add
        </button>
      </div>

      <div className="flex-1 space-y-2.5 overflow-y-auto p-2.5">
        {pages.map((pageMeta, idx) => {
          const isActive = idx === currentPageIdx;
          return (
            <div key={pageMeta.id} className="space-y-1.5">
              <PageThumb
                pdfDoc={pdfDoc}
                pageMeta={pageMeta}
                index={idx}
                isActive={isActive}
                onSelect={() => onSelectPage(idx)}
              />
              {isActive && (
                <div className="flex items-center justify-center gap-1">
                  <button
                    type="button"
                    onClick={() => onMovePage(idx, idx - 1)}
                    disabled={idx === 0}
                    title="Move page up"
                    className="rounded border border-zinc-700 bg-zinc-800 p-1 text-zinc-300 hover:bg-zinc-700 disabled:opacity-30"
                  >
                    <ArrowUp className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onMovePage(idx, idx + 1)}
                    disabled={idx === pages.length - 1}
                    title="Move page down"
                    className="rounded border border-zinc-700 bg-zinc-800 p-1 text-zinc-300 hover:bg-zinc-700 disabled:opacity-30"
                  >
                    <ArrowDown className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onRotatePage(idx)}
                    title="Rotate 90°"
                    className="rounded border border-zinc-700 bg-zinc-800 p-1 text-zinc-300 hover:bg-zinc-700"
                  >
                    <RotateCw className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onDuplicatePage(idx)}
                    title="Duplicate page"
                    className="rounded border border-zinc-700 bg-zinc-800 p-1 text-zinc-300 hover:bg-zinc-700"
                  >
                    <Copy className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onToggleDeletePage(idx)}
                    title={pageMeta.deleted ? 'Restore page' : 'Delete page'}
                    className={`rounded border p-1 ${
                      pageMeta.deleted
                        ? 'border-emerald-500/40 bg-emerald-500/20 text-emerald-300'
                        : 'border-zinc-700 bg-zinc-800 text-rose-400 hover:bg-rose-500/20'
                    }`}
                  >
                    {pageMeta.deleted ? (
                      <RotateCcw className="h-3 w-3" />
                    ) : (
                      <Trash2 className="h-3 w-3" />
                    )}
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </aside>
  );
}
