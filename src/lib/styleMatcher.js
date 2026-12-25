/**
 * Precision Font, Baseline & Appearance Matching Engine
 * Extracts true embedded PDF font metadata, auto-calibrates horizontal metrics,
 * samples clean paper background + ink shade, and renders 288-DPI seamless patches.
 */

export const DOCUMENT_FONTS = [
  { id: 'arial', label: 'Arial / Helvetica', css: 'Arial, Helvetica, sans-serif' },
  { id: 'calibri', label: 'Calibri / Clean Sans', css: 'Calibri, "Segoe UI", Roboto, Arial, sans-serif' },
  { id: 'roboto', label: 'Roboto', css: 'Roboto, Arial, sans-serif' },
  { id: 'inter', label: 'Inter / Modern Sans', css: 'Inter, "Helvetica Neue", Arial, sans-serif' },
  { id: 'verdana', label: 'Verdana', css: 'Verdana, Geneva, sans-serif' },
  { id: 'times', label: 'Times New Roman', css: '"Times New Roman", Times, "Libre Baskerville", serif' },
  { id: 'georgia', label: 'Georgia / Cambria', css: 'Georgia, Cambria, "Libre Baskerville", serif' },
  { id: 'garamond', label: 'Garamond', css: '"EB Garamond", Garamond, Georgia, serif' },
  { id: 'courier', label: 'Courier / Mono', css: '"Courier New", "IBM Plex Mono", Courier, monospace' },
];

export function getFontCss(fontId) {
  return DOCUMENT_FONTS.find((f) => f.id === fontId)?.css || DOCUMENT_FONTS[0].css;
}

/**
 * Maps PDF.js commonObjs font metadata + styleObj to the closest real document
 * font family, exact numeric weight (400/500/600/700), and italic flag.
 */
export function detectFontFromPdfMetadata(fontName = '', styleObj = {}, commonFontObj = null) {
  // Strip 6-letter PDF subset prefix like "BCDFEE+" from real font name
  const realName = String(commonFontObj?.name || '').replace(/^[A-Z]{6}\+/, '');
  const raw = `${realName} ${fontName} ${styleObj?.fontFamily || ''}`.toLowerCase();

  let fontFamily = 'arial';
  if (/calibri|carlito|segoe|tahoma|trebuchet/i.test(raw)) {
    fontFamily = 'calibri';
  } else if (/roboto|open\s?sans|lato|noto|source\s?sans/i.test(raw)) {
    fontFamily = 'roboto';
  } else if (/inter|sf\s?pro|avenir|proxima/i.test(raw)) {
    fontFamily = 'inter';
  } else if (/verdana|geneva/i.test(raw)) {
    fontFamily = 'verdana';
  } else if (/garamond|palatino|caslon|century/i.test(raw)) {
    fontFamily = 'garamond';
  } else if (/georgia|cambria|baskerville|book\s?antiqua/i.test(raw)) {
    fontFamily = 'georgia';
  } else if (/times|roman|minion|serif|nimbusrom/i.test(raw) && !/sans/i.test(raw)) {
    fontFamily = 'times';
  } else if (/courier|mono|consolas|menlo|code|fixed|inconsolata/i.test(raw)) {
    fontFamily = 'courier';
  } else if (styleObj?.fontFamily === 'serif') {
    fontFamily = 'times';
  } else if (styleObj?.fontFamily === 'monospace') {
    fontFamily = 'courier';
  }

  let fontWeight = 400;
  if (commonFontObj?.bold || /black|heavy|extrabold|bold|700|800|900|bd\b/i.test(raw)) {
    fontWeight = 700;
  } else if (/semibold|demibold|demi|600/i.test(raw)) {
    fontWeight = 600;
  } else if (/medium|500/i.test(raw)) {
    fontWeight = 500;
  }

  const italic = Boolean(
    commonFontObj?.italic || /italic|oblique|slant|it\b|bi\b/i.test(raw)
  );

  return {
    fontFamily,
    fontWeight,
    bold: fontWeight >= 600,
    italic,
    rawPdfFontName: realName || fontName || '',
  };
}

let sharedMeasureCtx = null;
function getMeasureCtx() {
  if (!sharedMeasureCtx && typeof document !== 'undefined') {
    const c = document.createElement('canvas');
    sharedMeasureCtx = c.getContext('2d');
  }
  return sharedMeasureCtx;
}

/**
 * Calibrates horizontal scaleX so the matched browser font occupies the exact
 * same width as the original PDF text run (eliminates shrink/stretch jumps).
 */
export function calibrateScaleX(
  text,
  fontSizePt,
  targetWidthPt,
  fontFamily = 'arial',
  fontWeight = 400,
  italic = false
) {
  if (!text || !targetWidthPt || targetWidthPt < 4) return 1;
  const ctx = getMeasureCtx();
  if (!ctx) return 1;

  const scale = 4;
  const fontCss = getFontCss(fontFamily);
  ctx.font = `${italic ? 'italic' : 'normal'} ${fontWeight} ${fontSizePt * scale}px ${fontCss}`;
  const measuredPt = ctx.measureText(String(text)).width / scale;
  if (!Number.isFinite(measuredPt) || measuredPt < 2) return 1;

  const ratio = targetWidthPt / measuredPt;
  const clamped = Math.max(0.84, Math.min(1.18, ratio));
  return Math.round(clamped * 100) / 100;
}

function rgbToHex(r, g, b) {
  return `#${[r, g, b]
    .map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0'))
    .join('')}`;
}

/**
 * Samples clean paper background (75th-percentile bright pixels along top & bottom
 * borders so nearby table lines/text never darken the patch), core ink shade,
 * stroke boldness heuristic, and scanned-paper texture cues.
 */
export function sampleRegionAppearance(canvas, normX, normY, normW, normH) {
  const fallback = {
    bgColor: '#ffffff',
    bgBottomColor: '#ffffff',
    textColor: '#18181b',
    estimatedWeight: 400,
    isScannedTexture: false,
  };

  if (!canvas || !canvas.width || !canvas.height) return fallback;

  try {
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const cw = canvas.width;
    const ch = canvas.height;

    const x0 = Math.max(0, Math.floor(normX * cw));
    const y0 = Math.max(0, Math.floor(normY * ch));
    const x1 = Math.min(cw - 1, Math.ceil((normX + normW) * cw));
    const y1 = Math.min(ch - 1, Math.ceil((normY + normH) * ch));

    const sampleCleanPaperRow = (py) => {
      const clampedY = Math.max(0, Math.min(ch - 1, py));
      const samples = [];
      const steps = 9;
      for (let i = 0; i < steps; i += 1) {
        const t = i / (steps - 1);
        const sx = Math.max(0, Math.min(cw - 1, Math.round(x0 + (x1 - x0) * t)));
        const d = ctx.getImageData(sx, clampedY, 1, 1).data;
        const luma = 0.299 * d[0] + 0.587 * d[1] + 0.114 * d[2];
        samples.push({ r: d[0], g: d[1], b: d[2], luma });
      }
      // Sort ascending by luminance and pick the upper quartile (clean paper, ignoring borders)
      samples.sort((a, b) => a.luma - b.luma);
      const clean = samples.slice(Math.floor(samples.length * 0.55));
      const avgR = clean.reduce((s, p) => s + p.r, 0) / clean.length;
      const avgG = clean.reduce((s, p) => s + p.g, 0) / clean.length;
      const avgB = clean.reduce((s, p) => s + p.b, 0) / clean.length;
      const meanL = clean.reduce((s, p) => s + p.luma, 0) / clean.length;
      const variance = clean.reduce((s, p) => s + (p.luma - meanL) ** 2, 0) / clean.length;
      const isNearWhite = avgR > 248 && avgG > 248 && avgB > 248 && variance < 5;
      return {
        hex: isNearWhite ? '#ffffff' : rgbToHex(avgR, avgG, avgB),
        luma: meanL,
        variance,
      };
    };

    const topSample = sampleCleanPaperRow(y0 - 2);
    const botSample = sampleCleanPaperRow(y1 + 2);
    const bgLuma = (topSample.luma + botSample.luma) / 2;
    const isScannedTexture =
      topSample.variance > 9 || botSample.variance > 9 || (bgLuma < 248 && bgLuma > 195);

    const bw = Math.max(2, x1 - x0);
    const bh = Math.max(2, y1 - y0);
    const patch = ctx.getImageData(x0, y0, bw, bh).data;
    const inkPixels = [];
    const stride = Math.max(1, Math.floor((bw * bh) / 500));
    let darkCount = 0;
    let totalSampled = 0;

    for (let i = 0; i < bw * bh; i += stride) {
      const idx = i * 4;
      const r = patch[idx];
      const g = patch[idx + 1];
      const b = patch[idx + 2];
      const luma = 0.299 * r + 0.587 * g + 0.114 * b;
      totalSampled += 1;
      if (Math.abs(bgLuma - luma) > 36) {
        darkCount += 1;
        inkPixels.push({ r, g, b, luma });
      }
    }

    let textColor = '#18181b';
    if (inkPixels.length >= 4) {
      // Pick the highest-contrast core ink pixels (avoids anti-aliased fringe graying)
      inkPixels.sort((a, b) => Math.abs(bgLuma - b.luma) - Math.abs(bgLuma - a.luma));
      const coreSlice = inkPixels.slice(0, Math.max(3, Math.floor(inkPixels.length * 0.2)));
      const ir = coreSlice.reduce((s, p) => s + p.r, 0) / coreSlice.length;
      const ig = coreSlice.reduce((s, p) => s + p.g, 0) / coreSlice.length;
      const ib = coreSlice.reduce((s, p) => s + p.b, 0) / coreSlice.length;
      textColor = rgbToHex(ir, ig, ib);
    }

    const inkDensity = darkCount / Math.max(1, totalSampled);
    const estimatedWeight = inkDensity > 0.34 ? 700 : inkDensity > 0.25 ? 500 : 400;

    return {
      bgColor: topSample.hex,
      bgBottomColor: botSample.hex,
      textColor,
      estimatedWeight,
      isScannedTexture,
    };
  } catch {
    return fallback;
  }
}

/**
 * Renders a 4x (~288 DPI) seamless replacement patch for pdf-lib export:
 * - Covers the exact original glyph bounding box with a gradient-blended paper fill
 * - Draws the edited text on the EXACT original PDF baselineY with calibrated scaleX
 * - Optional subtle scan-softness match for scanned/JPG documents
 * - Full Unicode support (Hindi/Devanagari, currency symbols, smart quotes)
 */
export function renderSeamlessTextPatch(ann, pageW, pageH) {
  const dpiScale = 4; // ~288 DPI
  const fontSizePt = Math.max(6, Math.min(96, Number(ann.fontSize) || 12));
  const fontWeight = ann.fontWeight || (ann.bold ? 700 : 400);
  const fontStyle = ann.italic ? 'italic' : 'normal';
  const fontCss = getFontCss(ann.fontFamily || 'arial');
  const letterSpacingPt = Number(ann.letterSpacing) || 0;
  const scaleX = Number(ann.scaleX) || 1;
  const baselineNudgePt = Number(ann.baselineOffset) || 0;

  const origXPt = (ann.origX ?? ann.x) * pageW;
  const origYPt = (ann.origY ?? ann.y) * pageH;
  const origWPt = Math.max(8, (ann.origWidth ?? ann.width ?? 0.1) * pageW);
  const origHPt = Math.max(fontSizePt * 1.15, (ann.origHeight ?? ann.height ?? 0.025) * pageH);

  // Use exact textX & baselineY when present (eliminates horizontal & vertical jumps)
  const textXPt = (ann.textX ?? ann.x) * pageW;
  const baselineYPt =
    ann.baselineY != null
      ? ann.baselineY * pageH + baselineNudgePt
      : ann.y * pageH + fontSizePt * 0.88 + baselineNudgePt;

  const textStr = String(ann.text || '');

  const measureCanvas = document.createElement('canvas');
  const mCtx = measureCanvas.getContext('2d');
  mCtx.font = `${fontStyle} ${fontWeight} ${fontSizePt * dpiScale}px ${fontCss}`;
  const rawMeasuredPx = mCtx.measureText(textStr).width;
  const extraTrackingPx = Math.max(0, textStr.length - 1) * letterSpacingPt * dpiScale;
  const textWidthPt = ((rawMeasuredPx + extraTrackingPx) / dpiScale) * scaleX + 4;

  const textTopPt = baselineYPt - fontSizePt * 0.98;
  const textBotPt = baselineYPt + fontSizePt * 0.34;

  const padPt = 1.5;
  const minXPt = Math.max(0, Math.min(origXPt, textXPt) - padPt);
  const minYPt = Math.max(0, Math.min(origYPt, textTopPt) - padPt);
  const maxXPt = Math.min(pageW, Math.max(origXPt + origWPt, textXPt + textWidthPt) + padPt);
  const maxYPt = Math.min(pageH, Math.max(origYPt + origHPt, textBotPt) + padPt);

  const patchWPt = Math.max(8, maxXPt - minXPt);
  const patchHPt = Math.max(8, maxYPt - minYPt);

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(4, Math.ceil(patchWPt * dpiScale));
  canvas.height = Math.max(4, Math.ceil(patchHPt * dpiScale));
  const ctx = canvas.getContext('2d');

  // 1. Gradient-matched paper cover over the exact original text box
  const bgTop = ann.bgColor || '#ffffff';
  const bgBot = ann.bgBottomColor || bgTop;
  const coverLocalX = (origXPt - minXPt) * dpiScale;
  const coverLocalY = (origYPt - minYPt) * dpiScale;
  const coverLocalW = origWPt * dpiScale;
  const coverLocalH = origHPt * dpiScale;

  const grad = ctx.createLinearGradient(0, coverLocalY, 0, coverLocalY + coverLocalH);
  grad.addColorStop(0, bgTop);
  grad.addColorStop(1, bgBot);

  ctx.save();
  if (ann.scanMatch) {
    ctx.shadowColor = bgTop;
    ctx.shadowBlur = 1.6 * dpiScale;
  }
  ctx.fillStyle = grad;
  ctx.fillRect(coverLocalX, coverLocalY, coverLocalW, coverLocalH);
  ctx.restore();

  // 2. Render updated text on exact PDF baseline with matched font & scaleX
  if (textStr.trim()) {
    ctx.save();
    const localTextX = (textXPt - minXPt) * dpiScale;
    const localBaselineY = (baselineYPt - minYPt) * dpiScale;

    ctx.font = `${fontStyle} ${fontWeight} ${fontSizePt * dpiScale}px ${fontCss}`;
    ctx.fillStyle = ann.color || '#18181b';
    ctx.textBaseline = 'alphabetic';

    if (ann.scanMatch) {
      ctx.globalAlpha = 0.94;
      ctx.filter = `blur(${(0.2 * dpiScale).toFixed(2)}px)`;
    }

    ctx.translate(localTextX, localBaselineY);
    if (scaleX !== 1) {
      ctx.scale(scaleX, 1);
    }

    if (letterSpacingPt === 0) {
      ctx.fillText(textStr, 0, 0);
    } else {
      let cursorX = 0;
      for (const ch of textStr) {
        ctx.fillText(ch, cursorX, 0);
        cursorX += ctx.measureText(ch).width + letterSpacingPt * dpiScale;
      }
    }
    ctx.restore();
  }

  const dataUrl = canvas.toDataURL('image/png');
  canvas.width = 0;
  canvas.height = 0;
  measureCanvas.width = 0;
  measureCanvas.height = 0;

  return {
    dataUrl,
    pdfX: minXPt,
    pdfY: pageH - maxYPt,
    width: patchWPt,
    height: patchHPt,
  };
}
