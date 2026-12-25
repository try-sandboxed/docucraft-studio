import React, { useMemo, useState } from 'react';
import { Archive, Download, FileText, Scissors } from 'lucide-react';
import DropZone from './DropZone';
import ErrorBanner from './ErrorBanner';
import SpinnerOverlay from './SpinnerOverlay';
import { loadPdfFromFile } from '../lib/pdfjs';
import { burstPdfToZip, extractPdfPages } from '../lib/pdfExport';
import { parsePageRange } from '../lib/pageRange';
import { downloadBlob, formatBytes, withSuffix } from '../lib/download';

export default function SplitView() {
  const [fileState, setFileState] = useState(null);
  const [mode, setMode] = useState('range');
  const [rangeInput, setRangeInput] = useState('1');
  const [busy, setBusy] = useState(false);
  const [busyLabel, setBusyLabel] = useState('Loading PDF...');
  const [error, setError] = useState('');

  const parsedRange = useMemo(() => {
    if (!fileState) return { indices: [], error: null };
    return parsePageRange(rangeInput, fileState.numPages);
  }, [fileState, rangeInput]);

  const handleLoad = async (files) => {
    const file = files[0];
    setError('');
    setBusy(true);
    setBusyLabel('Reading PDF metadata...');
    try {
      const loaded = await loadPdfFromFile(file);
      setFileState({
        name: loaded.fileName,
        size: file.size,
        numPages: loaded.numPages,
        bytes: loaded.originalBytes,
      });
      setRangeInput(loaded.numPages > 1 ? `1-${Math.min(3, loaded.numPages)}` : '1');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleSplit = async () => {
    if (!fileState) return;
    setError('');

    if (mode === 'range') {
      if (parsedRange.error) {
        setError(parsedRange.error);
        return;
      }
      setBusy(true);
      setBusyLabel('Extracting selected pages...');
      try {
        const bytes = await extractPdfPages(fileState.bytes, parsedRange.indices);
        downloadBlob(bytes, withSuffix(fileState.name, 'split'));
      } catch (err) {
        setError(err.message);
      } finally {
        setBusy(false);
      }
      return;
    }

    setBusy(true);
    setBusyLabel(`Splitting all ${fileState.numPages} pages into ZIP...`);
    try {
      const zipBlob = await burstPdfToZip(fileState.bytes, fileState.name);
      downloadBlob(zipBlob, withSuffix(fileState.name, 'pages', '.zip'), 'application/zip');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="mx-auto max-w-3xl px-4 py-8 sm:px-6 sm:py-12">
      <div className="mb-6">
        <h1 className="text-2xl font-extrabold tracking-tight text-zinc-900 sm:text-3xl">
          Split &amp; Extract
        </h1>
        <p className="mt-1 text-sm text-zinc-600">
          Extract a custom page range or burst every page into individual PDFs inside a ZIP file.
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
          title="Drop a PDF to split"
          subtitle="Files never leave your device"
          buttonLabel="Select PDF file"
          disabled={busy}
        />
      ) : (
        <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm sm:p-6">
          <div className="flex items-center justify-between gap-3 border-b border-zinc-200 pb-4">
            <div className="flex min-w-0 items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-500/15 text-amber-700">
                <FileText className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <p className="truncate text-sm font-bold text-zinc-900">{fileState.name}</p>
                <p className="text-xs text-zinc-500">
                  {fileState.numPages} page{fileState.numPages === 1 ? '' : 's'} &bull;{' '}
                  {formatBytes(fileState.size)}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setFileState(null)}
              className="text-xs font-semibold text-studio-700 hover:underline"
            >
              Change file
            </button>
          </div>

          <div className="mt-5 grid gap-3 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => setMode('range')}
              className={`flex flex-col rounded-xl border p-4 text-left transition ${
                mode === 'range'
                  ? 'border-studio-500 bg-studio-50/70 ring-1 ring-studio-500'
                  : 'border-zinc-200 hover:border-zinc-300'
              }`}
            >
              <div className="flex items-center gap-2 text-sm font-bold text-zinc-900">
                <Scissors className="h-4 w-4 text-studio-600" />
                Extract custom range
              </div>
              <p className="mt-1 text-xs text-zinc-600">
                Save specific pages like{' '}
                <code className="rounded bg-stone-200 px-1">1-3, 5</code> as one PDF.
              </p>
            </button>

            <button
              type="button"
              onClick={() => setMode('burst')}
              className={`flex flex-col rounded-xl border p-4 text-left transition ${
                mode === 'burst'
                  ? 'border-studio-500 bg-studio-50/70 ring-1 ring-studio-500'
                  : 'border-zinc-200 hover:border-zinc-300'
              }`}
            >
              <div className="flex items-center gap-2 text-sm font-bold text-zinc-900">
                <Archive className="h-4 w-4 text-studio-600" />
                Burst all pages (ZIP)
              </div>
              <p className="mt-1 text-xs text-zinc-600">
                Export every page as its own PDF bundled in a single ZIP archive.
              </p>
            </button>
          </div>

          {mode === 'range' && (
            <div className="mt-5">
              <label
                htmlFor="page-range-input"
                className="block text-sm font-semibold text-zinc-800"
              >
                Pages to extract (1–{fileState.numPages})
              </label>
              <input
                id="page-range-input"
                type="text"
                value={rangeInput}
                onChange={(e) => setRangeInput(e.target.value)}
                placeholder="e.g. 1-3, 5"
                className="mt-1.5 w-full rounded-xl border border-zinc-300 px-3.5 py-2.5 text-sm outline-none focus:border-studio-500 focus:ring-2 focus:ring-studio-100"
              />
              {parsedRange.error ? (
                <p className="mt-1.5 text-xs font-medium text-red-600">{parsedRange.error}</p>
              ) : (
                <p className="mt-1.5 text-xs text-zinc-500">
                  Selected {parsedRange.indices.length} page
                  {parsedRange.indices.length === 1 ? '' : 's'}:{' '}
                  {parsedRange.indices.map((i) => i + 1).join(', ')}
                </p>
              )}
            </div>
          )}

          <div className="mt-6 flex justify-end">
            <button
              type="button"
              onClick={handleSplit}
              disabled={busy || (mode === 'range' && Boolean(parsedRange.error))}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-zinc-900 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-studio-600 disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto"
            >
              <Download className="h-4 w-4" />
              <span>{mode === 'range' ? 'Download Extracted PDF' : 'Download Pages ZIP'}</span>
            </button>
          </div>
        </div>
      )}

      <SpinnerOverlay visible={busy} label={busyLabel} />
    </main>
  );
}
