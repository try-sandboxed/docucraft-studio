import React, { useState } from 'react';
import { CheckCircle2, Download, FileText, Minimize2 } from 'lucide-react';
import DropZone from './DropZone';
import ErrorBanner from './ErrorBanner';
import SpinnerOverlay from './SpinnerOverlay';
import { loadPdfFromFile } from '../lib/pdfjs';
import { compressPdf } from '../lib/pdfExport';
import { downloadBlob, formatBytes, withSuffix } from '../lib/download';

const PRESETS = [
  { id: 'balanced', label: 'Balanced', desc: 'Good clarity, moderate reduction', quality: 0.7, scale: 1.35 },
  { id: 'strong', label: 'Strong', desc: 'Smaller file, suitable for sharing', quality: 0.5, scale: 1.1 },
  { id: 'max', label: 'Maximum', desc: 'Smallest file, lower image detail', quality: 0.35, scale: 0.9 },
];

export default function CompressView() {
  const [fileState, setFileState] = useState(null);
  const [quality, setQuality] = useState(0.65);
  const [scale, setScale] = useState(1.25);
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const [busyLabel, setBusyLabel] = useState('Compressing PDF...');
  const [error, setError] = useState('');

  const handleLoad = async (files) => {
    setError('');
    setResult(null);
    setBusy(true);
    setBusyLabel('Reading PDF...');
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

  const handleCompress = async () => {
    if (!fileState) return;
    setError('');
    setResult(null);
    setBusy(true);
    setBusyLabel(`Compressing page 1 of ${fileState.numPages}...`);
    try {
      const outBytes = await compressPdf(fileState.bytes, { quality, scale }, (curr, total) => {
        setBusyLabel(`Compressing page ${curr} of ${total}...`);
      });
      setResult({ bytes: outBytes, size: outBytes.byteLength });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const savingsPct =
    fileState && result
      ? Math.round((1 - result.size / Math.max(1, fileState.size)) * 100)
      : 0;

  return (
    <main className="mx-auto max-w-3xl px-4 py-8 sm:px-6 sm:py-12">
      <div className="mb-6">
        <h1 className="text-2xl font-extrabold tracking-tight text-zinc-900 sm:text-3xl">
          Compress PDF
        </h1>
        <p className="mt-1 text-sm text-zinc-600">
          Re-render pages locally at configurable JPEG quality to reduce file size. Note: text
          becomes rasterized images.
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
          title="Drop a PDF to compress"
          subtitle="Files never leave your device"
          buttonLabel="Select PDF file"
          disabled={busy}
        />
      ) : (
        <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm sm:p-6">
          <div className="flex items-center justify-between gap-3 border-b border-zinc-200 pb-4">
            <div className="flex min-w-0 items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rose-500/15 text-rose-600">
                <FileText className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <p className="truncate text-sm font-bold text-zinc-900">{fileState.name}</p>
                <p className="text-xs text-zinc-500">
                  {fileState.numPages} page{fileState.numPages === 1 ? '' : 's'} &bull; Original:{' '}
                  {formatBytes(fileState.size)}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setFileState(null);
                setResult(null);
              }}
              className="text-xs font-semibold text-studio-700 hover:underline"
            >
              Change file
            </button>
          </div>

          <div className="mt-5 grid gap-2.5 sm:grid-cols-3">
            {PRESETS.map((preset) => {
              const active = quality === preset.quality && scale === preset.scale;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => {
                    setQuality(preset.quality);
                    setScale(preset.scale);
                    setResult(null);
                  }}
                  className={`rounded-xl border p-3 text-left transition ${
                    active
                      ? 'border-studio-500 bg-studio-50/70 ring-1 ring-studio-500'
                      : 'border-zinc-200 hover:border-zinc-300'
                  }`}
                >
                  <p className="text-sm font-bold text-zinc-900">{preset.label}</p>
                  <p className="mt-0.5 text-xs text-zinc-500">{preset.desc}</p>
                </button>
              );
            })}
          </div>

          <div className="mt-5 grid gap-4 sm:grid-cols-2">
            <div>
              <div className="flex justify-between text-xs font-semibold text-zinc-700">
                <span>JPEG Quality</span>
                <span>{Math.round(quality * 100)}%</span>
              </div>
              <input
                type="range"
                min={0.2}
                max={0.95}
                step={0.05}
                value={quality}
                onChange={(e) => {
                  setQuality(Number(e.target.value));
                  setResult(null);
                }}
                className="mt-1.5 w-full accent-studio-600"
              />
            </div>

            <div>
              <div className="flex justify-between text-xs font-semibold text-zinc-700">
                <span>Render Scale</span>
                <span>{scale.toFixed(2)}x</span>
              </div>
              <input
                type="range"
                min={0.75}
                max={2.0}
                step={0.05}
                value={scale}
                onChange={(e) => {
                  setScale(Number(e.target.value));
                  setResult(null);
                }}
                className="mt-1.5 w-full accent-studio-600"
              />
            </div>
          </div>

          {result && (
            <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4">
              <div className="flex items-start gap-2.5">
                <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
                <div className="text-sm">
                  <p className="font-bold text-emerald-950">
                    {savingsPct > 0
                      ? `Reduced file size by ${savingsPct}%`
                      : 'Compression complete (original was already compact)'}
                  </p>
                  <p className="text-xs text-emerald-800">
                    {formatBytes(fileState.size)} &rarr; {formatBytes(result.size)}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => downloadBlob(result.bytes, withSuffix(fileState.name, 'compressed'))}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-emerald-700 sm:text-sm"
              >
                <Download className="h-4 w-4" />
                Download PDF
              </button>
            </div>
          )}

          <div className="mt-6 flex justify-end">
            <button
              type="button"
              onClick={handleCompress}
              disabled={busy}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-zinc-900 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-studio-600 disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto"
            >
              <Minimize2 className="h-4 w-4" />
              <span>{result ? 'Re-compress PDF' : 'Compress PDF'}</span>
            </button>
          </div>
        </div>
      )}

      <SpinnerOverlay visible={busy} label={busyLabel} />
    </main>
  );
}
