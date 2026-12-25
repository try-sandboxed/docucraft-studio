import React, { useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Download,
  FileText,
  GripVertical,
  Merge,
  Trash2,
} from 'lucide-react';
import DropZone from './DropZone';
import ErrorBanner from './ErrorBanner';
import SpinnerOverlay from './SpinnerOverlay';
import { loadPdfFromFile } from '../lib/pdfjs';
import { mergePdfs } from '../lib/pdfExport';
import { downloadBlob, formatBytes, withSuffix } from '../lib/download';

export default function MergeView() {
  const [items, setItems] = useState([]);
  const [dragIdx, setDragIdx] = useState(null);
  const [busy, setBusy] = useState(false);
  const [busyLabel, setBusyLabel] = useState('Loading PDFs...');
  const [error, setError] = useState('');

  const handleAddFiles = async (files) => {
    setError('');
    setBusy(true);
    setBusyLabel('Validating selected PDFs...');
    try {
      const added = [];
      for (const file of files) {
        const loaded = await loadPdfFromFile(file);
        added.push({
          id: `m_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          name: loaded.fileName,
          size: file.size,
          numPages: loaded.numPages,
          bytes: loaded.originalBytes,
        });
      }
      setItems((prev) => [...prev, ...added]);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const moveItem = (fromIdx, toIdx) => {
    if (toIdx < 0 || toIdx >= items.length || fromIdx === toIdx) return;
    setItems((prev) => {
      const copy = [...prev];
      const [moved] = copy.splice(fromIdx, 1);
      copy.splice(toIdx, 0, moved);
      return copy;
    });
  };

  const removeItem = (id) => {
    setItems((prev) => prev.filter((item) => item.id !== id));
  };

  const handleMerge = async () => {
    if (items.length < 2) return;
    setError('');
    setBusy(true);
    setBusyLabel('Merging PDFs locally...');
    try {
      const mergedBytes = await mergePdfs(items);
      const outputName = items.length > 0 ? withSuffix(items[0].name, 'merged') : 'merged.pdf';
      downloadBlob(mergedBytes, outputName);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const totalPages = items.reduce((sum, it) => sum + it.numPages, 0);

  return (
    <main className="mx-auto max-w-3xl px-4 py-8 sm:px-6 sm:py-12">
      <div className="mb-6">
        <h1 className="text-2xl font-extrabold tracking-tight text-zinc-900 sm:text-3xl">
          Merge PDFs
        </h1>
        <p className="mt-1 text-sm text-zinc-600">
          Add multiple PDFs, drag to reorder them, and combine into a single document offline.
        </p>
      </div>

      {error && (
        <div className="mb-4">
          <ErrorBanner message={error} onDismiss={() => setError('')} />
        </div>
      )}

      <DropZone
        multiple
        compact={items.length > 0}
        onFiles={handleAddFiles}
        title={items.length > 0 ? 'Add more PDF files' : 'Drop PDF files to merge'}
        subtitle="Select two or more documents"
        buttonLabel={items.length > 0 ? 'Add PDFs' : 'Select PDF files'}
        disabled={busy}
      />

      {items.length > 0 && (
        <div className="mt-6 rounded-2xl border border-zinc-200 bg-white p-4 shadow-sm sm:p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-zinc-900">
              {items.length} file{items.length === 1 ? '' : 's'} &bull; {totalPages} total page
              {totalPages === 1 ? '' : 's'}
            </h2>
            <button
              type="button"
              onClick={() => setItems([])}
              className="text-xs font-semibold text-zinc-500 hover:text-red-600"
            >
              Clear all
            </button>
          </div>

          <ul className="space-y-2">
            {items.map((item, idx) => (
              <li
                key={item.id}
                draggable
                onDragStart={() => setDragIdx(idx)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => {
                  if (dragIdx !== null) moveItem(dragIdx, idx);
                  setDragIdx(null);
                }}
                onDragEnd={() => setDragIdx(null)}
                className={`flex items-center gap-3 rounded-xl border bg-stone-50 px-3 py-2.5 transition ${
                  dragIdx === idx
                    ? 'border-studio-500 bg-studio-50 opacity-70'
                    : 'border-zinc-200 hover:border-zinc-300'
                }`}
              >
                <GripVertical className="h-4 w-4 shrink-0 cursor-grab text-zinc-400" />
                <FileText className="h-5 w-5 shrink-0 text-studio-600" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-zinc-900">{item.name}</p>
                  <p className="text-xs text-zinc-500">
                    {item.numPages} page{item.numPages === 1 ? '' : 's'} &bull;{' '}
                    {formatBytes(item.size)}
                  </p>
                </div>

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => moveItem(idx, idx - 1)}
                    disabled={idx === 0}
                    className="rounded-lg p-1 text-zinc-500 hover:bg-zinc-200 hover:text-zinc-900 disabled:opacity-30"
                    aria-label="Move up"
                  >
                    <ArrowUp className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => moveItem(idx, idx + 1)}
                    disabled={idx === items.length - 1}
                    className="rounded-lg p-1 text-zinc-500 hover:bg-zinc-200 hover:text-zinc-900 disabled:opacity-30"
                    aria-label="Move down"
                  >
                    <ArrowDown className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => removeItem(item.id)}
                    className="rounded-lg p-1 text-zinc-400 hover:bg-red-50 hover:text-red-600"
                    aria-label="Remove file"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </li>
            ))}
          </ul>

          <div className="mt-5 flex justify-end">
            <button
              type="button"
              onClick={handleMerge}
              disabled={busy || items.length < 2}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-zinc-900 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-studio-600 disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto"
            >
              <Merge className="h-4 w-4" />
              <span>Download Merged PDF</span>
              <Download className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      <SpinnerOverlay visible={busy} label={busyLabel} />
    </main>
  );
}
