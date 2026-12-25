import { createWorker } from 'tesseract.js';
import { calibrateScaleX, sampleRegionAppearance } from './styleMatcher';

export const OCR_LANGUAGES = [
  { code: 'eng', label: 'English' },
  { code: 'hin', label: 'Hindi' },
  { code: 'eng+hin', label: 'English + Hindi' },
  { code: 'spa', label: 'Spanish' },
  { code: 'fra', label: 'French' },
  { code: 'deu', label: 'German' },
];

let cachedWorker = null;
let cachedLang = null;
let workerInitPromise = null;
let activeProgressCb = null;

async function getOcrWorker(lang = 'eng', onProgress) {
  activeProgressCb = onProgress || null;

  if (cachedWorker && cachedLang === lang) {
    return cachedWorker;
  }

  if (workerInitPromise) {
    try {
      await workerInitPromise;
    } catch {
      // Ignore failed previous init
    }
    if (cachedWorker && cachedLang === lang) {
      return cachedWorker;
    }
  }

  if (cachedWorker) {
    try {
      await cachedWorker.terminate();
    } catch {
      // Ignore cleanup errors
    }
    cachedWorker = null;
    cachedLang = null;
  }

  workerInitPromise = (async () => {
    // OEM 1 = LSTM_ONLY; default PSM is AUTO (3)
    const worker = await createWorker(lang, 1, {
      logger: (msg) => {
        if (!activeProgressCb) return;
        const status = msg?.status || 'Scanning';
        const progress = typeof msg?.progress === 'number' ? msg.progress : 0;
        activeProgressCb({ status, progress });
      },
    });
    cachedWorker = worker;
    cachedLang = lang;
    return worker;
  })();

  try {
    return await workerInitPromise;
  } finally {
    workerInitPromise = null;
  }
}

function buildPreprocessedOcrCanvas(sourceCanvas) {
  const out = document.createElement('canvas');
  out.width = sourceCanvas.width;
  out.height = sourceCanvas.height;
  const ctx = out.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(sourceCanvas, 0, 0);

  const imgData = ctx.getImageData(0, 0, out.width, out.height);
  const data = imgData.data;

  const contrast = 1.32;
  const intercept = 128 * (1 - contrast);
  for (let i = 0; i < data.length; i += 4) {
    const gray = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    let enhanced = gray * contrast + intercept;
    if (enhanced > 236) enhanced = 255;
    else if (enhanced < 22) enhanced = 0;
    const clamped = Math.max(0, Math.min(255, Math.round(enhanced)));
    data[i] = clamped;
    data[i + 1] = clamped;
    data[i + 2] = clamped;
    data[i + 3] = 255;
  }

  ctx.putImageData(imgData, 0, 0);
  return out;
}

/**
 * Splits a Tesseract line into smart 1-4 word editable phrases (or single words)
 * so table columns, dates, numbers, and mixed bold/regular runs can be edited
 * individually without distorting the rest of the line or accentuating scan tilt.
 */
function buildEditableSegmentsFromLines(lines, granularity = 'phrase') {
  const segments = [];

  for (const line of lines) {
    const rawWords = Array.isArray(line?.words) ? line.words : [];
    const validWords = rawWords
      .map((w) => ({
        text: String(w?.text || '').trim(),
        bbox: w?.bbox,
        confidence: typeof w?.confidence === 'number' ? w.confidence : line?.confidence || 0,
      }))
      .filter((w) => {
        if (!w.text || !w.bbox) return false;
        const ww = w.bbox.x1 - w.bbox.x0;
        const wh = w.bbox.y1 - w.bbox.y0;
        if (ww < 3 || wh < 5) return false;
        if (w.confidence < 30 && w.text.length < 3) return false;
        return true;
      })
      .sort((a, b) => a.bbox.x0 - b.bbox.x0);

    // Fallback to full line if word-level array is unavailable
    if (validWords.length === 0) {
      const cleanText = String(line?.text || '').replace(/\s+/g, ' ').trim();
      if (cleanText && line?.bbox) {
        const rawW = line.bbox.x1 - line.bbox.x0;
        const rawH = line.bbox.y1 - line.bbox.y0;
        if (rawW >= 6 && rawH >= 6) {
          segments.push({
            text: cleanText,
            x0: line.bbox.x0,
            y0: line.bbox.y0,
            x1: line.bbox.x1,
            y1: line.bbox.y1,
            confidence: Math.round(line.confidence || 0),
          });
        }
      }
      continue;
    }

    if (granularity === 'word') {
      for (const wd of validWords) {
        segments.push({
          text: wd.text,
          x0: wd.bbox.x0,
          y0: wd.bbox.y0,
          x1: wd.bbox.x1,
          y1: wd.bbox.y1,
          confidence: Math.round(wd.confidence),
        });
      }
      continue;
    }

    // Smart phrase grouping: split on column gaps (> 1.0x height) or after 4 words
    let cur = null;
    for (const wd of validWords) {
      const wh = Math.max(6, wd.bbox.y1 - wd.bbox.y0);
      if (!cur) {
        cur = {
          x0: wd.bbox.x0,
          y0: wd.bbox.y0,
          x1: wd.bbox.x1,
          y1: wd.bbox.y1,
          texts: [wd.text],
          confs: [wd.confidence],
          hs: [wh],
        };
      } else {
        const gap = wd.bbox.x0 - cur.x1;
        const avgH = cur.hs.reduce((s, v) => s + v, 0) / cur.hs.length;
        if (gap > avgH * 1.0 || cur.texts.length >= 4) {
          segments.push({
            text: cur.texts.join(' '),
            x0: cur.x0,
            y0: cur.y0,
            x1: cur.x1,
            y1: cur.y1,
            confidence: Math.round(cur.confs.reduce((s, v) => s + v, 0) / cur.confs.length),
          });
          cur = {
            x0: wd.bbox.x0,
            y0: wd.bbox.y0,
            x1: wd.bbox.x1,
            y1: wd.bbox.y1,
            texts: [wd.text],
            confs: [wd.confidence],
            hs: [wh],
          };
        } else {
          cur.x1 = Math.max(cur.x1, wd.bbox.x1);
          cur.y0 = Math.min(cur.y0, wd.bbox.y0);
          cur.y1 = Math.max(cur.y1, wd.bbox.y1);
          cur.texts.push(wd.text);
          cur.confs.push(wd.confidence);
          cur.hs.push(wh);
        }
      }
    }
    if (cur) {
      segments.push({
        text: cur.texts.join(' '),
        x0: cur.x0,
        y0: cur.y0,
        x1: cur.x1,
        y1: cur.y1,
        confidence: Math.round(cur.confs.reduce((s, v) => s + v, 0) / cur.confs.length),
      });
    }
  }

  return segments;
}

export async function runPageOcr(
  pdfDoc,
  pageNumber,
  extraRotation = 0,
  lang = 'eng',
  onProgress,
  granularity = 'phrase'
) {
  const page = await pdfDoc.getPage(pageNumber);
  const baseRotation = page.rotate || 0;
  const totalRotation = ((baseRotation + extraRotation) % 360 + 360) % 360;

  const baseVp = page.getViewport({ scale: 1, rotation: totalRotation });
  const maxDim = Math.max(baseVp.width, baseVp.height);
  const ocrScale = Math.min(2.6, Math.max(1.6, 2200 / Math.max(1, maxDim)));
  const ocrVp = page.getViewport({ scale: ocrScale, rotation: totalRotation });

  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = Math.max(1, Math.floor(ocrVp.width));
  colorCanvas.height = Math.max(1, Math.floor(ocrVp.height));
  const colorCtx = colorCanvas.getContext('2d', { alpha: false, willReadFrequently: true });
  colorCtx.fillStyle = '#ffffff';
  colorCtx.fillRect(0, 0, colorCanvas.width, colorCanvas.height);

  if (onProgress) {
    onProgress({ status: 'Preparing high-resolution page image...', progress: 0.08 });
  }

  await page.render({ canvasContext: colorCtx, viewport: ocrVp }).promise;

  const processedCanvas = buildPreprocessedOcrCanvas(colorCanvas);
  // Convert to PNG dataUrl for 100% reliable worker transfer across all browsers
  const imageDataUrl = processedCanvas.toDataURL('image/png');
  const worker = await getOcrWorker(lang, onProgress);

  const result = await worker.recognize(imageDataUrl, {}, { blocks: true });

  const lines = (result?.data?.blocks || [])
    .flatMap((block) => block.paragraphs || [])
    .flatMap((paragraph) => paragraph.lines || []);

  const segments = buildEditableSegmentsFromLines(lines, granularity);
  const cw = colorCanvas.width;
  const ch = colorCanvas.height;
  const blocks = [];

  segments.forEach((seg, idx) => {
    const rawW = seg.x1 - seg.x0;
    const rawH = seg.y1 - seg.y0;
    if (rawW < 4 || rawH < 5) return;

    const padX = Math.max(2, rawH * 0.12);
    const padY = Math.max(2, rawH * 0.14);
    const normX = Math.max(0, seg.x0 - padX) / cw;
    const normY = Math.max(0, seg.y0 - padY) / ch;
    const normW = Math.min(1 - normX, (rawW + padX * 2) / cw);
    const normH = Math.min(1 - normY, (rawH + padY * 2) / ch);

    const appearance = sampleRegionAppearance(colorCanvas, normX, normY, normW, normH);
    const estimatedPt = Math.max(
      7,
      Math.min(64, Math.round(((rawH / ocrScale) * 0.86) * 4) / 4)
    );
    const targetWidthPt = rawW / ocrScale;
    const defaultFont = 'calibri';
    const calibratedScaleX = calibrateScaleX(
      seg.text,
      estimatedPt,
      targetWidthPt,
      defaultFont,
      appearance.estimatedWeight,
      false
    );

    blocks.push({
      blockId: `ocr_${pageNumber}_${extraRotation}_${lang}_${granularity}_${idx}`,
      text: seg.text,
      x: normX,
      y: normY,
      width: normW,
      height: normH,
      textX: Math.max(0, seg.x0 / cw),
      baselineY: Math.max(0, Math.min(1, (seg.y0 + rawH * 0.85) / ch)),
      fontSize: estimatedPt,
      fontFamily: defaultFont,
      fontWeight: appearance.estimatedWeight,
      bold: appearance.estimatedWeight >= 600,
      italic: false,
      scaleX: calibratedScaleX,
      textColor: appearance.textColor,
      bgColor: appearance.bgColor,
      bgBottomColor: appearance.bgBottomColor,
      scanMatch: true,
      source: 'ocr',
      confidence: seg.confidence,
    });
  });

  colorCanvas.width = 0;
  colorCanvas.height = 0;
  processedCanvas.width = 0;
  processedCanvas.height = 0;

  return blocks;
}

function overlapRatio(a, b) {
  const xOverlap = Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x));
  const yOverlap = Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));
  const inter = xOverlap * yOverlap;
  if (inter <= 0) return 0;
  const minArea = Math.min(a.width * a.height, b.width * b.height);
  return minArea > 0 ? inter / minArea : 0;
}

export function mergeNativeAndOcrBlocks(nativeBlocks, ocrBlocks) {
  if (!nativeBlocks?.length) return ocrBlocks || [];
  if (!ocrBlocks?.length) return nativeBlocks;

  const extraOcr = ocrBlocks.filter(
    (ocr) => !nativeBlocks.some((nat) => overlapRatio(nat, ocr) > 0.45)
  );
  return [...nativeBlocks, ...extraOcr];
}

export function pageNeedsAutoOcr(nativeBlocks) {
  if (!nativeBlocks || nativeBlocks.length === 0) return true;
  const totalChars = nativeBlocks.reduce((sum, b) => sum + (b.text || '').trim().length, 0);
  return nativeBlocks.length < 3 && totalChars < 15;
}
