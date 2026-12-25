import React, { useState } from 'react';
import { Download, Droplets, FileText } from 'lucide-react';
import DropZone from './DropZone';
import ErrorBanner from './ErrorBanner';
import SpinnerOverlay from './SpinnerOverlay';
import { loadPdfFromFile } from '../lib/pdfjs';
import { applyWatermark } from '../lib/pdfExport';
import { downloadBlob, formatBytes, withSuffix } from '../lib/download';

export default function WatermarkView() {
  const [fileState, setFileState] = useState(null);
  const [text, setText] = useState('CONFIDENTIAL');
  const [opacity, setOpacity] = useState(0.25);
  const [fontSize, setFontSize] = useState(54);
  const [color, setColor] = useState('#dc2626');
  const [angle, setAngle] = useState(45);
  const [busy, setBusy] = useState(false);
  const [busyLabel, setBusyLabel] = useState('Applying watermark...');
  const [error, setError] = useState('');

  const handleLoad = async (files) => {
    setError('');
    setBusy(true);
    setBusyLabel('Opening PDF...');
    try {
      const loaded = await loadPdfFromFile(files[0]);
      setFileState({
        name: loaded.fileName,
        size: files[0].size,
        numPages: loaded.numPages,
        bytes: loaded.originalBytes,
      });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleApply = async () => {
    if (!fileState || !text.trim()) return;
    setError('');
    setBusy(true);
    setBusyLabel('Stamping watermark across all pages...');
    try {
      const outBytes = await applyWatermark(fileState.bytes, {
        text: text.trim(),
        opacity,
        fontSize,
        color,
        angle,
      });
      downloadBlob(outBytes, withSuffix(fileState.name, 'watermarked'));
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="mx-auto max-w-4xl px-4 py-8 sm:px-6 sm:py-12">
      <div className="mb-6">
        <h1 className="text-2xl font-extrabold tracking-tight text-zinc-900 sm:text-3xl">
          Watermark PDF
        </h1>
        <p className="mt-1 text-sm text-zinc-600">
          Add custom diagonal text watermarks across every page with live preview.
        </p>
      </div>

      {error && (
        <div className="mb-4">
          <ErrorBanner message={error} onDismiss={() => setError('')} />
        </div>
      )}

      {!fileState ? (
        <DropZone
          onFiles={handleLoad}
          title="Drop a PDF to watermark"
          subtitle="Files never leave your device"
          buttonLabel="Select PDF file"
          disabled={busy}
        />
      ) : (
        <div className="grid gap-6 md:grid-cols-2">
          <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm">
            <div className="flex items-center justify-between gap-2 border-b border-zinc-200 pb-3.5">
              <div className="flex min-w-0 items-center gap-2.5">
                <FileText className="h-5 w-5 shrink-0 text-studio-600" />
                <div className="min-w-0">
                  <p className="truncate text-sm font-bold text-zinc-900">{fileState.name}</p>
                  <p className="text-xs text-zinc-500">
                    {fileState.numPages} pages &bull; {formatBytes(fileState.size)}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setFileState(null)}
                className="text-xs font-semibold text-studio-700 hover:underline"
              >
                Change
              </button>
            </div>

            <div className="mt-4 space-y-4 text-sm">
              <div>
                <label htmlFor="wm-text" className="block font-semibold text-zinc-800">
                  Watermark text
                </label>
                <input
                  id="wm-text"
                  type="text"
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  maxLength={48}
                  placeholder="CONFIDENTIAL"
                  className="mt-1.5 w-full rounded-xl border border-zinc-300 px-3.5 py-2 outline-none focus:border-studio-500 focus:ring-2 focus:ring-studio-100"
                />
              </div>

              <div>
                <div className="flex justify-between text-xs font-semibold text-zinc-700">
                  <span>Opacity</span>
                  <span>{Math.round(opacity * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={0.05}
                  max={0.85}
                  step={0.05}
                  value={opacity}
                  onChange={(e) => setOpacity(Number(e.target.value))}
                  className="mt-1.5 w-full accent-studio-600"
                />
              </div>

              <div>
                <div className="flex justify-between text-xs font-semibold text-zinc-700">
                  <span>Font size</span>
                  <span>{fontSize} pt</span>
                </div>
                <input
                  type="range"
                  min={18}
                  max={110}
                  step={2}
                  value={fontSize}
                  onChange={(e) => setFontSize(Number(e.target.value))}
                  className="mt-1.5 w-full accent-studio-600"
                />
              </div>

              <div>
                <div className="flex justify-between text-xs font-semibold text-zinc-700">
                  <span>Rotation angle</span>
                  <span>{angle}&deg;</span>
                </div>
                <input
                  type="range"
                  min={-60}
                  max={60}
                  step={5}
                  value={angle}
                  onChange={(e) => setAngle(Number(e.target.value))}
                  className="mt-1.5 w-full accent-studio-600"
                />
              </div>

              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-zinc-700">Color</span>
                <input
                  type="color"
                  value={color}
                  onChange={(e) => setColor(e.target.value)}
                  className="h-8 w-12 cursor-pointer rounded-lg border border-zinc-300 p-0.5"
                />
              </div>
            </div>

            <button
              type="button"
              onClick={handleApply}
              disabled={busy || !text.trim()}
              className="mt-6 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-zinc-900 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-studio-600 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Droplets className="h-4 w-4" />
              <span>Download Watermarked PDF</span>
              <Download className="h-4 w-4" />
            </button>
          </div>

          <div className="studio-desk flex flex-col items-center justify-center rounded-2xl border border-zinc-300 p-6">
            <span className="mb-3 text-[11px] font-bold uppercase tracking-widest text-zinc-600">
              Preview (Sample Page)
            </span>
            <div className="relative flex aspect-[8.5/11] w-full max-w-[260px] items-center justify-center overflow-hidden rounded-lg border border-zinc-300 bg-white shadow-sheet">
              <div className="absolute inset-x-6 top-8 space-y-2.5 opacity-30">
                <div className="h-3 w-3/5 rounded bg-zinc-400" />
                <div className="h-2 w-full rounded bg-zinc-300" />
                <div className="h-2 w-11/12 rounded bg-zinc-300" />
                <div className="h-2 w-4/5 rounded bg-zinc-300" />
                <div className="h-2 w-full rounded bg-zinc-300 pt-4" />
                <div className="h-2 w-5/6 rounded bg-zinc-300" />
              </div>
              <span
                className="pointer-events-none select-none whitespace-nowrap font-bold tracking-wider"
                style={{
                  color,
                  opacity,
                  fontSize: `${Math.max(12, Math.round(fontSize * 0.42))}px`,
                  transform: `rotate(${-angle}deg)`,
                }}
              >
                {text || 'WATERMARK'}
              </span>
            </div>
          </div>
        </div>
      )}

      <SpinnerOverlay visible={busy} label={busyLabel} />
    </main>
  );
}
