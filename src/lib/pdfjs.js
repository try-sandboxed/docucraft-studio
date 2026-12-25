import * as pdfjsLib from 'pdfjs-dist';
import {
  calibrateScaleX,
  detectFontFromPdfMetadata,
  sampleRegionAppearance,
} from './styleMatcher';

pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
  'pdfjs-dist/build/pdf.worker.min.mjs',
  import.meta.url
).toString();

export { pdfjsLib };

export function getFriendlyPdfError(err) {
  const name = err?.name || '';
  const msg = String(err?.message || err || '');

  if (name === 'PasswordException' || /password|encrypted/i.test(msg)) {
    return 'This PDF is password-protected or encrypted. Remove the password first, then try again.';
  }
  if (
    name === 'InvalidPDFException' ||
    /invalid pdf|corrupt|xref|bad header|missing pdf/i.test(msg)
  ) {
    return 'This file appears to be corrupted or is not a valid PDF document.';
  }
  if (/file size|too large|out of memory|allocation/i.test(msg)) {
    return 'This PDF is too large for your browser tab to process in memory. Try splitting it first.';
  }
  return msg || 'Could not process this PDF file. Please verify the file and try again.';
}

export async function loadPdfFromFile(file) {
  if (!file) {
    throw new Error('No file selected.');
  }
  const buffer = await file.arrayBuffer();
  const originalBytes = new Uint8Array(buffer);

  const header = new TextDecoder('ascii').decode(originalBytes.slice(0, 1024));
  if (!header.includes('%PDF-')) {
    throw new Error('Invalid PDF file: missing PDF header.');
  }

  const workerCopy = originalBytes.slice();
  try {
    const loadingTask = pdfjsLib.getDocument({
      data: workerCopy,
      useSystemFonts: true,
      isEvalSupported: false,
    });
    const pdfDoc = await loadingTask.promise;
    return {
      pdfDoc,
      originalBytes,
      numPages: pdfDoc.numPages,
      fileName: file.name || 'document.pdf',
    };
  } catch (err) {
    throw new Error(getFriendlyPdfError(err));
  }
}

const activeRenderTasks = new WeakMap();

export async function renderPageToCanvas(
  pdfDoc,
  pageNumber,
  canvas,
  scale = 1,
  extraRotation = 0
) {
  if (!canvas) return null;

  const existing = activeRenderTasks.get(canvas);
  if (existing) {
    try {
      existing.cancel();
    } catch {
      // Ignore already finished task
    }
    try {
      await existing.promise;
    } catch {
      // Expected RenderingCancelledException
    }
  }

  const page = await pdfDoc.getPage(pageNumber);
  const baseRotation = page.rotate || 0;
  const totalRotation = ((baseRotation + extraRotation) % 360 + 360) % 360;
  const viewport = page.getViewport({ scale, rotation: totalRotation });
  const dpr = Math.min(window.devicePixelRatio || 1, 2);

  canvas.width = Math.max(1, Math.floor(viewport.width * dpr));
  canvas.height = Math.max(1, Math.floor(viewport.height * dpr));
  canvas.style.width = `${viewport.width}px`;
  canvas.style.height = `${viewport.height}px`;

  const ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true });
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, viewport.width, viewport.height);

  const renderTask = page.render({
    canvasContext: ctx,
    viewport,
  });
  activeRenderTasks.set(canvas, renderTask);

  try {
    await renderTask.promise;
  } catch (err) {
    if (err?.name === 'RenderingCancelledException') {
      return null;
    }
    throw err;
  } finally {
    if (activeRenderTasks.get(canvas) === renderTask) {
      activeRenderTasks.delete(canvas);
    }
  }

  const baseViewport = page.getViewport({ scale: 1, rotation: totalRotation });
  return {
    displayWidth: baseViewport.width,
    displayHeight: baseViewport.height,
    renderedWidth: viewport.width,
    renderedHeight: viewport.height,
    baseRotation,
    totalRotation,
  };
}

/**
 * Extracts clickable native PDF text blocks with:
 * - Real embedded PDF font names via page.commonObjs (detects Bold, Italic, Times, Calibri, etc.)
 * - Exact baselineY, textX, and 0.25pt fontSize precision
 * - Auto-calibrated scaleX so browser font width matches original PDF glyphs pixel-for-pixel
 * - Clean paper background gradient & exact ink color sampling
 */
export async function extractEditableTextBlocks(
  pdfDoc,
  pageNumber,
  extraRotation = 0,
  canvasElement = null
) {
  const page = await pdfDoc.getPage(pageNumber);
  const baseRotation = page.rotate || 0;
  const totalRotation = ((baseRotation + extraRotation) % 360 + 360) % 360;
  const viewport = page.getViewport({ scale: 1, rotation: totalRotation });
  const textContent = await page.getTextContent();
  const styles = textContent.styles || {};

  const rawSpans = [];

  for (const item of textContent.items) {
    if (!item || typeof item.str !== 'string' || !item.str.trim()) continue;
    const tx = pdfjsLib.Util.transform(viewport.transform, item.transform);
    const fontHeight = Math.hypot(tx[2], tx[3]) || Math.abs(item.height) || 12;
    const x = tx[4];
    const baselineY = tx[5];
    const ascent = fontHeight * 0.85;
    const descent = fontHeight * 0.24;
    const topY = baselineY - ascent;
    const width = Math.max(item.width || fontHeight * 0.5, 4);
    const height = Math.max(ascent + descent, 8);

    // Inspect PDF.js loaded font object to get real embedded font name (e.g. TimesNewRomanPS-BoldMT)
    let commonFontObj = null;
    try {
      if (page.commonObjs && page.commonObjs.has(item.fontName)) {
        commonFontObj = page.commonObjs.get(item.fontName);
      }
    } catch {
      commonFontObj = null;
    }

    const detected = detectFontFromPdfMetadata(
      item.fontName,
      styles[item.fontName],
      commonFontObj
    );

    rawSpans.push({
      str: item.str,
      x,
      topY,
      baselineY,
      width,
      height,
      fontSize: Math.max(6, Math.min(72, Math.round(fontHeight * 4) / 4)),
      fontFamily: detected.fontFamily,
      fontWeight: detected.fontWeight,
      bold: detected.bold,
      italic: detected.italic,
      rawPdfFontName: detected.rawPdfFontName,
    });
  }

  rawSpans.sort((a, b) => {
    if (Math.abs(a.baselineY - b.baselineY) <= Math.max(a.fontSize, b.fontSize) * 0.3) {
      return a.x - b.x;
    }
    return a.baselineY - b.baselineY;
  });

  // Merge adjacent spans ONLY when they share the exact same font family, weight, italic, and size
  const merged = [];
  for (const span of rawSpans) {
    const prev = merged[merged.length - 1];
    const sameLine =
      prev &&
      Math.abs(prev.baselineY - span.baselineY) <= Math.max(prev.fontSize, span.fontSize) * 0.25 &&
      Math.abs(prev.fontSize - span.fontSize) <= 0.6 &&
      prev.fontFamily === span.fontFamily &&
      prev.fontWeight === span.fontWeight &&
      prev.italic === span.italic;

    const gap = prev ? span.x - (prev.x + prev.width) : Infinity;
    const maxGap = prev ? prev.fontSize * 0.95 : 0;

    if (sameLine && gap >= -prev.fontSize * 0.35 && gap <= maxGap) {
      const needsSpace =
        gap > prev.fontSize * 0.16 && !prev.str.endsWith(' ') && !span.str.startsWith(' ');
      prev.str = `${prev.str}${needsSpace ? ' ' : ''}${span.str}`;
      const rightEdge = Math.max(prev.x + prev.width, span.x + span.width);
      prev.x = Math.min(prev.x, span.x);
      prev.width = rightEdge - prev.x;
      prev.topY = Math.min(prev.topY, span.topY);
      prev.height = Math.max(prev.height, span.height);
    } else {
      merged.push({ ...span });
    }
  }

  const pageW = Math.max(1, viewport.width);
  const pageH = Math.max(1, viewport.height);

  return merged.map((block, index) => {
    const padX = 1.2;
    const padY = 1.0;
    const normX = Math.max(0, (block.x - padX) / pageW);
    const normY = Math.max(0, (block.topY - padY) / pageH);
    const normW = Math.min(1 - normX, (block.width + padX * 2) / pageW);
    const normH = Math.min(1 - normY, (block.height + padY * 2) / pageH);

    const appearance = sampleRegionAppearance(canvasElement, normX, normY, normW, normH);
    const finalWeight =
      block.fontWeight > 400
        ? block.fontWeight
        : appearance.estimatedWeight >= 600
        ? 700
        : 400;
    const calibratedScaleX = calibrateScaleX(
      block.str,
      block.fontSize,
      block.width,
      block.fontFamily,
      finalWeight,
      block.italic
    );

    return {
      blockId: `blk_${pageNumber}_${extraRotation}_${index}`,
      text: block.str,
      x: normX,
      y: normY,
      width: normW,
      height: normH,
      textX: Math.max(0, block.x / pageW),
      baselineY: Math.max(0, Math.min(1, block.baselineY / pageH)),
      fontSize: block.fontSize,
      fontFamily: block.fontFamily,
      fontWeight: finalWeight,
      bold: finalWeight >= 600,
      italic: block.italic,
      scaleX: calibratedScaleX,
      textColor: appearance.textColor,
      bgColor: appearance.bgColor,
      bgBottomColor: appearance.bgBottomColor,
      scanMatch: appearance.isScannedTexture,
      source: 'native',
    };
  });
}
