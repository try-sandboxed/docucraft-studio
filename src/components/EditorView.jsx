import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  Eraser,
  FileText,
  Highlighter,
  Italic,
  Maximize2,
  MousePointer2,
  PanelLeft,
  PenLine,
  Redo2,
  RotateCw,
  ScanText,
  Shapes,
  Sparkles,
  Square,
  Stamp,
  Trash2,
  Type,
  Undo2,
  Upload,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import DropZone from './DropZone';
import ErrorBanner from './ErrorBanner';
import SpinnerOverlay from './SpinnerOverlay';
import SignatureModal from './SignatureModal';
import PageThumbnailRail from './PageThumbnailRail';
import {
  extractEditableTextBlocks,
  loadPdfFromFile,
  renderPageToCanvas,
} from '../lib/pdfjs';
import {
  OCR_LANGUAGES,
  mergeNativeAndOcrBlocks,
  pageNeedsAutoOcr,
  runPageOcr,
} from '../lib/ocrEngine';
import { DOCUMENT_FONTS, getFontCss, sampleRegionAppearance } from '../lib/styleMatcher';
import { exportEditedPdf } from '../lib/pdfExport';
import { downloadBlob, withSuffix } from '../lib/download';

const TOOLS = [
  { id: 'edit-text', label: 'Edit Text', icon: FileText, hint: 'Click any existing or scanned text to edit seamlessly' },
  { id: 'select', label: 'Select', icon: MousePointer2, hint: 'Move, resize, or delete items' },
  { id: 'text', label: 'Add Text', icon: Type, hint: 'Click anywhere on page to add text' },
  { id: 'whiteout', label: 'Whiteout', icon: Eraser, hint: 'Drag to cover or redact an area' },
  { id: 'pen', label: 'Pen', icon: PenLine, hint: 'Draw freehand ink strokes' },
  { id: 'highlighter', label: 'Highlight', icon: Highlighter, hint: 'Highlight passages in translucent color' },
  { id: 'shape', label: 'Shapes', icon: Shapes, hint: 'Drag to draw rectangles, ellipses, lines, or arrows' },
  { id: 'signature', label: 'Sign / Img', icon: Square, hint: 'Draw, type, or upload a signature or image' },
  { id: 'stamp', label: 'Stamp', icon: Stamp, hint: 'Place a crisp document stamp' },
];

const WEIGHT_OPTIONS = [
  { value: 400, label: 'Regular (400)' },
  { value: 500, label: 'Medium (500)' },
  { value: 600, label: 'SemiBold (600)' },
  { value: 700, label: 'Bold (700)' },
];

const QUICK_STAMPS = [
  { label: 'APPROVED', color: '#059669' },
  { label: 'CONFIDENTIAL', color: '#dc2626' },
  { label: 'DRAFT', color: '#d97706' },
  { label: 'PAID', color: '#0d9488' },
  { label: 'REVIEWED', color: '#2563eb' },
  { label: 'VOID', color: '#52525b' },
];

function uid(prefix = 'ann') {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function createStampDataUrl(label, color) {
  const canvas = document.createElement('canvas');
  canvas.width = 460;
  canvas.height = 136;
  const ctx = canvas.getContext('2d');

  ctx.strokeStyle = color;
  ctx.lineWidth = 8;
  ctx.strokeRect(12, 12, 436, 112);

  ctx.lineWidth = 2.5;
  ctx.strokeRect(22, 22, 416, 92);

  ctx.fillStyle = color;
  ctx.font = '800 50px "Plus Jakarta Sans", Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, 230, 70);

  return {
    dataUrl: canvas.toDataURL('image/png'),
    aspectRatio: canvas.width / canvas.height,
  };
}

export default function EditorView({ initialFile }) {
  const [pdfState, setPdfState] = useState(null);
  const [pages, setPages] = useState([]);
  const [currentPageIdx, setCurrentPageIdx] = useState(0);
  const [zoom, setZoom] = useState(1.2);
  const [pageDims, setPageDims] = useState({ width: 612, height: 792 });
  const [showThumbRail, setShowThumbRail] = useState(true);

  const [tool, setTool] = useState('edit-text');
  const [selectedId, setSelectedId] = useState(null);
  const [sigModalOpen, setSigModalOpen] = useState(false);
  const [stampMenuOpen, setStampMenuOpen] = useState(false);

  // Annotation defaults & precision style controls
  const [textDefaults, setTextDefaults] = useState({
    fontSize: 13,
    fontFamily: 'arial',
    fontWeight: 400,
    italic: false,
    color: '#18181b',
    letterSpacing: 0,
    scaleX: 1,
    baselineOffset: 0,
  });
  const [whiteoutColor, setWhiteoutColor] = useState('#ffffff');
  const [penColor, setPenColor] = useState('#0f766e');
  const [penWidth, setPenWidth] = useState(3);
  const [highlighterColor, setHighlighterColor] = useState('#fde047');
  const [shapeType, setShapeType] = useState('rect');
  const [shapeColor, setShapeColor] = useState('#0f766e');
  const [shapeWidth, setShapeWidth] = useState(2.5);
  const [shapeFill, setShapeFill] = useState('transparent');

  // Annotations history for Undo / Redo
  const [annotationsByPageId, setAnnotationsByPageId] = useState({});
  const [historyPast, setHistoryPast] = useState([]);
  const [historyFuture, setHistoryFuture] = useState([]);

  // Native & OCR detected text blocks
  const [nativeBlocks, setNativeBlocks] = useState([]);
  const [ocrBlocksByKey, setOcrBlocksByKey] = useState({});
  const ocrBlocksRef = useRef({});
  const [ocrLang, setOcrLang] = useState('eng');
  const [ocrGranularity, setOcrGranularity] = useState('phrase');
  const [showTextBoxes, setShowTextBoxes] = useState(true);
  const [ocrRunning, setOcrRunning] = useState(false);
  const [ocrProgress, setOcrProgress] = useState({ status: '', progress: 0 });
  const autoOcrAttemptedRef = useRef(new Set());

  // Live drawing / dragging state
  const [draftRect, setDraftRect] = useState(null);
  const [draftStroke, setDraftStroke] = useState(null);
  const [dragOp, setDragOp] = useState(null);

  const [loadingMsg, setLoadingMsg] = useState('');
  const [error, setError] = useState('');

  const canvasRef = useRef(null);
  const overlayRef = useRef(null);
  const viewportWrapRef = useRef(null);
  const fileReplaceInputRef = useRef(null);

  const currentPage = pages[currentPageIdx] || null;
  const currentPageId = currentPage?.id || '';
  const currentAnnotations = useMemo(
    () => (currentPageId ? annotationsByPageId[currentPageId] || [] : []),
    [annotationsByPageId, currentPageId]
  );

  const selectedAnnotation = useMemo(
    () => currentAnnotations.find((a) => a.id === selectedId) || null,
    [currentAnnotations, selectedId]
  );

  const ocrCacheKey = currentPage
    ? `${currentPage.id}_${currentPage.rotation}_${ocrLang}_${ocrGranularity}`
    : '';

  const mergedTextBlocks = useMemo(() => {
    const ocrBlocks = ocrCacheKey ? ocrBlocksByKey[ocrCacheKey] || [] : [];
    return mergeNativeAndOcrBlocks(nativeBlocks, ocrBlocks);
  }, [nativeBlocks, ocrBlocksByKey, ocrCacheKey]);

  const commitAnnotations = useCallback((updater) => {
    setAnnotationsByPageId((prev) => {
      const next = typeof updater === 'function' ? updater(prev) : updater;
      if (next === prev) return prev;
      setHistoryPast((past) => [...past.slice(-39), prev]);
      setHistoryFuture([]);
      return next;
    });
  }, []);

  const updateAnnotation = useCallback(
    (annId, patch, recordHistory = false) => {
      if (!currentPageId) return;
      const applyPatch = (prev) => ({
        ...prev,
        [currentPageId]: (prev[currentPageId] || []).map((a) =>
          a.id === annId ? { ...a, ...patch } : a
        ),
      });
      if (recordHistory) {
        commitAnnotations(applyPatch);
      } else {
        setAnnotationsByPageId(applyPatch);
      }
    },
    [currentPageId, commitAnnotations]
  );

  const deleteAnnotation = useCallback(
    (annId) => {
      if (!currentPageId) return;
      commitAnnotations((prev) => ({
        ...prev,
        [currentPageId]: (prev[currentPageId] || []).filter((a) => a.id !== annId),
      }));
      setSelectedId((cur) => (cur === annId ? null : cur));
    },
    [currentPageId, commitAnnotations]
  );

  const handleUndo = useCallback(() => {
    setHistoryPast((past) => {
      if (past.length === 0) return past;
      const previous = past[past.length - 1];
      setAnnotationsByPageId((current) => {
        setHistoryFuture((future) => [current, ...future.slice(0, 39)]);
        return previous;
      });
      return past.slice(0, -1);
    });
  }, []);

  const handleRedo = useCallback(() => {
    setHistoryFuture((future) => {
      if (future.length === 0) return future;
      const next = future[0];
      setAnnotationsByPageId((current) => {
        setHistoryPast((past) => [...past.slice(-39), current]);
        return next;
      });
      return future.slice(1);
    });
  }, []);

  // Load PDF document
  const openFile = useCallback(async (file) => {
    if (!file) return;
    setError('');
    setLoadingMsg('Loading PDF locally in your browser...');
    try {
      const loaded = await loadPdfFromFile(file);
      const initialPages = Array.from({ length: loaded.numPages }, (_, idx) => ({
        id: `page_${idx + 1}_${Date.now()}`,
        originalIndex: idx,
        rotation: 0,
        deleted: false,
        isBlank: false,
      }));
      setPdfState(loaded);
      setPages(initialPages);
      setCurrentPageIdx(0);
      setAnnotationsByPageId({});
      setHistoryPast([]);
      setHistoryFuture([]);
      setSelectedId(null);
      setNativeBlocks([]);
      ocrBlocksRef.current = {};
      setOcrBlocksByKey({});
      autoOcrAttemptedRef.current = new Set();
      setTool('edit-text');
    } catch (err) {
      setError(err.message || 'Unable to open PDF.');
    } finally {
      setLoadingMsg('');
    }
  }, []);

  useEffect(() => {
    if (initialFile) {
      openFile(initialFile);
    }
  }, [initialFile, openFile]);

  // Trigger OCR for current page
  const triggerOcrForCurrentPage = useCallback(
    async (langOverride, granOverride) => {
      if (!pdfState?.pdfDoc || !currentPage || currentPage.isBlank) return;
      const targetLang = langOverride || ocrLang;
      const targetGran = granOverride || ocrGranularity;
      const key = `${currentPage.id}_${currentPage.rotation}_${targetLang}_${targetGran}`;

      setOcrRunning(true);
      setOcrProgress({ status: 'Starting OCR engine...', progress: 0.05 });
      setError('');

      try {
        const blocks = await runPageOcr(
          pdfState.pdfDoc,
          currentPage.originalIndex + 1,
          currentPage.rotation,
          targetLang,
          (prog) => setOcrProgress(prog),
          targetGran
        );
        ocrBlocksRef.current = { ...ocrBlocksRef.current, [key]: blocks };
        setOcrBlocksByKey((prev) => ({ ...prev, [key]: blocks }));
      } catch (err) {
        setError(
          `OCR scan failed: ${err?.message || 'Could not initialize OCR language model. Check your internet connection once to cache the model.'}`
        );
      } finally {
        setOcrRunning(false);
        setOcrProgress({ status: '', progress: 0 });
      }
    },
    [pdfState, currentPage, ocrLang, ocrGranularity]
  );

  // Render active page + extract native text blocks + auto-OCR scanned pages
  useEffect(() => {
    if (!currentPage || !canvasRef.current) return undefined;
    let cancelled = false;

    const runRender = async () => {
      if (currentPage.isBlank) {
        const w = currentPage.blankWidth || 612;
        const h = currentPage.blankHeight || 792;
        const isRot = currentPage.rotation === 90 || currentPage.rotation === 270;
        const dispW = isRot ? h : w;
        const dispH = isRot ? w : h;
        const canvas = canvasRef.current;
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        canvas.width = Math.floor(dispW * zoom * dpr);
        canvas.height = Math.floor(dispH * zoom * dpr);
        canvas.style.width = `${dispW * zoom}px`;
        canvas.style.height = `${dispH * zoom}px`;
        const ctx = canvas.getContext('2d');
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, dispW * zoom, dispH * zoom);
        setPageDims({ width: dispW, height: dispH });
        setNativeBlocks([]);
        return;
      }

      if (!pdfState?.pdfDoc) return;

      try {
        const info = await renderPageToCanvas(
          pdfState.pdfDoc,
          currentPage.originalIndex + 1,
          canvasRef.current,
          zoom,
          currentPage.rotation
        );
        if (cancelled || !info) return;

        setPageDims({ width: info.displayWidth, height: info.displayHeight });

        const extracted = await extractEditableTextBlocks(
          pdfState.pdfDoc,
          currentPage.originalIndex + 1,
          currentPage.rotation,
          canvasRef.current
        );
        if (cancelled) return;
        setNativeBlocks(extracted);

        // Automatic high-accuracy OCR when page is scanned / JPG-converted
        const autoKey = `${currentPage.id}_${currentPage.rotation}_${ocrLang}_${ocrGranularity}`;
        if (
          pageNeedsAutoOcr(extracted) &&
          !ocrBlocksRef.current[autoKey] &&
          !autoOcrAttemptedRef.current.has(autoKey)
        ) {
          autoOcrAttemptedRef.current.add(autoKey);
          triggerOcrForCurrentPage(ocrLang, ocrGranularity);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err.message || 'Failed to render PDF page.');
        }
      }
    };

    runRender();
    return () => {
      cancelled = true;
    };
  }, [
    pdfState,
    currentPage,
    zoom,
    ocrLang,
    ocrGranularity,
    triggerOcrForCurrentPage,
  ]);

  // Keyboard shortcuts (Undo, Redo, Delete)
  useEffect(() => {
    const onKeyDown = (e) => {
      const tag = document.activeElement?.tagName?.toLowerCase();
      const isTyping = tag === 'input' || tag === 'textarea' || tag === 'select';

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        if (isTyping) return;
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'y') {
        if (isTyping) return;
        e.preventDefault();
        handleRedo();
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && selectedId && !isTyping) {
        e.preventDefault();
        deleteAnnotation(selectedId);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleUndo, handleRedo, selectedId, deleteAnnotation]);

  // Fit page width to viewport
  const handleFitWidth = () => {
    if (!viewportWrapRef.current || !pageDims.width) return;
    const avail = viewportWrapRef.current.clientWidth - 64;
    if (avail > 200) {
      setZoom(Math.max(0.5, Math.min(2.5, Number((avail / pageDims.width).toFixed(2)))));
    }
  };

  // Start inline editing of an existing native or OCR text block
  const handleStartEditExistingBlock = (block) => {
    if (!currentPageId) return;
    const existing = currentAnnotations.find(
      (a) => a.type === 'text-replace' && a.blockId === block.blockId
    );
    if (existing) {
      setSelectedId(existing.id);
      return;
    }

    const newAnn = {
      id: uid('rep'),
      type: 'text-replace',
      blockId: block.blockId,
      origX: block.x,
      origY: block.y,
      origWidth: block.width,
      origHeight: block.height,
      x: block.x,
      y: block.y,
      width: block.width,
      height: block.height,
      textX: block.textX ?? block.x,
      baselineY: block.baselineY ?? (block.y + (block.height || 0.02) * 0.84),
      text: block.text,
      fontSize: block.fontSize || 12,
      fontFamily: block.fontFamily || 'arial',
      fontWeight: block.fontWeight || (block.bold ? 700 : 400),
      bold: Boolean(block.bold),
      italic: Boolean(block.italic),
      color: block.textColor || '#18181b',
      bgColor: block.bgColor || '#ffffff',
      bgBottomColor: block.bgBottomColor || block.bgColor || '#ffffff',
      scanMatch: Boolean(block.scanMatch),
      letterSpacing: 0,
      scaleX: block.scaleX ?? 1,
      baselineOffset: 0,
      source: block.source || 'native',
    };

    commitAnnotations((prev) => ({
      ...prev,
      [currentPageId]: [...(prev[currentPageId] || []), newAnn],
    }));
    setSelectedId(newAnn.id);
  };

  // Convert pointer event to normalized [0..1] page coordinates
  const getNormalizedPoint = (e) => {
    const el = overlayRef.current;
    if (!el) return { x: 0, y: 0 };
    const rect = el.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width))),
      y: Math.max(0, Math.min(1, (e.clientY - rect.top) / Math.max(1, rect.height))),
    };
  };

  const handleOverlayPointerDown = (e) => {
    if (e.target !== overlayRef.current) return;
    if (!currentPageId) return;

    const pt = getNormalizedPoint(e);

    if (tool === 'text') {
      const ann = {
        id: uid('txt'),
        type: 'text',
        x: Math.min(0.85, pt.x),
        y: Math.min(0.92, pt.y),
        text: 'Type here...',
        fontSize: textDefaults.fontSize,
        fontFamily: textDefaults.fontFamily,
        fontWeight: textDefaults.fontWeight,
        bold: textDefaults.fontWeight >= 600,
        italic: textDefaults.italic,
        color: textDefaults.color,
        letterSpacing: textDefaults.letterSpacing,
        bgColor: 'transparent',
      };
      commitAnnotations((prev) => ({
        ...prev,
        [currentPageId]: [...(prev[currentPageId] || []), ann],
      }));
      setSelectedId(ann.id);
      return;
    }

    if (tool === 'whiteout' || tool === 'shape' || tool === 'edit-text') {
      overlayRef.current?.setPointerCapture(e.pointerId);
      setSelectedId(null);
      setDraftRect({ startX: pt.x, startY: pt.y, curX: pt.x, curY: pt.y });
      return;
    }

    if (tool === 'pen' || tool === 'highlighter') {
      overlayRef.current?.setPointerCapture(e.pointerId);
      setSelectedId(null);
      setDraftStroke({
        points: [pt],
        color: tool === 'highlighter' ? highlighterColor : penColor,
        strokeWidth: tool === 'highlighter' ? 16 : penWidth,
        opacity: tool === 'highlighter' ? 0.36 : 1,
      });
      return;
    }

    setSelectedId(null);
  };

  const handleOverlayPointerMove = (e) => {
    if (draftRect) {
      const pt = getNormalizedPoint(e);
      setDraftRect((prev) => (prev ? { ...prev, curX: pt.x, curY: pt.y } : null));
      return;
    }

    if (draftStroke) {
      const pt = getNormalizedPoint(e);
      setDraftStroke((prev) => (prev ? { ...prev, points: [...prev.points, pt] } : null));
      return;
    }

    if (dragOp) {
      const pt = getNormalizedPoint(e);
      const dx = pt.x - dragOp.startPt.x;
      const dy = pt.y - dragOp.startPt.y;

      if (dragOp.mode === 'move') {
        const nextX = Math.max(0, Math.min(0.98, dragOp.orig.x + dx));
        const nextY = Math.max(0, Math.min(0.98, dragOp.orig.y + dy));
        if (dragOp.orig.type === 'shape' && (dragOp.orig.shapeType === 'line' || dragOp.orig.shapeType === 'arrow')) {
          updateAnnotation(dragOp.id, {
            x: nextX,
            y: nextY,
            x1: (dragOp.orig.x1 ?? dragOp.orig.x) + dx,
            y1: (dragOp.orig.y1 ?? dragOp.orig.y) + dy,
            x2: (dragOp.orig.x2 ?? dragOp.orig.x + dragOp.orig.width) + dx,
            y2: (dragOp.orig.y2 ?? dragOp.orig.y + dragOp.orig.height) + dy,
          });
        } else if (dragOp.orig.type === 'text-replace') {
          updateAnnotation(dragOp.id, {
            x: nextX,
            y: nextY,
            textX: Math.max(0, Math.min(0.98, (dragOp.orig.textX ?? dragOp.orig.x) + dx)),
            baselineY: Math.max(0, Math.min(0.99, (dragOp.orig.baselineY ?? dragOp.orig.y) + dy)),
          });
        } else {
          updateAnnotation(dragOp.id, { x: nextX, y: nextY });
        }
      } else if (dragOp.mode === 'resize') {
        const nextW = Math.max(0.025, Math.min(1 - dragOp.orig.x, dragOp.orig.width + dx));
        let nextH = Math.max(0.02, Math.min(1 - dragOp.orig.y, dragOp.orig.height + dy));
        if (dragOp.orig.type === 'image' && dragOp.orig.aspectRatio) {
          const pageRatio = pageDims.width / Math.max(1, pageDims.height);
          nextH = Math.max(0.02, (nextW * pageRatio) / dragOp.orig.aspectRatio);
        }
        updateAnnotation(dragOp.id, { width: nextW, height: nextH });
      }
    }
  };

  const handleOverlayPointerUp = () => {
    if (draftRect && currentPageId) {
      const x = Math.min(draftRect.startX, draftRect.curX);
      const y = Math.min(draftRect.startY, draftRect.curY);
      const width = Math.abs(draftRect.curX - draftRect.startX);
      const height = Math.abs(draftRect.curY - draftRect.startY);

      if (width > 0.008 || height > 0.008) {
        if (tool === 'edit-text') {
          // Manual drag-to-edit region: auto-samples paper gradient & ink so ANY spot is editable
          const boxW = Math.max(0.02, width);
          const boxH = Math.max(0.014, height);
          const appearance = sampleRegionAppearance(canvasRef.current, x, y, boxW, boxH);
          const estPt = Math.max(8, Math.min(48, Math.round((boxH * pageDims.height * 0.78) * 2) / 2));
          const ann = {
            id: uid('rep'),
            type: 'text-replace',
            blockId: null,
            origX: x,
            origY: y,
            origWidth: boxW,
            origHeight: boxH,
            x,
            y,
            width: boxW,
            height: boxH,
            textX: x,
            baselineY: y + boxH * 0.82,
            text: '',
            fontSize: estPt,
            fontFamily: textDefaults.fontFamily || 'calibri',
            fontWeight: appearance.estimatedWeight || 400,
            bold: (appearance.estimatedWeight || 400) >= 600,
            italic: false,
            color: appearance.textColor || '#18181b',
            bgColor: appearance.bgColor || '#ffffff',
            bgBottomColor: appearance.bgBottomColor || appearance.bgColor || '#ffffff',
            scanMatch: true,
            letterSpacing: 0,
            scaleX: 1,
            baselineOffset: 0,
            source: 'manual',
          };
          commitAnnotations((prev) => ({
            ...prev,
            [currentPageId]: [...(prev[currentPageId] || []), ann],
          }));
          setSelectedId(ann.id);
        } else if (tool === 'whiteout') {
          const ann = {
            id: uid('wo'),
            type: 'whiteout',
            x,
            y,
            width: Math.max(0.015, width),
            height: Math.max(0.015, height),
            color: whiteoutColor,
          };
          commitAnnotations((prev) => ({
            ...prev,
            [currentPageId]: [...(prev[currentPageId] || []), ann],
          }));
          setSelectedId(ann.id);
        } else if (tool === 'shape') {
          const ann = {
            id: uid('shp'),
            type: 'shape',
            shapeType,
            x,
            y,
            width: Math.max(0.015, width),
            height: Math.max(0.015, height),
            x1: draftRect.startX,
            y1: draftRect.startY,
            x2: draftRect.curX,
            y2: draftRect.curY,
            color: shapeColor,
            strokeWidth: shapeWidth,
            fillColor: shapeFill,
          };
          commitAnnotations((prev) => ({
            ...prev,
            [currentPageId]: [...(prev[currentPageId] || []), ann],
          }));
          setSelectedId(ann.id);
        }
      }
      setDraftRect(null);
    }

    if (draftStroke && currentPageId) {
      if (draftStroke.points.length >= 2) {
        const ann = {
          id: uid('drw'),
          type: 'draw',
          points: draftStroke.points,
          color: draftStroke.color,
          strokeWidth: draftStroke.strokeWidth,
          opacity: draftStroke.opacity,
        };
        commitAnnotations((prev) => ({
          ...prev,
          [currentPageId]: [...(prev[currentPageId] || []), ann],
        }));
      }
      setDraftStroke(null);
    }

    if (dragOp) {
      setHistoryPast((past) => [...past.slice(-39), dragOp.snapshot]);
      setHistoryFuture([]);
      setDragOp(null);
    }
  };

  const beginDragAnnotation = (e, ann, mode = 'move') => {
    e.stopPropagation();
    setSelectedId(ann.id);
    const startPt = getNormalizedPoint(e);
    setDragOp({
      id: ann.id,
      mode,
      startPt,
      orig: { ...ann },
      snapshot: annotationsByPageId,
    });
  };

  // Insert signature or image from modal
  const handleInsertSignatureOrImage = ({ dataUrl, aspectRatio, widthRatio }) => {
    if (!currentPageId) return;
    const w = widthRatio || 0.26;
    const pageRatio = pageDims.width / Math.max(1, pageDims.height);
    const h = Math.max(0.04, Math.min(0.45, (w * pageRatio) / (aspectRatio || 2)));
    const ann = {
      id: uid('img'),
      type: 'image',
      x: 0.35,
      y: 0.38,
      width: w,
      height: h,
      aspectRatio: aspectRatio || 2,
      dataUrl,
    };
    commitAnnotations((prev) => ({
      ...prev,
      [currentPageId]: [...(prev[currentPageId] || []), ann],
    }));
    setSelectedId(ann.id);
    setTool('select');
  };

  const handlePlaceStamp = (label, color) => {
    const { dataUrl, aspectRatio } = createStampDataUrl(label, color);
    handleInsertSignatureOrImage({ dataUrl, aspectRatio, widthRatio: 0.25 });
    setStampMenuOpen(false);
  };

  // Page management handlers
  const handleRotatePage = (idx) => {
    setPages((prev) =>
      prev.map((p, i) => (i === idx ? { ...p, rotation: (p.rotation + 90) % 360 } : p))
    );
  };

  const handleToggleDeletePage = (idx) => {
    setPages((prev) =>
      prev.map((p, i) => (i === idx ? { ...p, deleted: !p.deleted } : p))
    );
  };

  const handleDuplicatePage = (idx) => {
    setPages((prev) => {
      const target = prev[idx];
      if (!target) return prev;
      const copy = { ...target, id: uid('page'), deleted: false };
      const next = [...prev];
      next.splice(idx + 1, 0, copy);
      return next;
    });
  };

  const handleMovePage = (fromIdx, toIdx) => {
    if (toIdx < 0 || toIdx >= pages.length) return;
    setPages((prev) => {
      const next = [...prev];
      const [moved] = next.splice(fromIdx, 1);
      next.splice(toIdx, 0, moved);
      return next;
    });
    setCurrentPageIdx(toIdx);
  };

  const handleInsertBlankPage = () => {
    const blank = {
      id: uid('blank'),
      originalIndex: -1,
      rotation: 0,
      deleted: false,
      isBlank: true,
      blankWidth: pageDims.width || 612,
      blankHeight: pageDims.height || 792,
    };
    setPages((prev) => {
      const next = [...prev];
      next.splice(currentPageIdx + 1, 0, blank);
      return next;
    });
    setCurrentPageIdx((idx) => idx + 1);
  };

  // Export final PDF
  const handleExportPdf = async () => {
    if (!pdfState) return;
    setError('');
    setLoadingMsg('Rendering high-DPI seamless edits & packaging PDF...');
    try {
      const bytes = await exportEditedPdf(
        pdfState.originalBytes,
        pages,
        annotationsByPageId
      );
      const outName = withSuffix(pdfState.fileName, 'edited');
      downloadBlob(bytes, outName);
    } catch (err) {
      setError(err.message || 'Failed to export edited PDF.');
    } finally {
      setLoadingMsg('');
    }
  };

  // Apply style change to selected text annotation OR default text settings
  const applyTextStyleChange = (patch) => {
    if (
      selectedAnnotation &&
      (selectedAnnotation.type === 'text-replace' || selectedAnnotation.type === 'text')
    ) {
      updateAnnotation(selectedAnnotation.id, patch, true);
    }
    setTextDefaults((prev) => ({ ...prev, ...patch }));
  };

  const activeTextProps =
    selectedAnnotation &&
    (selectedAnnotation.type === 'text-replace' || selectedAnnotation.type === 'text')
      ? selectedAnnotation
      : textDefaults;

  const renderedW = pageDims.width * zoom;
  const renderedH = pageDims.height * zoom;
  const ocrBlockCount = mergedTextBlocks.filter((b) => b.source === 'ocr').length;
  const nativeBlockCount = mergedTextBlocks.filter((b) => b.source === 'native').length;

  // Empty state: Drop a PDF to enter Studio
  if (!pdfState) {
    return (
      <main className="mx-auto max-w-3xl px-4 py-12 sm:px-6">
        {loadingMsg && <SpinnerOverlay message={loadingMsg} />}
        <div className="mb-6 text-center">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-studio-500/10 px-3 py-1 text-xs font-semibold text-studio-700">
            <Sparkles className="h-3.5 w-3.5" />
            Seamless Font Matching + Automatic OCR
          </span>
          <h1 className="mt-3 text-3xl font-extrabold tracking-tight text-zinc-900">
            Open a PDF in DocuCraft Studio
          </h1>
          <p className="mt-2 text-sm text-zinc-600">
            Edit native text or scanned JPG-to-PDF documents inline with automatic font, ink, and paper blending.
          </p>
        </div>

        <ErrorBanner message={error} onDismiss={() => setError('')} />

        <DropZone
          onFiles={(files) => openFile(files[0])}
          label="Drop your PDF document here to start editing"
          sublabel="Supports native PDFs & scanned/JPG PDFs via automatic client-side OCR"
        />
      </main>
    );
  }

  return (
    <div className="flex h-[calc(100vh-3.5rem)] flex-col overflow-hidden bg-stone-100">
      {loadingMsg && <SpinnerOverlay message={loadingMsg} />}

      {/* Primary Dark Studio Action & Tool Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800 bg-zinc-900 px-3 py-2 text-zinc-100">
        {/* Left: Rail toggle + Tools */}
        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            onClick={() => setShowThumbRail((v) => !v)}
            title="Toggle page thumbnails"
            className={`rounded-lg p-1.5 transition ${
              showThumbRail
                ? 'bg-zinc-800 text-studio-400'
                : 'text-zinc-400 hover:bg-zinc-800 hover:text-white'
            }`}
          >
            <PanelLeft className="h-4 w-4" />
          </button>

          <div className="mx-1 h-5 w-px bg-zinc-800" />

          {TOOLS.map(({ id, label, icon: Icon, hint }) => {
            const active = tool === id;
            return (
              <div key={id} className="relative">
                <button
                  type="button"
                  title={hint}
                  onClick={() => {
                    if (id === 'signature') {
                      setSigModalOpen(true);
                      return;
                    }
                    if (id === 'stamp') {
                      setStampMenuOpen((o) => !o);
                      return;
                    }
                    setStampMenuOpen(false);
                    setTool(id);
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${
                    active
                      ? 'bg-studio-600 text-white shadow-sm'
                      : 'text-zinc-300 hover:bg-zinc-800 hover:text-white'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span className="hidden xl:inline">{label}</span>
                </button>

                {id === 'stamp' && stampMenuOpen && (
                  <div className="absolute left-0 top-full z-40 mt-1.5 w-44 rounded-xl border border-zinc-700 bg-zinc-900 p-1.5 shadow-2xl">
                    {QUICK_STAMPS.map((st) => (
                      <button
                        key={st.label}
                        type="button"
                        onClick={() => handlePlaceStamp(st.label, st.color)}
                        className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs font-bold hover:bg-zinc-800"
                        style={{ color: st.color }}
                      >
                        {st.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Right: Undo/Redo, OCR controls, Replace File, Download */}
        <div className="flex flex-wrap items-center gap-1.5">
          <div className="flex items-center rounded-lg border border-zinc-800 bg-zinc-950/60 p-0.5">
            <button
              type="button"
              onClick={handleUndo}
              disabled={historyPast.length === 0}
              title="Undo (Ctrl+Z)"
              className="rounded-md p-1.5 text-zinc-300 hover:bg-zinc-800 hover:text-white disabled:opacity-30"
            >
              <Undo2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={handleRedo}
              disabled={historyFuture.length === 0}
              title="Redo (Ctrl+Y)"
              className="rounded-md p-1.5 text-zinc-300 hover:bg-zinc-800 hover:text-white disabled:opacity-30"
            >
              <Redo2 className="h-3.5 w-3.5" />
            </button>
          </div>

          {/* OCR Language + Scan Trigger */}
          <div className="flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-950/60 px-1.5 py-0.5">
            <select
              value={ocrLang}
              onChange={(e) => setOcrLang(e.target.value)}
              disabled={ocrRunning}
              title="OCR Language"
              className="bg-transparent text-[11px] font-semibold text-zinc-300 outline-none"
            >
              {OCR_LANGUAGES.map((l) => (
                <option key={l.code} value={l.code} className="bg-zinc-900 text-zinc-100">
                  {l.label}
                </option>
              ))}
            </select>
            <select
              value={ocrGranularity}
              onChange={(e) => {
                const nextGran = e.target.value;
                setOcrGranularity(nextGran);
                triggerOcrForCurrentPage(ocrLang, nextGran);
              }}
              disabled={ocrRunning}
              title="OCR box grouping (Phrase vs Single Word)"
              className="border-l border-zinc-800 bg-transparent pl-1 text-[11px] font-semibold text-zinc-300 outline-none"
            >
              <option value="phrase" className="bg-zinc-900 text-zinc-100">Phrases</option>
              <option value="word" className="bg-zinc-900 text-zinc-100">Words</option>
            </select>
            <button
              type="button"
              onClick={() => triggerOcrForCurrentPage(ocrLang, ocrGranularity)}
              disabled={ocrRunning || currentPage?.isBlank}
              title="Run high-accuracy OCR on this page"
              className="inline-flex items-center gap-1 rounded-md bg-zinc-800 px-2 py-1 text-[11px] font-semibold text-studio-300 hover:bg-zinc-700 disabled:opacity-40"
            >
              <ScanText className="h-3.5 w-3.5" />
              {ocrRunning ? 'Scanning...' : 'OCR'}
            </button>
          </div>

          <input
            ref={fileReplaceInputRef}
            type="file"
            accept="application/pdf,.pdf"
            className="hidden"
            onChange={(e) => {
              if (e.target.files?.[0]) openFile(e.target.files[0]);
              e.target.value = '';
            }}
          />
          <button
            type="button"
            onClick={() => fileReplaceInputRef.current?.click()}
            title="Open a different PDF"
            className="inline-flex items-center gap-1 rounded-lg border border-zinc-700 bg-zinc-800 px-2.5 py-1.5 text-xs font-semibold text-zinc-200 hover:bg-zinc-700"
          >
            <Upload className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Open</span>
          </button>

          <button
            type="button"
            onClick={handleExportPdf}
            className="inline-flex items-center gap-1.5 rounded-lg bg-studio-600 px-3.5 py-1.5 text-xs font-bold text-white shadow-sm transition hover:bg-studio-500"
          >
            <Download className="h-3.5 w-3.5" />
            Download PDF
          </button>
        </div>
      </div>

      {/* Contextual Style & Seamless Font-Matching Bar */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-zinc-200 bg-white px-3 py-2 text-xs text-zinc-700 shadow-sm">
        {(tool === 'edit-text' ||
          tool === 'text' ||
          selectedAnnotation?.type === 'text-replace' ||
          selectedAnnotation?.type === 'text') && (
          <>
            <label className="flex items-center gap-1.5 font-semibold text-zinc-600">
              Font
              <select
                value={activeTextProps.fontFamily || 'arial'}
                onChange={(e) => applyTextStyleChange({ fontFamily: e.target.value })}
                className="rounded-md border border-zinc-300 bg-stone-50 px-2 py-1 text-xs font-semibold text-zinc-900 outline-none focus:border-studio-500"
              >
                {DOCUMENT_FONTS.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex items-center gap-1.5 font-semibold text-zinc-600">
              Weight
              <select
                value={activeTextProps.fontWeight || (activeTextProps.bold ? 700 : 400)}
                onChange={(e) => {
                  const w = Number(e.target.value);
                  applyTextStyleChange({ fontWeight: w, bold: w >= 600 });
                }}
                className="rounded-md border border-zinc-300 bg-stone-50 px-2 py-1 text-xs font-semibold text-zinc-900 outline-none focus:border-studio-500"
              >
                {WEIGHT_OPTIONS.map((w) => (
                  <option key={w.value} value={w.value}>
                    {w.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex items-center gap-1 font-semibold text-zinc-600">
              Size
              <input
                type="number"
                min={6}
                max={72}
                step={0.5}
                value={activeTextProps.fontSize || 12}
                onChange={(e) =>
                  applyTextStyleChange({ fontSize: Math.max(6, Math.min(72, Number(e.target.value) || 12)) })
                }
                className="w-16 rounded-md border border-zinc-300 bg-stone-50 px-1.5 py-1 text-xs font-semibold text-zinc-900 outline-none focus:border-studio-500"
              />
            </label>

            <button
              type="button"
              onClick={() => applyTextStyleChange({ italic: !activeTextProps.italic })}
              title="Toggle Italic"
              className={`rounded-md border px-2 py-1 font-semibold ${
                activeTextProps.italic
                  ? 'border-studio-500 bg-studio-50 text-studio-700'
                  : 'border-zinc-300 bg-stone-50 text-zinc-700 hover:bg-zinc-100'
              }`}
            >
              <Italic className="h-3.5 w-3.5" />
            </button>

            <label className="flex items-center gap-1 font-semibold text-zinc-600" title="Character tracking">
              Track
              <input
                type="number"
                min={-1.5}
                max={4}
                step={0.2}
                value={Number(activeTextProps.letterSpacing || 0)}
                onChange={(e) => applyTextStyleChange({ letterSpacing: Number(e.target.value) || 0 })}
                className="w-14 rounded-md border border-zinc-300 bg-stone-50 px-1.5 py-1 text-xs font-semibold text-zinc-900"
              />
            </label>

            {selectedAnnotation?.type === 'text-replace' && (
              <>
                <label className="flex items-center gap-1 font-semibold text-zinc-600" title="Horizontal width stretch">
                  Width
                  <input
                    type="number"
                    min={0.8}
                    max={1.25}
                    step={0.02}
                    value={Number(selectedAnnotation.scaleX || 1)}
                    onChange={(e) =>
                      updateAnnotation(
                        selectedAnnotation.id,
                        { scaleX: Math.max(0.8, Math.min(1.25, Number(e.target.value) || 1)) },
                        true
                      )
                    }
                    className="w-14 rounded-md border border-zinc-300 bg-stone-50 px-1.5 py-1 text-xs font-semibold text-zinc-900"
                  />
                </label>

                <label className="flex items-center gap-1 font-semibold text-zinc-600" title="Vertical baseline micro-nudge (pt)">
                  Y-Shift
                  <input
                    type="number"
                    min={-5}
                    max={5}
                    step={0.5}
                    value={Number(selectedAnnotation.baselineOffset || 0)}
                    onChange={(e) =>
                      updateAnnotation(
                        selectedAnnotation.id,
                        { baselineOffset: Number(e.target.value) || 0 },
                        true
                      )
                    }
                    className="w-14 rounded-md border border-zinc-300 bg-stone-50 px-1.5 py-1 text-xs font-semibold text-zinc-900"
                  />
                </label>
              </>
            )}

            <label className="flex items-center gap-1 font-semibold text-zinc-600">
              Ink
              <input
                type="color"
                value={activeTextProps.color || '#18181b'}
                onChange={(e) => applyTextStyleChange({ color: e.target.value })}
                className="h-6 w-7 cursor-pointer rounded border border-zinc-300 bg-transparent"
              />
            </label>

            {tool === 'edit-text' && (
              <button
                type="button"
                onClick={() => setShowTextBoxes((v) => !v)}
                title="Highlight clickable text regions (or drag over any area to edit)"
                className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-semibold transition ${
                  showTextBoxes
                    ? 'border-studio-500 bg-studio-50 text-studio-700'
                    : 'border-zinc-300 bg-stone-50 text-zinc-600 hover:bg-zinc-100'
                }`}
              >
                {showTextBoxes && <Check className="h-3 w-3" />}
                Text Boxes
              </button>
            )}

            {selectedAnnotation?.type === 'text-replace' && (
              <>
                <label className="flex items-center gap-1 font-semibold text-zinc-600" title="Paper cover color">
                  Paper
                  <input
                    type="color"
                    value={selectedAnnotation.bgColor || '#ffffff'}
                    onChange={(e) =>
                      updateAnnotation(
                        selectedAnnotation.id,
                        { bgColor: e.target.value, bgBottomColor: e.target.value },
                        true
                      )
                    }
                    className="h-6 w-7 cursor-pointer rounded border border-zinc-300 bg-transparent"
                  />
                </label>

                <button
                  type="button"
                  onClick={() =>
                    updateAnnotation(
                      selectedAnnotation.id,
                      { scanMatch: !selectedAnnotation.scanMatch },
                      true
                    )
                  }
                  title="Match subtle scanned-document softness & feathered background"
                  className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-semibold transition ${
                    selectedAnnotation.scanMatch
                      ? 'border-studio-500 bg-studio-50 text-studio-700'
                      : 'border-zinc-300 bg-stone-50 text-zinc-600 hover:bg-zinc-100'
                  }`}
                >
                  {selectedAnnotation.scanMatch && <Check className="h-3 w-3" />}
                  Blend Scan
                </button>
              </>
            )}
          </>
        )}

        {tool === 'whiteout' && (
          <div className="flex items-center gap-2">
            <span className="font-semibold text-zinc-600">Cover Fill:</span>
            {[
              { label: 'Whiteout', hex: '#ffffff' },
              { label: 'Black Redact', hex: '#000000' },
            ].map((opt) => (
              <button
                key={opt.hex}
                type="button"
                onClick={() => setWhiteoutColor(opt.hex)}
                className={`rounded-md border px-2.5 py-1 text-xs font-semibold ${
                  whiteoutColor === opt.hex
                    ? 'border-studio-600 bg-studio-50 text-studio-700'
                    : 'border-zinc-300 bg-stone-50 text-zinc-700'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        )}

        {(tool === 'pen' || tool === 'highlighter') && (
          <div className="flex items-center gap-3">
            <label className="flex items-center gap-1.5 font-semibold text-zinc-600">
              Color
              <input
                type="color"
                value={tool === 'highlighter' ? highlighterColor : penColor}
                onChange={(e) =>
                  tool === 'highlighter'
                    ? setHighlighterColor(e.target.value)
                    : setPenColor(e.target.value)
                }
                className="h-6 w-7 cursor-pointer rounded border border-zinc-300"
              />
            </label>
            {tool === 'pen' && (
              <label className="flex items-center gap-1.5 font-semibold text-zinc-600">
                Width ({penWidth}px)
                <input
                  type="range"
                  min={1}
                  max={10}
                  step={0.5}
                  value={penWidth}
                  onChange={(e) => setPenWidth(Number(e.target.value))}
                  className="w-20 accent-studio-600"
                />
              </label>
            )}
          </div>
        )}

        {tool === 'shape' && (
          <div className="flex flex-wrap items-center gap-2.5">
            {['rect', 'ellipse', 'line', 'arrow'].map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setShapeType(st)}
                className={`rounded-md border px-2.5 py-1 text-xs font-semibold capitalize ${
                  shapeType === st
                    ? 'border-studio-600 bg-studio-50 text-studio-700'
                    : 'border-zinc-300 bg-stone-50 text-zinc-700'
                }`}
              >
                {st}
              </button>
            ))}
            <label className="flex items-center gap-1 font-semibold text-zinc-600">
              Stroke
              <input
                type="color"
                value={shapeColor}
                onChange={(e) => setShapeColor(e.target.value)}
                className="h-6 w-7 cursor-pointer rounded border border-zinc-300"
              />
            </label>
            <label className="flex items-center gap-1 font-semibold text-zinc-600">
              Fill
              <select
                value={shapeFill}
                onChange={(e) => setShapeFill(e.target.value)}
                className="rounded-md border border-zinc-300 bg-stone-50 px-1.5 py-1 text-xs"
              >
                <option value="transparent">None</option>
                <option value="#14b8a6">Teal Tint</option>
                <option value="#f59e0b">Amber Tint</option>
                <option value="#ef4444">Red Tint</option>
              </select>
            </label>
            <label className="flex items-center gap-1 font-semibold text-zinc-600">
              Thickness
              <input
                type="number"
                min={1}
                max={10}
                step={0.5}
                value={shapeWidth}
                onChange={(e) => setShapeWidth(Number(e.target.value) || 2)}
                className="w-12 rounded-md border border-zinc-300 bg-stone-50 px-1.5 py-1 text-xs"
              />
            </label>
          </div>
        )}

        {selectedAnnotation && (
          <button
            type="button"
            onClick={() => deleteAnnotation(selectedAnnotation.id)}
            className="ml-auto inline-flex items-center gap-1 rounded-md border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-100"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Delete Selected
          </button>
        )}
      </div>

      {/* Live OCR Banner */}
      {ocrRunning && (
        <div className="flex items-center gap-3 border-b border-studio-200 bg-studio-50 px-4 py-1.5 text-xs font-medium text-studio-800">
          <ScanText className="h-4 w-4 animate-pulse text-studio-600" />
          <span className="truncate">
            Auto-OCR Scanning Page {currentPageIdx + 1}: {ocrProgress.status || 'Recognizing text...'}
          </span>
          <div className="ml-auto h-1.5 w-32 overflow-hidden rounded-full bg-studio-200">
            <div
              className="h-full bg-studio-600 transition-all"
              style={{ width: `${Math.max(8, Math.round((ocrProgress.progress || 0) * 100))}%` }}
            />
          </div>
        </div>
      )}

      {error && (
        <div className="px-4 pt-2">
          <ErrorBanner message={error} onDismiss={() => setError('')} />
        </div>
      )}

      {/* Main Studio Body: Dark Thumbnail Rail + Warm Dot-Grid Drafting Desk */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {showThumbRail && (
          <PageThumbnailRail
            pdfDoc={pdfState.pdfDoc}
            pages={pages}
            currentPageIdx={currentPageIdx}
            onSelectPage={(idx) => {
              setCurrentPageIdx(idx);
              setSelectedId(null);
            }}
            onRotatePage={handleRotatePage}
            onToggleDeletePage={handleToggleDeletePage}
            onDuplicatePage={handleDuplicatePage}
            onMovePage={handleMovePage}
            onInsertBlankPage={handleInsertBlankPage}
          />
        )}

        <div
          ref={viewportWrapRef}
          className="studio-desk relative flex flex-1 items-start justify-center overflow-auto p-6 sm:p-10"
        >
          <div
            className="relative shrink-0 bg-white shadow-2xl ring-1 ring-zinc-300"
            style={{ width: `${renderedW}px`, height: `${renderedH}px` }}
          >
            <canvas ref={canvasRef} className="block" />

            {currentPage?.deleted && (
              <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center bg-rose-950/25 backdrop-blur-[1px]">
                <span className="rounded-xl bg-rose-600 px-4 py-2 text-sm font-bold text-white shadow-lg">
                  Page Marked for Deletion (excluded from export)
                </span>
              </div>
            )}

            {/* Interactive Annotation & Text Layer */}
            <div
              ref={overlayRef}
              onPointerDown={handleOverlayPointerDown}
              onPointerMove={handleOverlayPointerMove}
              onPointerUp={handleOverlayPointerUp}
              onPointerCancel={handleOverlayPointerUp}
              className={`absolute inset-0 z-10 select-none ${
                tool === 'whiteout' || tool === 'shape' || tool === 'pen' || tool === 'highlighter'
                  ? 'cursor-crosshair touch-none'
                  : tool === 'text'
                  ? 'cursor-text'
                  : 'cursor-default'
              }`}
            >
              {/* Clickable Native & OCR Text Hotspots */}
              {tool === 'edit-text' &&
                mergedTextBlocks.map((block) => {
                  const alreadyReplaced = currentAnnotations.some(
                    (a) => a.type === 'text-replace' && a.blockId === block.blockId
                  );
                  if (alreadyReplaced) return null;
                  return (
                    <button
                      key={block.blockId}
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleStartEditExistingBlock(block);
                      }}
                      title={
                        block.source === 'ocr'
                          ? `OCR text (${block.confidence || 0}% confidence) — click to edit`
                          : 'Click to edit text inline'
                      }
                      className={`absolute rounded-[2px] border transition ${
                        showTextBoxes
                          ? block.source === 'ocr'
                            ? 'border-dashed border-studio-500/35 bg-studio-500/[0.04] hover:border-studio-600 hover:bg-studio-500/15'
                            : 'border-studio-500/20 bg-studio-500/[0.02] hover:border-studio-600 hover:bg-studio-500/12'
                          : 'border-transparent hover:border-studio-500 hover:bg-studio-500/10'
                      }`}
                      style={{
                        left: `${block.x * 100}%`,
                        top: `${block.y * 100}%`,
                        width: `${block.width * 100}%`,
                        height: `${block.height * 100}%`,
                      }}
                    />
                  );
                })}

              {/* SVG Layer for Pen/Highlighter Strokes & Shapes */}
              <svg
                className="pointer-events-none absolute inset-0 h-full w-full"
                viewBox={`0 0 ${Math.max(1, renderedW)} ${Math.max(1, renderedH)}`}
              >
                {currentAnnotations
                  .filter((a) => a.type === 'draw')
                  .map((ann) => {
                    const d = ann.points
                      .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x * renderedW} ${p.y * renderedH}`)
                      .join(' ');
                    return (
                      <path
                        key={ann.id}
                        d={d}
                        fill="none"
                        stroke={ann.color}
                        strokeOpacity={ann.opacity ?? 1}
                        strokeWidth={(ann.strokeWidth || 3) * zoom}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    );
                  })}

                {draftStroke && draftStroke.points.length >= 2 && (
                  <path
                    d={draftStroke.points
                      .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x * renderedW} ${p.y * renderedH}`)
                      .join(' ')}
                    fill="none"
                    stroke={draftStroke.color}
                    strokeOpacity={draftStroke.opacity ?? 1}
                    strokeWidth={(draftStroke.strokeWidth || 3) * zoom}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                )}

                {currentAnnotations
                  .filter((a) => a.type === 'shape')
                  .map((ann) => {
                    const sx = ann.x * renderedW;
                    const sy = ann.y * renderedH;
                    const sw = ann.width * renderedW;
                    const sh = ann.height * renderedH;
                    const swPx = (ann.strokeWidth || 2) * zoom;
                    const fillVal = ann.fillColor && ann.fillColor !== 'transparent' ? ann.fillColor : 'none';
                    if (ann.shapeType === 'rect') {
                      return (
                        <rect
                          key={ann.id}
                          x={sx}
                          y={sy}
                          width={sw}
                          height={sh}
                          stroke={ann.color}
                          strokeWidth={swPx}
                          fill={fillVal}
                          fillOpacity={0.2}
                        />
                      );
                    }
                    if (ann.shapeType === 'ellipse') {
                      return (
                        <ellipse
                          key={ann.id}
                          cx={sx + sw / 2}
                          cy={sy + sh / 2}
                          rx={sw / 2}
                          ry={sh / 2}
                          stroke={ann.color}
                          strokeWidth={swPx}
                          fill={fillVal}
                          fillOpacity={0.2}
                        />
                      );
                    }
                    const x1 = (ann.x1 ?? ann.x) * renderedW;
                    const y1 = (ann.y1 ?? ann.y) * renderedH;
                    const x2 = (ann.x2 ?? ann.x + ann.width) * renderedW;
                    const y2 = (ann.y2 ?? ann.y + ann.height) * renderedH;
                    const angle = Math.atan2(y2 - y1, x2 - x1);
                    const head = Math.max(8, swPx * 4);
                    return (
                      <g key={ann.id}>
                        <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={ann.color} strokeWidth={swPx} />
                        {ann.shapeType === 'arrow' && (
                          <>
                            <line
                              x1={x2}
                              y1={y2}
                              x2={x2 - head * Math.cos(angle - Math.PI / 6)}
                              y2={y2 - head * Math.sin(angle - Math.PI / 6)}
                              stroke={ann.color}
                              strokeWidth={swPx}
                            />
                            <line
                              x1={x2}
                              y1={y2}
                              x2={x2 - head * Math.cos(angle + Math.PI / 6)}
                              y2={y2 - head * Math.sin(angle + Math.PI / 6)}
                              stroke={ann.color}
                              strokeWidth={swPx}
                            />
                          </>
                        )}
                      </g>
                    );
                  })}
              </svg>

              {/* Draft Rect Preview (Whiteout / Shape) */}
              {draftRect && (
                <div
                  className="pointer-events-none absolute border-2 border-dashed border-studio-600"
                  style={{
                    left: `${Math.min(draftRect.startX, draftRect.curX) * 100}%`,
                    top: `${Math.min(draftRect.startY, draftRect.curY) * 100}%`,
                    width: `${Math.abs(draftRect.curX - draftRect.startX) * 100}%`,
                    height: `${Math.abs(draftRect.curY - draftRect.startY) * 100}%`,
                    backgroundColor:
                      tool === 'whiteout' ? whiteoutColor : 'rgba(20, 184, 166, 0.1)',
                  }}
                />
              )}

              {/* Rendered Annotations (Whiteout, Seamless Text-Replace, New Text, Images, Shape Handles) */}
              {currentAnnotations.map((ann) => {
                const isSelected = ann.id === selectedId;

                if (ann.type === 'whiteout') {
                  return (
                    <div
                      key={ann.id}
                      onPointerDown={(e) => beginDragAnnotation(e, ann, 'move')}
                      className={`absolute cursor-move ${
                        isSelected ? 'ring-2 ring-studio-500' : 'hover:ring-1 hover:ring-studio-400'
                      }`}
                      style={{
                        left: `${ann.x * 100}%`,
                        top: `${ann.y * 100}%`,
                        width: `${ann.width * 100}%`,
                        height: `${ann.height * 100}%`,
                        backgroundColor: ann.color || '#ffffff',
                      }}
                    >
                      {isSelected && (
                        <div
                          onPointerDown={(e) => beginDragAnnotation(e, ann, 'resize')}
                          className="absolute -bottom-1.5 -right-1.5 h-3.5 w-3.5 cursor-nwse-resize rounded-full border-2 border-white bg-studio-600 shadow"
                        />
                      )}
                    </div>
                  );
                }

                if (ann.type === 'shape') {
                  return (
                    <div
                      key={ann.id}
                      onPointerDown={(e) => beginDragAnnotation(e, ann, 'move')}
                      className={`absolute cursor-move ${
                        isSelected ? 'ring-1 ring-dashed ring-studio-500' : ''
                      }`}
                      style={{
                        left: `${ann.x * 100}%`,
                        top: `${ann.y * 100}%`,
                        width: `${ann.width * 100}%`,
                        height: `${ann.height * 100}%`,
                      }}
                    />
                  );
                }

                if (ann.type === 'image') {
                  return (
                    <div
                      key={ann.id}
                      onPointerDown={(e) => beginDragAnnotation(e, ann, 'move')}
                      className={`absolute cursor-move ${
                        isSelected ? 'ring-2 ring-studio-500' : 'hover:ring-1 hover:ring-studio-400'
                      }`}
                      style={{
                        left: `${ann.x * 100}%`,
                        top: `${ann.y * 100}%`,
                        width: `${ann.width * 100}%`,
                        height: `${ann.height * 100}%`,
                      }}
                    >
                      <img
                        src={ann.dataUrl}
                        alt="Placed graphic"
                        draggable={false}
                        className="h-full w-full object-contain"
                      />
                      {isSelected && (
                        <div
                          onPointerDown={(e) => beginDragAnnotation(e, ann, 'resize')}
                          className="absolute -bottom-1.5 -right-1.5 h-3.5 w-3.5 cursor-nwse-resize rounded-full border-2 border-white bg-studio-600 shadow"
                        />
                      )}
                    </div>
                  );
                }

                if (ann.type === 'text-replace') {
                  const bgTop = ann.bgColor || '#ffffff';
                  const bgBot = ann.bgBottomColor || bgTop;
                  const fontCss = getFontCss(ann.fontFamily || 'arial');
                  const weight = ann.fontWeight || (ann.bold ? 700 : 400);
                  const fsPx = (ann.fontSize || 12) * zoom;
                  const basePx =
                    (ann.baselineY != null
                      ? ann.baselineY * renderedH
                      : ann.y * renderedH + fsPx * 0.88) +
                    (ann.baselineOffset || 0) * zoom;
                  const textLeftPx = (ann.textX ?? ann.x) * renderedW;
                  const boxTopPx = basePx - fsPx * 0.89;

                  return (
                    <React.Fragment key={ann.id}>
                      {/* Seamless gradient paper cover over original text */}
                      <div
                        className="pointer-events-none absolute"
                        style={{
                          left: `${(ann.origX ?? ann.x) * 100}%`,
                          top: `${(ann.origY ?? ann.y) * 100}%`,
                          width: `${(ann.origWidth ?? ann.width) * 100}%`,
                          height: `${(ann.origHeight ?? ann.height) * 100}%`,
                          background: `linear-gradient(180deg, ${bgTop} 0%, ${bgBot} 100%)`,
                          boxShadow: ann.scanMatch ? `0 0 ${2 * zoom}px ${bgTop}` : 'none',
                        }}
                      />
                      {/* Zero-jump baseline-locked WYSIWYG text editor */}
                      <div
                        onPointerDown={(e) => {
                          if (e.target.tagName.toLowerCase() !== 'input') {
                            beginDragAnnotation(e, ann, 'move');
                          } else {
                            e.stopPropagation();
                            setSelectedId(ann.id);
                          }
                        }}
                        className="absolute"
                        style={{
                          left: `${textLeftPx}px`,
                          top: `${boxTopPx}px`,
                          height: `${fsPx * 1.18}px`,
                          zIndex: isSelected ? 20 : 12,
                          outline: isSelected ? '1px dashed #14b8a6' : 'none',
                          outlineOffset: '1px',
                        }}
                      >
                        <input
                          type="text"
                          value={ann.text}
                          onChange={(e) => updateAnnotation(ann.id, { text: e.target.value })}
                          onFocus={() => setSelectedId(ann.id)}
                          size={Math.max(2, (ann.text || '').length + 1)}
                          className="m-0 block h-full w-auto border-0 bg-transparent p-0 outline-none"
                          style={{
                            fontFamily: fontCss,
                            fontWeight: weight,
                            fontStyle: ann.italic ? 'italic' : 'normal',
                            fontSize: `${fsPx}px`,
                            lineHeight: 1.0,
                            letterSpacing: `${(ann.letterSpacing || 0) * zoom}px`,
                            color: ann.color || '#18181b',
                            transform: `scaleX(${ann.scaleX || 1})`,
                            transformOrigin: 'left center',
                            filter: ann.scanMatch ? 'blur(0.2px)' : 'none',
                            opacity: ann.scanMatch ? 0.94 : 1,
                          }}
                        />
                      </div>
                    </React.Fragment>
                  );
                }

                if (ann.type === 'text') {
                  const fontCss = getFontCss(ann.fontFamily || 'arial');
                  const weight = ann.fontWeight || (ann.bold ? 700 : 400);
                  return (
                    <div
                      key={ann.id}
                      onPointerDown={(e) => {
                        if (e.target.tagName.toLowerCase() !== 'textarea') {
                          beginDragAnnotation(e, ann, 'move');
                        } else {
                          e.stopPropagation();
                          setSelectedId(ann.id);
                        }
                      }}
                      className={`absolute rounded p-0.5 ${
                        isSelected
                          ? 'z-20 cursor-move ring-1 ring-studio-500'
                          : 'hover:ring-1 hover:ring-studio-400'
                      }`}
                      style={{
                        left: `${ann.x * 100}%`,
                        top: `${ann.y * 100}%`,
                      }}
                    >
                      <textarea
                        value={ann.text}
                        rows={Math.max(1, (ann.text || '').split('\n').length)}
                        onChange={(e) => updateAnnotation(ann.id, { text: e.target.value })}
                        onFocus={() => setSelectedId(ann.id)}
                        className="min-w-[120px] resize bg-transparent outline-none"
                        style={{
                          fontFamily: fontCss,
                          fontWeight: weight,
                          fontStyle: ann.italic ? 'italic' : 'normal',
                          fontSize: `${(ann.fontSize || 14) * zoom}px`,
                          lineHeight: 1.25,
                          letterSpacing: `${(ann.letterSpacing || 0) * zoom}px`,
                          color: ann.color || '#18181b',
                        }}
                      />
                    </div>
                  );
                }

                return null;
              })}
            </div>
          </div>
        </div>
      </div>

      {/* Bottom Dark Studio Status & Navigation Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-800 bg-zinc-950 px-4 py-2 text-xs text-zinc-300">
        <div className="flex items-center gap-2">
          <span className="max-w-[180px] truncate font-semibold text-zinc-100">
            {pdfState.fileName}
          </span>
          <span className="hidden text-zinc-500 sm:inline">•</span>
          <span className="hidden text-[11px] text-zinc-400 sm:inline">
            {nativeBlockCount} native / {ocrBlockCount} OCR text blocks
          </span>
        </div>

        {/* Page Nav */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              setCurrentPageIdx((i) => Math.max(0, i - 1));
              setSelectedId(null);
            }}
            disabled={currentPageIdx === 0}
            className="rounded-md border border-zinc-800 bg-zinc-900 p-1 hover:bg-zinc-800 disabled:opacity-30"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <span className="min-w-[74px] text-center font-mono text-xs font-semibold text-zinc-200">
            {currentPageIdx + 1} / {pages.length}
          </span>
          <button
            type="button"
            onClick={() => {
              setCurrentPageIdx((i) => Math.min(pages.length - 1, i + 1));
              setSelectedId(null);
            }}
            disabled={currentPageIdx >= pages.length - 1}
            className="rounded-md border border-zinc-800 bg-zinc-900 p-1 hover:bg-zinc-800 disabled:opacity-30"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => handleRotatePage(currentPageIdx)}
            title="Rotate current page 90°"
            className="ml-1 rounded-md border border-zinc-800 bg-zinc-900 p-1 hover:bg-zinc-800"
          >
            <RotateCw className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* Zoom Controls */}
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.15).toFixed(2))))}
            title="Zoom out"
            className="rounded-md border border-zinc-800 bg-zinc-900 p-1 hover:bg-zinc-800"
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
          <span className="w-12 text-center font-mono text-xs font-semibold">
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(2.6, Number((z + 0.15).toFixed(2))))}
            title="Zoom in"
            className="rounded-md border border-zinc-800 bg-zinc-900 p-1 hover:bg-zinc-800"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={handleFitWidth}
            title="Fit page width"
            className="ml-1 inline-flex items-center gap-1 rounded-md border border-zinc-800 bg-zinc-900 px-2 py-1 text-[11px] font-semibold hover:bg-zinc-800"
          >
            <Maximize2 className="h-3 w-3" />
            Fit
          </button>
        </div>
      </div>

      <SignatureModal
        open={sigModalOpen}
        onClose={() => setSigModalOpen(false)}
        onInsert={handleInsertSignatureOrImage}
      />
    </div>
  );
}
