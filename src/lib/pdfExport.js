import { PDFDocument, StandardFonts, degrees, rgb } from 'pdf-lib';
import JSZip from 'jszip';
import { getFriendlyPdfError, pdfjsLib } from './pdfjs';
import { getFontCss, renderSeamlessTextPatch } from './styleMatcher';

export function hexToRgb(hex) {
  const clean = (hex || '#000000').replace('#', '');
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean.padEnd(6, '0').slice(0, 6);
  const num = parseInt(full, 16);
  return rgb(((num >> 16) & 255) / 255, ((num >> 8) & 255) / 255, (num & 255) / 255);
}

export function sanitizeWinAnsi(input) {
  return String(input || '')
    .replace(/\u00A0/g, ' ')
    .replace(/[\u2018\u2019\u201A\u2032]/g, "'")
    .replace(/[\u201C\u201D\u201E\u2033]/g, '"')
    .replace(/[\u2013\u2014\u2212]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/\u2022/g, '*')
    .replace(/[\u2190-\u2199]/g, '->')
    .replace(/[^\x09\x0A\x0D\x20-\x7E\xA0-\xFF]/g, '');
}

function dataUrlToBytes(dataUrl) {
  const [header, base64] = dataUrl.split(',');
  const mimeMatch = header.match(/data:([^;]+)/);
  const mimeType = mimeMatch ? mimeMatch[1] : 'image/png';
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return { bytes, mimeType };
}

/**
 * Renders a multi-line new text annotation at 4x (~288 DPI) using the exact
 * selected document font family, weight, tracking, and Unicode glyphs.
 */
function renderNewTextToPatch(ann, pageW, pageH) {
  const textStr = String(ann.text || '');
  if (!textStr.trim()) return null;

  const dpiScale = 4;
  const fontSizePt = Math.max(6, Math.min(96, Number(ann.fontSize) || 14));
  const fontWeight = ann.fontWeight || (ann.bold ? 700 : 400);
  const fontStyle = ann.italic ? 'italic' : 'normal';
  const fontCss = getFontCss(ann.fontFamily || 'arial');
  const lineHeightPt = fontSizePt * 1.25;
  const letterSpacingPt = Number(ann.letterSpacing) || 0;
  const maxWidthPt = Math.max(40, (1 - ann.x) * pageW - 8);

  const mCanvas = document.createElement('canvas');
  const mCtx = mCanvas.getContext('2d');
  mCtx.font = `${fontStyle} ${fontWeight} ${fontSizePt * dpiScale}px ${fontCss}`;

  const rawParagraphs = textStr.split('\n');
  const lines = [];
  for (const para of rawParagraphs) {
    const words = para.split(' ');
    let current = '';
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      const wPt =
        (mCtx.measureText(candidate).width + Math.max(0, candidate.length - 1) * letterSpacingPt * dpiScale) /
        dpiScale;
      if (wPt <= maxWidthPt || !current) {
        current = candidate;
      } else {
        lines.push(current);
        current = word;
      }
    }
    lines.push(current);
  }

  let widestPt = 16;
  for (const line of lines) {
    const wPt =
      (mCtx.measureText(line).width + Math.max(0, line.length - 1) * letterSpacingPt * dpiScale) /
      dpiScale;
    if (wPt > widestPt) widestPt = wPt;
  }

  const padPt = 3;
  const boxWPt = Math.min(maxWidthPt + padPt * 2, widestPt + padPt * 2 + 4);
  const boxHPt = lines.length * lineHeightPt + padPt * 2;

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(4, Math.ceil(boxWPt * dpiScale));
  canvas.height = Math.max(4, Math.ceil(boxHPt * dpiScale));
  const ctx = canvas.getContext('2d');

  if (ann.bgColor && ann.bgColor !== 'transparent') {
    ctx.fillStyle = ann.bgColor;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }

  ctx.font = `${fontStyle} ${fontWeight} ${fontSizePt * dpiScale}px ${fontCss}`;
  ctx.fillStyle = ann.color || '#18181b';
  ctx.textBaseline = 'alphabetic';

  lines.forEach((line, idx) => {
    const yPx = (padPt + fontSizePt * 0.9 + idx * lineHeightPt) * dpiScale;
    if (letterSpacingPt === 0) {
      ctx.fillText(line, padPt * dpiScale, yPx);
    } else {
      let cx = padPt * dpiScale;
      for (const ch of line) {
        ctx.fillText(ch, cx, yPx);
        cx += ctx.measureText(ch).width + letterSpacingPt * dpiScale;
      }
    }
  });

  const dataUrl = canvas.toDataURL('image/png');
  canvas.width = 0;
  canvas.height = 0;
  mCanvas.width = 0;
  mCanvas.height = 0;

  const pdfX = Math.max(0, ann.x * pageW - padPt);
  const pdfY = pageH - ann.y * pageH - boxHPt + padPt;

  return { dataUrl, pdfX, pdfY, width: boxWPt, height: boxHPt };
}

function renderDrawStrokeToPng(ann, pageW, pageH) {
  const points = ann.points || [];
  if (points.length < 2) return null;

  const scale = 2.5;
  const cw = Math.max(2, Math.round(pageW * scale));
  const ch = Math.max(2, Math.round(pageH * scale));
  const canvas = document.createElement('canvas');
  canvas.width = cw;
  canvas.height = ch;
  const ctx = canvas.getContext('2d');

  ctx.strokeStyle = ann.color || '#0d9488';
  ctx.globalAlpha = ann.opacity ?? 1;
  ctx.lineWidth = Math.max(1, (ann.strokeWidth || 3) * scale);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  ctx.beginPath();
  ctx.moveTo(points[0].x * cw, points[0].y * ch);
  for (let i = 1; i < points.length - 1; i += 1) {
    const midX = ((points[i].x + points[i + 1].x) / 2) * cw;
    const midY = ((points[i].y + points[i + 1].y) / 2) * ch;
    ctx.quadraticCurveTo(points[i].x * cw, points[i].y * ch, midX, midY);
  }
  const last = points[points.length - 1];
  ctx.lineTo(last.x * cw, last.y * ch);
  ctx.stroke();

  const dataUrl = canvas.toDataURL('image/png');
  canvas.width = 0;
  canvas.height = 0;
  return dataUrl;
}

async function addNormalizedPage(outputDoc, srcDoc, pageMeta) {
  if (pageMeta.isBlank) {
    const w = pageMeta.blankWidth || 612;
    const h = pageMeta.blankHeight || 792;
    const isRotated = pageMeta.rotation === 90 || pageMeta.rotation === 270;
    const page = outputDoc.addPage(isRotated ? [h, w] : [w, h]);
    const size = page.getSize();
    return { page, width: size.width, height: size.height };
  }

  const srcPage = srcDoc.getPage(pageMeta.originalIndex);
  const baseRotation = srcPage.getRotation()?.angle || 0;
  const totalRotation = ((baseRotation + (pageMeta.rotation || 0)) % 360 + 360) % 360;

  if (totalRotation === 0) {
    const [copied] = await outputDoc.copyPages(srcDoc, [pageMeta.originalIndex]);
    outputDoc.addPage(copied);
    const { width, height } = copied.getSize();
    return { page: copied, width, height };
  }

  const { width: srcW, height: srcH } = srcPage.getSize();
  const embedded = await outputDoc.embedPage(srcPage);

  if (totalRotation === 90) {
    const page = outputDoc.addPage([srcH, srcW]);
    page.drawPage(embedded, {
      x: 0,
      y: srcW,
      width: srcW,
      height: srcH,
      rotate: degrees(-90),
    });
    return { page, width: srcH, height: srcW };
  }

  if (totalRotation === 180) {
    const page = outputDoc.addPage([srcW, srcH]);
    page.drawPage(embedded, {
      x: srcW,
      y: srcH,
      width: srcW,
      height: srcH,
      rotate: degrees(180),
    });
    return { page, width: srcW, height: srcH };
  }

  const page = outputDoc.addPage([srcH, srcW]);
  page.drawPage(embedded, {
    x: srcH,
    y: 0,
    width: srcW,
    height: srcH,
    rotate: degrees(90),
  });
  return { page, width: srcH, height: srcW };
}

export async function exportEditedPdf(originalBytes, pagesState, annotationsByPageId) {
  try {
    const srcDoc = await PDFDocument.load(originalBytes.slice(), { ignoreEncryption: false });
    const outputDoc = await PDFDocument.create();
    const imageCache = new Map();

    for (const pageMeta of pagesState) {
      if (pageMeta.deleted) continue;

      const { page, width: pageW, height: pageH } = await addNormalizedPage(
        outputDoc,
        srcDoc,
        pageMeta
      );

      const items = annotationsByPageId[pageMeta.id] || [];

      for (const ann of items) {
        if (ann.type === 'whiteout') {
          const rectW = Math.max(0.002, ann.width) * pageW;
          const rectH = Math.max(0.002, ann.height) * pageH;
          const pdfX = ann.x * pageW;
          const pdfY = pageH - ann.y * pageH - rectH;

          page.drawRectangle({
            x: pdfX,
            y: pdfY,
            width: rectW,
            height: rectH,
            color: hexToRgb(ann.color || '#ffffff'),
          });
        } else if (ann.type === 'text-replace') {
          // 300-DPI seamless font-matched & gradient-blended replacement patch
          const patch = renderSeamlessTextPatch(ann, pageW, pageH);
          const { bytes } = dataUrlToBytes(patch.dataUrl);
          const embeddedPatch = await outputDoc.embedPng(bytes);
          page.drawImage(embeddedPatch, {
            x: patch.pdfX,
            y: patch.pdfY,
            width: patch.width,
            height: patch.height,
          });
        } else if (ann.type === 'text') {
          const patch = renderNewTextToPatch(ann, pageW, pageH);
          if (patch) {
            const { bytes } = dataUrlToBytes(patch.dataUrl);
            const embeddedText = await outputDoc.embedPng(bytes);
            page.drawImage(embeddedText, {
              x: patch.pdfX,
              y: patch.pdfY,
              width: patch.width,
              height: patch.height,
            });
          }
        } else if (ann.type === 'shape') {
          const sx = ann.x * pageW;
          const syTop = ann.y * pageH;
          const sw = Math.max(2, ann.width * pageW);
          const sh = Math.max(2, ann.height * pageH);
          const pdfY = pageH - syTop - sh;
          const strokeWidth = Math.max(1, Number(ann.strokeWidth) || 2);
          const strokeColor = hexToRgb(ann.color || '#dc2626');
          const fillOpts =
            ann.fillColor && ann.fillColor !== 'transparent'
              ? { color: hexToRgb(ann.fillColor), opacity: 0.2 }
              : {};

          if (ann.shapeType === 'rect') {
            page.drawRectangle({
              x: sx,
              y: pdfY,
              width: sw,
              height: sh,
              borderColor: strokeColor,
              borderWidth: strokeWidth,
              ...fillOpts,
            });
          } else if (ann.shapeType === 'ellipse') {
            page.drawEllipse({
              x: sx + sw / 2,
              y: pdfY + sh / 2,
              xScale: sw / 2,
              yScale: sh / 2,
              borderColor: strokeColor,
              borderWidth: strokeWidth,
              ...fillOpts,
            });
          } else if (ann.shapeType === 'line' || ann.shapeType === 'arrow') {
            const x1 = (ann.x1 ?? ann.x) * pageW;
            const y1 = pageH - (ann.y1 ?? ann.y) * pageH;
            const x2 = (ann.x2 ?? ann.x + ann.width) * pageW;
            const y2 = pageH - (ann.y2 ?? ann.y + ann.height) * pageH;

            page.drawLine({
              start: { x: x1, y: y1 },
              end: { x: x2, y: y2 },
              thickness: strokeWidth,
              color: strokeColor,
            });

            if (ann.shapeType === 'arrow') {
              const angle = Math.atan2(y2 - y1, x2 - x1);
              const headLen = Math.max(8, strokeWidth * 4);
              page.drawLine({
                start: { x: x2, y: y2 },
                end: {
                  x: x2 - headLen * Math.cos(angle - Math.PI / 6),
                  y: y2 - headLen * Math.sin(angle - Math.PI / 6),
                },
                thickness: strokeWidth,
                color: strokeColor,
              });
              page.drawLine({
                start: { x: x2, y: y2 },
                end: {
                  x: x2 - headLen * Math.cos(angle + Math.PI / 6),
                  y: y2 - headLen * Math.sin(angle + Math.PI / 6),
                },
                thickness: strokeWidth,
                color: strokeColor,
              });
            }
          }
        } else if (ann.type === 'draw') {
          const strokeDataUrl = renderDrawStrokeToPng(ann, pageW, pageH);
          if (strokeDataUrl) {
            const { bytes } = dataUrlToBytes(strokeDataUrl);
            const embeddedStroke = await outputDoc.embedPng(bytes);
            page.drawImage(embeddedStroke, {
              x: 0,
              y: 0,
              width: pageW,
              height: pageH,
            });
          }
        } else if (ann.type === 'image') {
          let embeddedImg = imageCache.get(ann.dataUrl);
          if (!embeddedImg) {
            const { bytes, mimeType } = dataUrlToBytes(ann.dataUrl);
            if (mimeType.includes('jpeg') || mimeType.includes('jpg')) {
              embeddedImg = await outputDoc.embedJpg(bytes);
            } else {
              embeddedImg = await outputDoc.embedPng(bytes);
            }
            imageCache.set(ann.dataUrl, embeddedImg);
          }

          const imgW = Math.max(0.005, ann.width) * pageW;
          const imgH = Math.max(0.005, ann.height) * pageH;
          const pdfX = ann.x * pageW;
          const pdfY = pageH - ann.y * pageH - imgH;

          page.drawImage(embeddedImg, {
            x: pdfX,
            y: pdfY,
            width: imgW,
            height: imgH,
          });
        }
      }
    }

    if (outputDoc.getPageCount() === 0) {
      throw new Error('Cannot export an empty PDF. Restore at least one page.');
    }

    return await outputDoc.save();
  } catch (err) {
    throw new Error(getFriendlyPdfError(err));
  }
}

export async function mergePdfs(fileEntries) {
  try {
    const merged = await PDFDocument.create();
    for (const entry of fileEntries) {
      const src = await PDFDocument.load(entry.bytes.slice(), { ignoreEncryption: false });
      const indices = src.getPageIndices();
      const copied = await merged.copyPages(src, indices);
      copied.forEach((p) => merged.addPage(p));
    }
    return await merged.save();
  } catch (err) {
    throw new Error(getFriendlyPdfError(err));
  }
}

export async function extractPdfPages(originalBytes, zeroBasedIndices) {
  try {
    const src = await PDFDocument.load(originalBytes.slice(), { ignoreEncryption: false });
    const out = await PDFDocument.create();
    const copied = await out.copyPages(src, zeroBasedIndices);
    copied.forEach((p) => out.addPage(p));
    return await out.save();
  } catch (err) {
    throw new Error(getFriendlyPdfError(err));
  }
}

export async function burstPdfToZip(originalBytes, baseFileName) {
  try {
    const src = await PDFDocument.load(originalBytes.slice(), { ignoreEncryption: false });
    const zip = new JSZip();
    const cleanBase = (baseFileName || 'document').replace(/\.pdf$/i, '');
    const padWidth = String(src.getPageCount()).length;

    for (let i = 0; i < src.getPageCount(); i += 1) {
      const singleDoc = await PDFDocument.create();
      const [page] = await singleDoc.copyPages(src, [i]);
      singleDoc.addPage(page);
      const bytes = await singleDoc.save();
      const pageLabel = String(i + 1).padStart(Math.max(2, padWidth), '0');
      zip.file(`${cleanBase}-page-${pageLabel}.pdf`, bytes);
    }

    return await zip.generateAsync({ type: 'blob' });
  } catch (err) {
    throw new Error(getFriendlyPdfError(err));
  }
}

export async function applyWatermark(originalBytes, options) {
  const {
    text = 'CONFIDENTIAL',
    opacity = 0.25,
    fontSize = 54,
    color = '#dc2626',
    angle = 45,
  } = options;

  try {
    const safeText = sanitizeWinAnsi(text) || 'WATERMARK';
    const pdfDoc = await PDFDocument.load(originalBytes.slice(), { ignoreEncryption: false });
    const font = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
    const rgbColor = hexToRgb(color);
    const pages = pdfDoc.getPages();
    const rad = (angle * Math.PI) / 180;

    for (const page of pages) {
      const { width, height } = page.getSize();
      const textWidth = font.widthOfTextAtSize(safeText, fontSize);
      const textHeight = font.heightAtSize(fontSize);

      const cx = width / 2;
      const cy = height / 2;
      const dx = (textWidth / 2) * Math.cos(rad) - (textHeight / 2) * Math.sin(rad);
      const dy = (textWidth / 2) * Math.sin(rad) + (textHeight / 2) * Math.cos(rad);

      page.drawText(safeText, {
        x: cx - dx,
        y: cy - dy,
        size: fontSize,
        font,
        color: rgbColor,
        opacity,
        rotate: degrees(angle),
      });
    }

    return await pdfDoc.save();
  } catch (err) {
    throw new Error(getFriendlyPdfError(err));
  }
}

export async function compressPdf(originalBytes, options = {}, onProgress) {
  const { quality = 0.65, scale = 1.25 } = options;

  try {
    const loadingTask = pdfjsLib.getDocument({
      data: originalBytes.slice(),
      useSystemFonts: true,
      isEvalSupported: false,
    });
    const pdfjsDoc = await loadingTask.promise;
    const total = pdfjsDoc.numPages;

    const outputDoc = await PDFDocument.create();
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { alpha: false });

    for (let i = 1; i <= total; i += 1) {
      const page = await pdfjsDoc.getPage(i);
      const unscaledViewport = page.getViewport({ scale: 1 });
      const renderViewport = page.getViewport({ scale });

      canvas.width = Math.max(1, Math.floor(renderViewport.width));
      canvas.height = Math.max(1, Math.floor(renderViewport.height));

      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      await page.render({ canvasContext: ctx, viewport: renderViewport }).promise;

      const jpegDataUrl = canvas.toDataURL('image/jpeg', quality);
      const { bytes } = dataUrlToBytes(jpegDataUrl);
      const embeddedJpg = await outputDoc.embedJpg(bytes);

      const newPage = outputDoc.addPage([unscaledViewport.width, unscaledViewport.height]);
      newPage.drawImage(embeddedJpg, {
        x: 0,
        y: 0,
        width: unscaledViewport.width,
        height: unscaledViewport.height,
      });

      if (onProgress) {
        onProgress(i, total);
      }
    }

    canvas.width = 0;
    canvas.height = 0;

    return await outputDoc.save({ useObjectStreams: true });
  } catch (err) {
    throw new Error(getFriendlyPdfError(err));
  }
}
