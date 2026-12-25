import React, { useRef, useState } from 'react';
import {
  ArrowRightLeft,
  CheckCircle2,
  Download,
  FileCode2,
  FileImage,
  FileSpreadsheet,
  FileText,
  ScanText,
  Trash2,
  Upload,
} from 'lucide-react';
import ErrorBanner from './ErrorBanner';
import SpinnerOverlay from './SpinnerOverlay';
import { downloadBlob, formatBytes } from '../lib/download';
import {
  docxToPdf,
  imagesToPdf,
  pdfToDocx,
  pdfToExcel,
  pdfToImages,
  pdfToText,
  spreadsheetToPdf,
  textOrHtmlToPdf,
} from '../lib/pdfConvert';

const TO_PDF_PRESETS = [
  {
    id: 'images',
    label: 'Images → PDF',
    ext: 'JPG, PNG, WebP, GIF, BMP',
    accept: 'image/jpeg,image/png,image/webp,image/gif,image/bmp',
    multiple: true,
    icon: FileImage,
    accent: 'text-emerald-700 bg-emerald-500/15',
  },
  {
    id: 'docx',
    label: 'Word → PDF',
    ext: '.docx',
    accept: '.docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    multiple: false,
    icon: FileText,
    accent: 'text-sky-700 bg-sky-500/15',
  },
  {
    id: 'spreadsheet',
    label: 'Excel / CSV → PDF',
    ext: '.xlsx, .xls, .csv, .ods',
    accept: '.xlsx,.xls,.csv,.ods',
    multiple: false,
    icon: FileSpreadsheet,
    accent: 'text-teal-700 bg-teal-500/15',
  },
  {
    id: 'text',
    label: 'Text / HTML / MD → PDF',
    ext: '.txt, .md, .html, .json',
    accept: '.txt,.md,.html,.htm,.json',
    multiple: false,
    icon: FileCode2,
    accent: 'text-amber-800 bg-amber-500/15',
  },
];

const FROM_PDF_TARGETS = [
  {
    id: 'docx',
    label: 'PDF → Word (.docx)',
    desc: 'Editable Microsoft Word document (with auto-OCR for scanned PDFs)',
    icon: FileText,
    accent: 'text-sky-700 bg-sky-500/15',
  },
  {
    id: 'xlsx',
    label: 'PDF → Excel (.xlsx)',
    desc: 'Multi-sheet spreadsheet with automatic row & column clustering',
    icon: FileSpreadsheet,
    accent: 'text-emerald-700 bg-emerald-500/15',
  },
  {
    id: 'png',
    label: 'PDF → PNG Images',
    desc: 'Crisp high-DPI PNG pages (auto-zipped for multi-page PDFs)',
    icon: FileImage,
    accent: 'text-violet-700 bg-violet-500/15',
  },
  {
    id: 'jpg',
    label: 'PDF → JPG Images',
    desc: 'Compact high-DPI JPEG pages (auto-zipped for multi-page PDFs)',
    icon: FileImage,
    accent: 'text-amber-800 bg-amber-500/15',
  },
  {
    id: 'txt',
    label: 'PDF → Plain Text (.txt)',
    desc: 'Clean extracted text with page separators & auto-OCR fallback',
    icon: FileCode2,
    accent: 'text-zinc-700 bg-zinc-500/15',
  },
];

export default function ConvertView() {
  const [direction, setDirection] = useState('to-pdf'); // 'to-pdf' | 'from-pdf'
  const [toPdfKind, setToPdfKind] = useState('images');
  const [fromPdfTarget, setFromPdfTarget] = useState('docx');

  const [selectedFiles, setSelectedFiles] = useState([]);
  const [pageSize, setPageSize] = useState('a4');
  const [enableOcr, setEnableOcr] = useState(true);
  const [imageScale, setImageScale] = useState(2);

  const [loadingMsg, setLoadingMsg] = useState('');
  const [error, setError] = useState('');
  const [doneMsg, setDoneMsg] = useState('');

  const fileInputRef = useRef(null);

  const activeToPreset = TO_PDF_PRESETS.find((p) => p.id === toPdfKind) || TO_PDF_PRESETS[0];

  const resetSelection = () => {
    setSelectedFiles([]);
    setError('');
    setDoneMsg('');
  };

  const handleFilesPicked = (fileList) => {
    const arr = Array.from(fileList || []);
    if (arr.length === 0) return;
    setError('');
    setDoneMsg('');
    if (direction === 'to-pdf' && activeToPreset.multiple) {
      setSelectedFiles((prev) => [...prev, ...arr]);
    } else {
      setSelectedFiles([arr[0]]);
    }
  };

  const handleConvert = async () => {
    if (selectedFiles.length === 0) return;
    setError('');
    setDoneMsg('');

    try {
      if (direction === 'to-pdf') {
        const first = selectedFiles[0];
        const baseName = first.name.replace(/\.[^.]+$/, '') || 'converted';
        let pdfBytes;

        if (toPdfKind === 'images') {
          pdfBytes = await imagesToPdf(
            selectedFiles,
            { pageSize },
            (msg) => setLoadingMsg(msg)
          );
        } else if (toPdfKind === 'docx') {
          pdfBytes = await docxToPdf(first, { pageSize }, (msg) => setLoadingMsg(msg));
        } else if (toPdfKind === 'spreadsheet') {
          pdfBytes = await spreadsheetToPdf(first, { pageSize }, (msg) => setLoadingMsg(msg));
        } else {
          pdfBytes = await textOrHtmlToPdf(first, { pageSize }, (msg) => setLoadingMsg(msg));
        }

        const outName = `${baseName}.pdf`;
        downloadBlob(pdfBytes, outName, 'application/pdf');
        setDoneMsg(`Converted and downloaded ${outName}`);
      } else {
        const pdfFile = selectedFiles[0];
        const baseName = pdfFile.name.replace(/\.pdf$/i, '') || 'document';
        const bytes = new Uint8Array(await pdfFile.arrayBuffer());

        if (fromPdfTarget === 'docx') {
          const blob = await pdfToDocx(bytes, { enableOcr }, (msg) => setLoadingMsg(msg));
          const outName = `${baseName}.docx`;
          downloadBlob(
            blob,
            outName,
            'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
          );
          setDoneMsg(`Converted and downloaded ${outName}`);
        } else if (fromPdfTarget === 'xlsx') {
          const blob = await pdfToExcel(bytes, { enableOcr }, (msg) => setLoadingMsg(msg));
          const outName = `${baseName}.xlsx`;
          downloadBlob(
            blob,
            outName,
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
          );
          setDoneMsg(`Converted and downloaded ${outName}`);
        } else if (fromPdfTarget === 'png' || fromPdfTarget === 'jpg') {
          const { blob, filename } = await pdfToImages(
            bytes,
            pdfFile.name,
            { format: fromPdfTarget, scale: imageScale },
            (msg) => setLoadingMsg(msg)
          );
          downloadBlob(blob, filename);
          setDoneMsg(`Exported and downloaded ${filename}`);
        } else {
          const blob = await pdfToText(bytes, { enableOcr }, (msg) => setLoadingMsg(msg));
          const outName = `${baseName}.txt`;
          downloadBlob(blob, outName, 'text/plain;charset=utf-8');
          setDoneMsg(`Extracted and downloaded ${outName}`);
        }
      }
    } catch (err) {
      setError(err?.message || 'Conversion failed. Please verify the file and try again.');
    } finally {
      setLoadingMsg('');
    }
  };

  return (
    <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6 sm:py-10">
      <SpinnerOverlay visible={Boolean(loadingMsg)} label={loadingMsg} />

      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-studio-500/15 px-3 py-1 text-xs font-semibold text-studio-700">
            <ArrowRightLeft className="h-3.5 w-3.5" />
            100% Client-Side Format Converter
          </span>
          <h1 className="mt-2.5 text-2xl font-extrabold tracking-tight text-zinc-900 sm:text-3xl">
            Convert to &amp; from PDF
          </h1>
          <p className="mt-1 text-sm text-zinc-600">
            Convert Word, Excel, CSV, Images, Text, and HTML to PDF — or export PDFs into Word, Excel, Images, and Text locally.
          </p>
        </div>

        {/* Direction Switcher */}
        <div className="inline-flex rounded-xl border border-zinc-200 bg-white p-1 shadow-sm">
          <button
            type="button"
            onClick={() => {
              setDirection('to-pdf');
              resetSelection();
            }}
            className={`rounded-lg px-4 py-2 text-xs font-bold transition sm:text-sm ${
              direction === 'to-pdf'
                ? 'bg-zinc-900 text-white shadow-sm'
                : 'text-zinc-600 hover:text-zinc-900'
            }`}
          >
            Convert to PDF
          </button>
          <button
            type="button"
            onClick={() => {
              setDirection('from-pdf');
              resetSelection();
            }}
            className={`rounded-lg px-4 py-2 text-xs font-bold transition sm:text-sm ${
              direction === 'from-pdf'
                ? 'bg-zinc-900 text-white shadow-sm'
                : 'text-zinc-600 hover:text-zinc-900'
            }`}
          >
            Convert from PDF
          </button>
        </div>
      </div>

      <ErrorBanner message={error} onDismiss={() => setError('')} />

      {doneMsg && (
        <div className="mb-4 flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-800">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
          <span>{doneMsg}</span>
        </div>
      )}

      {/* Format Picker Grid */}
      {direction === 'to-pdf' ? (
        <div className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {TO_PDF_PRESETS.map(({ id, label, ext, icon: Icon, accent }) => {
            const active = toPdfKind === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setToPdfKind(id);
                  resetSelection();
                }}
                className={`flex flex-col items-start rounded-2xl border p-4 text-left transition ${
                  active
                    ? 'border-studio-600 bg-white ring-2 ring-studio-500/20'
                    : 'border-zinc-200 bg-white hover:border-zinc-300'
                }`}
              >
                <div className={`flex h-9 w-9 items-center justify-center rounded-xl ${accent}`}>
                  <Icon className="h-4 w-4" />
                </div>
                <span className="mt-3 text-sm font-bold text-zinc-900">{label}</span>
                <span className="mt-0.5 text-xs text-zinc-500">{ext}</span>
              </button>
            );
          })}
        </div>
      ) : (
        <div className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {FROM_PDF_TARGETS.map(({ id, label, desc, icon: Icon, accent }) => {
            const active = fromPdfTarget === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setFromPdfTarget(id);
                  setDoneMsg('');
                }}
                className={`flex flex-col items-start rounded-2xl border p-4 text-left transition ${
                  active
                    ? 'border-studio-600 bg-white ring-2 ring-studio-500/20'
                    : 'border-zinc-200 bg-white hover:border-zinc-300'
                }`}
              >
                <div className={`flex h-9 w-9 items-center justify-center rounded-xl ${accent}`}>
                  <Icon className="h-4 w-4" />
                </div>
                <span className="mt-3 text-sm font-bold text-zinc-900">{label}</span>
                <span className="mt-1 text-xs leading-relaxed text-zinc-500">{desc}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* Upload & Options Card */}
      <div className="rounded-2xl border border-zinc-200 bg-white p-6 shadow-sm">
        <input
          ref={fileInputRef}
          type="file"
          accept={direction === 'to-pdf' ? activeToPreset.accept : 'application/pdf,.pdf'}
          multiple={direction === 'to-pdf' && activeToPreset.multiple}
          className="hidden"
          onChange={(e) => {
            handleFilesPicked(e.target.files);
            e.target.value = '';
          }}
        />

        <div
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            handleFilesPicked(e.dataTransfer.files);
          }}
          onClick={() => fileInputRef.current?.click()}
          className="flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-zinc-300 bg-stone-50 px-6 py-10 text-center transition hover:border-studio-500 hover:bg-studio-50/40"
        >
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-zinc-900 text-studio-400 shadow">
            <Upload className="h-5 w-5" />
          </div>
          <p className="mt-3 text-sm font-bold text-zinc-900">
            {direction === 'to-pdf'
              ? `Drop ${activeToPreset.ext} file${activeToPreset.multiple ? 's' : ''} here or click to browse`
              : 'Drop a PDF file here or click to browse'}
          </p>
          <p className="mt-1 text-xs text-zinc-500">
            Processed 100% locally in your browser — files never leave your device
          </p>
        </div>

        {/* Selected Files List */}
        {selectedFiles.length > 0 && (
          <div className="mt-5 space-y-2">
            <div className="flex items-center justify-between text-xs font-semibold text-zinc-500">
              <span>Selected ({selectedFiles.length})</span>
              <button
                type="button"
                onClick={resetSelection}
                className="text-rose-600 hover:underline"
              >
                Clear
              </button>
            </div>
            {selectedFiles.map((f, idx) => (
              <div
                key={`${f.name}_${idx}`}
                className="flex items-center justify-between rounded-xl border border-zinc-200 bg-stone-50 px-3.5 py-2.5 text-sm"
              >
                <div className="min-w-0">
                  <p className="truncate font-semibold text-zinc-900">{f.name}</p>
                  <p className="text-xs text-zinc-500">{formatBytes(f.size)}</p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setSelectedFiles((prev) => prev.filter((_, i) => i !== idx))
                  }
                  className="rounded-lg p-1.5 text-zinc-400 hover:bg-rose-50 hover:text-rose-600"
                  title="Remove file"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>
        )}

        {/* Conversion Options */}
        <div className="mt-5 flex flex-wrap items-center justify-between gap-4 border-t border-zinc-100 pt-5">
          {direction === 'to-pdf' ? (
            <label className="flex items-center gap-2 text-xs font-semibold text-zinc-700">
              Page Size
              <select
                value={pageSize}
                onChange={(e) => setPageSize(e.target.value)}
                className="rounded-lg border border-zinc-300 bg-stone-50 px-2.5 py-1.5 text-xs font-semibold text-zinc-900 outline-none focus:border-studio-500"
              >
                <option value="a4">A4 (Standard)</option>
                <option value="letter">US Letter</option>
                {toPdfKind === 'images' && <option value="fit">Fit to Image Size</option>}
              </select>
            </label>
          ) : fromPdfTarget === 'png' || fromPdfTarget === 'jpg' ? (
            <label className="flex items-center gap-2 text-xs font-semibold text-zinc-700">
              Image Resolution
              <select
                value={imageScale}
                onChange={(e) => setImageScale(Number(e.target.value))}
                className="rounded-lg border border-zinc-300 bg-stone-50 px-2.5 py-1.5 text-xs font-semibold text-zinc-900 outline-none focus:border-studio-500"
              >
                <option value={1.5}>Standard (108 DPI)</option>
                <option value={2}>High Quality (144 DPI)</option>
                <option value={3}>Print Quality (216 DPI)</option>
              </select>
            </label>
          ) : (
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-zinc-700">
              <input
                type="checkbox"
                checked={enableOcr}
                onChange={(e) => setEnableOcr(e.target.checked)}
                className="h-4 w-4 rounded border-zinc-300 accent-studio-600"
              />
              <ScanText className="h-4 w-4 text-studio-600" />
              Auto-OCR scanned / JPG PDFs before converting
            </label>
          )}

          <button
            type="button"
            onClick={handleConvert}
            disabled={selectedFiles.length === 0 || Boolean(loadingMsg)}
            className="inline-flex items-center gap-2 rounded-xl bg-zinc-900 px-5 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-studio-600 disabled:cursor-not-allowed disabled:opacity-45"
          >
            <Download className="h-4 w-4" />
            {loadingMsg
              ? 'Converting...'
              : direction === 'to-pdf'
              ? 'Convert to PDF'
              : `Convert to ${fromPdfTarget.toUpperCase()}`}
          </button>
        </div>
      </div>
    </main>
  );
}
