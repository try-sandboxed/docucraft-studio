import { PDFDocument } from 'pdf-lib';
import JSZip from 'jszip';
import mammoth from 'mammoth/mammoth.browser';
import * as XLSX from 'xlsx';
import { getFriendlyPdfError, pdfjsLib } from './pdfjs';
import { pageNeedsAutoOcr, runPageOcr } from './ocrEngine';

const A4_W = 595.28;
const A4_H = 841.89;
const LETTER_W = 612;
const LETTER_H = 792;

function dataUrlToUint8Array(dataUrl) {
  const base64 = dataUrl.split(',')[1] || '';
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function loadImageElement(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not decode image file.'));
    img.src = src;
  });
}

function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error(`Could not read ${file.name}.`));
    reader.readAsDataURL(file);
  });
}

/**
 * Renders structured document blocks (headings, paragraphs, list items, tables)
 * onto crisp 2x A4 canvases and packs them into a multi-page PDF via pdf-lib.
 * Supports full Unicode (Hindi/Devanagari, currency symbols, smart quotes).
 */
async function renderBlocksToPdf(blocks, options = {}) {
  const { pageSize = 'a4', marginPt = 44 } = options;
  const pageW = pageSize === 'letter' ? LETTER_W : A4_W;
  const pageH = pageSize === 'letter' ? LETTER_H : A4_H;
  const dpi = 2; // 144 DPI crisp text & tables
  const cw = Math.round(pageW * dpi);
  const ch = Math.round(pageH * dpi);
  const margin = marginPt * dpi;
  const maxW = cw - margin * 2;

  const pageCanvases = [];
  let canvas = null;
  let ctx = null;
  let cursorY = margin;

  const newPage = () => {
    canvas = document.createElement('canvas');
    canvas.width = cw;
    canvas.height = ch;
    ctx = canvas.getContext('2d', { alpha: false });
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, cw, ch);
    cursorY = margin;
    pageCanvases.push(canvas);
  };

  const ensureSpace = (neededPx) => {
    if (!canvas || cursorY + neededPx > ch - margin) {
      newPage();
    }
  };

  const wrapLines = (text, fontStr, widthPx) => {
    ctx.font = fontStr;
    const paragraphs = String(text || '').split(/\r?\n/);
    const out = [];
    for (const para of paragraphs) {
      if (!para.trim()) {
        out.push('');
        continue;
      }
      const words = para.split(/\s+/);
      let line = '';
      for (const word of words) {
        const test = line ? `${line} ${word}` : word;
        if (ctx.measureText(test).width <= widthPx || !line) {
          line = test;
        } else {
          out.push(line);
          line = word;
        }
      }
      if (line) out.push(line);
    }
    return out;
  };

  newPage();

  for (const blk of blocks) {
    if (blk.type === 'page-break') {
      if (cursorY > margin + 20) newPage();
      continue;
    }

    if (blk.type === 'heading') {
      const level = blk.level || 1;
      const sizePt = level === 1 ? 18 : level === 2 ? 14.5 : 12.5;
      const fontStr = `700 ${sizePt * dpi}px Calibri, "Segoe UI", Arial, sans-serif`;
      const lineH = sizePt * dpi * 1.35;
      const lines = wrapLines(blk.text, fontStr, maxW);
      ensureSpace(lineH * Math.min(2, lines.length) + 12 * dpi);
      cursorY += 8 * dpi;
      ctx.font = fontStr;
      ctx.fillStyle = '#0f172a';
      ctx.textBaseline = 'top';
      for (const ln of lines) {
        ensureSpace(lineH);
        ctx.fillText(ln, margin, cursorY);
        cursorY += lineH;
      }
      cursorY += 6 * dpi;
      continue;
    }

    if (blk.type === 'paragraph' || blk.type === 'list-item') {
      const isList = blk.type === 'list-item';
      const sizePt = blk.fontSize || 11;
      const weight = blk.bold ? 700 : 400;
      const style = blk.italic ? 'italic' : 'normal';
      const fontStr = `${style} ${weight} ${sizePt * dpi}px Calibri, "Segoe UI", Arial, sans-serif`;
      const lineH = sizePt * dpi * 1.42;
      const indent = isList ? 16 * dpi : 0;
      const lines = wrapLines(blk.text, fontStr, maxW - indent);
      ctx.font = fontStr;
      ctx.fillStyle = '#18181b';
      ctx.textBaseline = 'top';
      lines.forEach((ln, idx) => {
        ensureSpace(lineH);
        if (isList && idx === 0) {
          ctx.fillText('•', margin + 4 * dpi, cursorY);
        }
        ctx.fillText(ln, margin + indent, cursorY);
        cursorY += lineH;
      });
      cursorY += (isList ? 3 : 6) * dpi;
      continue;
    }

    if (blk.type === 'table' && Array.isArray(blk.rows) && blk.rows.length > 0) {
      const colCount = Math.max(1, ...blk.rows.map((r) => r.length));
      const maxCols = Math.min(colCount, 10);
      const colW = maxW / maxCols;
      const fontSizePt = maxCols > 6 ? 8.5 : 9.5;
      const cellPad = 5 * dpi;
      const lineH = fontSizePt * dpi * 1.3;

      for (let rIdx = 0; rIdx < blk.rows.length; rIdx += 1) {
        const row = blk.rows[rIdx];
        const isHeader = rIdx === 0 && blk.hasHeader !== false;
        const fontStr = `${isHeader ? 700 : 400} ${fontSizePt * dpi}px Calibri, Arial, sans-serif`;
        ctx.font = fontStr;

        const wrappedCells = [];
        let maxLines = 1;
        for (let cIdx = 0; cIdx < maxCols; cIdx += 1) {
          const val = row[cIdx] != null ? String(row[cIdx]) : '';
          const lines = wrapLines(val, fontStr, Math.max(20, colW - cellPad * 2));
          const capped = lines.slice(0, 6);
          wrappedCells.push(capped);
          if (capped.length > maxLines) maxLines = capped.length;
        }

        const rowH = maxLines * lineH + cellPad * 2;
        ensureSpace(rowH);

        for (let cIdx = 0; cIdx < maxCols; cIdx += 1) {
          const x = margin + cIdx * colW;
          if (isHeader) {
            ctx.fillStyle = '#f1f5f9';
            ctx.fillRect(x, cursorY, colW, rowH);
          }
          ctx.strokeStyle = '#cbd5e1';
          ctx.lineWidth = 1;
          ctx.strokeRect(x, cursorY, colW, rowH);

          ctx.fillStyle = isHeader ? '#0f172a' : '#27272a';
          ctx.font = fontStr;
          ctx.textBaseline = 'top';
          wrappedCells[cIdx].forEach((ln, lIdx) => {
            ctx.fillText(ln, x + cellPad, cursorY + cellPad + lIdx * lineH, colW - cellPad * 2);
          });
        }
        cursorY += rowH;
      }
      cursorY += 10 * dpi;
    }
  }

  const pdfDoc = await PDFDocument.create();
  for (const pgCanvas of pageCanvases) {
    const jpegUrl = pgCanvas.toDataURL('image/jpeg', 0.92);
    const embedded = await pdfDoc.embedJpg(dataUrlToUint8Array(jpegUrl));
    const page = pdfDoc.addPage([pageW, pageH]);
    page.drawImage(embedded, { x: 0, y: 0, width: pageW, height: pageH });
    pgCanvas.width = 0;
    pgCanvas.height = 0;
  }

  return await pdfDoc.save();
}

function htmlToStructuredBlocks(htmlString) {
  const parser = new DOMParser();
  const doc = parser.parseFromString(htmlString || '', 'text/html');
  const blocks = [];

  const walk = (node) => {
    if (!node) return;
    if (node.nodeType === Node.TEXT_NODE) {
      const txt = node.textContent?.trim();
      if (txt) blocks.push({ type: 'paragraph', text: txt });
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;

    const tag = node.tagName.toLowerCase();
    if (tag === 'script' || tag === 'style') return;

    if (/^h[1-6]$/.test(tag)) {
      const txt = node.textContent?.trim();
      if (txt) blocks.push({ type: 'heading', level: Number(tag[1]), text: txt });
      return;
    }
    if (tag === 'table') {
      const rows = Array.from(node.querySelectorAll('tr')).map((tr) =>
        Array.from(tr.querySelectorAll('th,td')).map((cell) => cell.textContent?.trim() || '')
      );
      if (rows.length > 0) blocks.push({ type: 'table', rows, hasHeader: true });
      return;
    }
    if (tag === 'li') {
      const txt = node.textContent?.trim();
      if (txt) blocks.push({ type: 'list-item', text: txt });
      return;
    }
    if (tag === 'p' || tag === 'blockquote' || tag === 'pre') {
      const txt = node.textContent?.trim();
      if (txt) {
        const hasBold = Boolean(node.querySelector('strong,b')) && node.children.length === 1;
        blocks.push({ type: 'paragraph', text: txt, bold: hasBold });
      }
      return;
    }

    Array.from(node.childNodes).forEach(walk);
  };

  walk(doc.body);
  return blocks.length > 0 ? blocks : [{ type: 'paragraph', text: doc.body.textContent || '' }];
}

/**
 * 1. IMAGES -> PDF (JPG, PNG, WebP, GIF, BMP)
 */
export async function imagesToPdf(files, options = {}, onProgress) {
  const { pageSize = 'a4', marginPt = 24 } = options;
  const pdfDoc = await PDFDocument.create();

  for (let i = 0; i < files.length; i += 1) {
    const file = files[i];
    if (onProgress) onProgress(`Converting image ${i + 1} of ${files.length}...`);

    const dataUrl = await fileToDataUrl(file);
    const img = await loadImageElement(dataUrl);

    // Normalize any browser-supported image (WebP/GIF/BMP/PNG/JPG) via canvas
    const c = document.createElement('canvas');
    c.width = img.naturalWidth || img.width;
    c.height = img.naturalHeight || img.height;
    const ctx = c.getContext('2d', { alpha: false });
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(img, 0, 0);
    const jpgUrl = c.toDataURL('image/jpeg', 0.92);
    const embedded = await pdfDoc.embedJpg(dataUrlToUint8Array(jpgUrl));
    c.width = 0;
    c.height = 0;

    let pageW = A4_W;
    let pageH = A4_H;
    if (pageSize === 'letter') {
      pageW = LETTER_W;
      pageH = LETTER_H;
    } else if (pageSize === 'fit') {
      pageW = embedded.width * 0.75;
      pageH = embedded.height * 0.75;
    } else if (embedded.width > embedded.height) {
      // Auto-landscape for wide images
      [pageW, pageH] = [pageH, pageW];
    }

    const page = pdfDoc.addPage([pageW, pageH]);
    const pad = pageSize === 'fit' ? 0 : marginPt;
    const availW = Math.max(20, pageW - pad * 2);
    const availH = Math.max(20, pageH - pad * 2);
    const scale = Math.min(availW / embedded.width, availH / embedded.height);
    const drawW = embedded.width * scale;
    const drawH = embedded.height * scale;

    page.drawImage(embedded, {
      x: (pageW - drawW) / 2,
      y: (pageH - drawH) / 2,
      width: drawW,
      height: drawH,
    });
  }

  return await pdfDoc.save();
}

/**
 * 2. WORD (.docx) -> PDF
 */
export async function docxToPdf(file, options = {}, onProgress) {
  if (onProgress) onProgress('Reading Word document (.docx)...');
  const arrayBuffer = await file.arrayBuffer();
  const { value: html } = await mammoth.convertToHtml({ arrayBuffer });
  if (onProgress) onProgress('Laying out pages into PDF...');
  const blocks = htmlToStructuredBlocks(html);
  return await renderBlocksToPdf(blocks, options);
}

/**
 * 3. EXCEL / CSV (.xlsx, .xls, .csv, .ods) -> PDF
 */
export async function spreadsheetToPdf(file, options = {}, onProgress) {
  if (onProgress) onProgress('Parsing spreadsheet sheets...');
  const arrayBuffer = await file.arrayBuffer();
  const workbook = XLSX.read(arrayBuffer, { type: 'array' });
  const blocks = [];

  workbook.SheetNames.forEach((sheetName, idx) => {
    if (idx > 0) blocks.push({ type: 'page-break' });
    blocks.push({ type: 'heading', level: 2, text: sheetName });
    const sheet = workbook.Sheets[sheetName];
    const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' });
    const nonEmpty = rows.filter((r) => r.some((cell) => String(cell).trim() !== ''));
    if (nonEmpty.length > 0) {
      blocks.push({ type: 'table', rows: nonEmpty, hasHeader: true });
    } else {
      blocks.push({ type: 'paragraph', text: '(Empty sheet)' });
    }
  });

  if (onProgress) onProgress('Rendering tables into PDF...');
  return await renderBlocksToPdf(blocks, options);
}

/**
 * 4. TEXT / MARKDOWN / HTML (.txt, .md, .html, .json) -> PDF
 */
export async function textOrHtmlToPdf(file, options = {}, onProgress) {
  if (onProgress) onProgress('Formatting document into PDF...');
  const raw = await file.text();
  const ext = (file.name.split('.').pop() || '').toLowerCase();

  let blocks = [];
  if (ext === 'html' || ext === 'htm') {
    blocks = htmlToStructuredBlocks(raw);
  } else {
    const lines = raw.split(/\r?\n/);
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) {
        blocks.push({ type: 'paragraph', text: '' });
      } else if (trimmed.startsWith('### ')) {
        blocks.push({ type: 'heading', level: 3, text: trimmed.slice(4) });
      } else if (trimmed.startsWith('## ')) {
        blocks.push({ type: 'heading', level: 2, text: trimmed.slice(3) });
      } else if (trimmed.startsWith('# ')) {
        blocks.push({ type: 'heading', level: 1, text: trimmed.slice(2) });
      } else if (/^[-*•]\s+/.test(trimmed)) {
        blocks.push({ type: 'list-item', text: trimmed.replace(/^[-*•]\s+/, '') });
      } else {
        blocks.push({ type: 'paragraph', text: line });
      }
    }
  }

  return await renderBlocksToPdf(blocks, options);
}

/**
 * Smart helper: extracts positioned text lines per page (with auto-OCR fallback
 * for scanned/JPG PDFs when enableOcr is true).
 */
async function extractPagesStructuredText(pdfBytes, { enableOcr = true, onProgress } = {}) {
  const loadingTask = pdfjsLib.getDocument({
    data: pdfBytes.slice(),
    useSystemFonts: true,
    isEvalSupported: false,
  });
  const pdfDoc = await loadingTask.promise;
  const pagesData = [];

  for (let p = 1; p <= pdfDoc.numPages; p += 1) {
    if (onProgress) onProgress(`Reading page ${p} of ${pdfDoc.numPages}...`);
    const page = await pdfDoc.getPage(p);
    const vp = page.getViewport({ scale: 1 });
    const textContent = await page.getTextContent();

    const items = [];
    for (const item of textContent.items) {
      if (!item || typeof item.str !== 'string' || !item.str.trim()) continue;
      const tx = pdfjsLib.Util.transform(vp.transform, item.transform);
      const fontSize = Math.hypot(tx[2], tx[3]) || Math.abs(item.height) || 11;
      items.push({
        text: item.str.trim(),
        x: tx[4],
        y: tx[5],
        width: Math.max(4, item.width || fontSize * 0.5),
        fontSize,
        bold: /bold/i.test(item.fontName || ''),
      });
    }

    // Automatic OCR fallback for scanned / image-only PDFs
    if (enableOcr && pageNeedsAutoOcr(items)) {
      if (onProgress) onProgress(`Scanned page ${p} detected — running auto-OCR...`);
      const ocrBlocks = await runPageOcr(
        pdfDoc,
        p,
        0,
        'eng',
        (prog) => {
          if (onProgress) {
            onProgress(`OCR page ${p}/${pdfDoc.numPages}: ${Math.round((prog.progress || 0) * 100)}%`);
          }
        },
        'phrase'
      );
      for (const blk of ocrBlocks) {
        items.push({
          text: blk.text,
          x: blk.x * vp.width,
          y: blk.baselineY * vp.height,
          width: blk.width * vp.width,
          fontSize: blk.fontSize || 11,
          bold: Boolean(blk.bold),
        });
      }
    }

    // Group items into visual rows by Y proximity
    items.sort((a, b) => (Math.abs(a.y - b.y) <= 5 ? a.x - b.x : a.y - b.y));
    const rows = [];
    for (const it of items) {
      const lastRow = rows[rows.length - 1];
      if (lastRow && Math.abs(lastRow.y - it.y) <= Math.max(5, it.fontSize * 0.45)) {
        lastRow.cells.push(it);
      } else {
        rows.push({ y: it.y, fontSize: it.fontSize, cells: [it] });
      }
    }
    rows.forEach((r) => r.cells.sort((a, b) => a.x - b.x));

    pagesData.push({ pageNumber: p, rows });
  }

  return pagesData;
}

function escapeXml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '');
}

/**
 * 5. PDF -> WORD (.docx) — pure browser JSZip OOXML generator (zero Node polyfills)
 */
export async function pdfToDocx(pdfBytes, options = {}, onProgress) {
  try {
    const pagesData = await extractPagesStructuredText(pdfBytes, {
      enableOcr: options.enableOcr !== false,
      onProgress,
    });
    if (onProgress) onProgress('Building Microsoft Word (.docx) file...');

    const bodyParts = [];
    pagesData.forEach((pg, pIdx) => {
      if (pIdx > 0) {
        bodyParts.push('<w:p><w:r><w:br w:type="page"/></w:r></w:p>');
      }
      if (pg.rows.length === 0) {
        bodyParts.push('<w:p/>');
        return;
      }
      for (const row of pg.rows) {
        const lineText = row.cells.map((c) => c.text).join('  ').trim();
        if (!lineText) continue;
        const maxSize = Math.max(...row.cells.map((c) => c.fontSize || 11));
        const allBold = row.cells.every((c) => c.bold) || maxSize >= 15;
        const halfPts = Math.max(18, Math.min(44, Math.round(maxSize * 2)));
        const boldXml = allBold ? '<w:b/>' : '';
        const spaceAfter = maxSize >= 15 ? 180 : 100;
        bodyParts.push(
          `<w:p><w:pPr><w:spacing w:after="${spaceAfter}"/></w:pPr>` +
            `<w:r><w:rPr>${boldXml}<w:sz w:val="${halfPts}"/><w:szCs w:val="${halfPts}"/></w:rPr>` +
            `<w:t xml:space="preserve">${escapeXml(lineText)}</w:t></w:r></w:p>`
        );
      }
    });

    const documentXml =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
      '<w:body>' +
      bodyParts.join('') +
      '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1080" w:right="1080" w:bottom="1080" w:left="1080"/></w:sectPr>' +
      '</w:body></w:document>';

    const contentTypesXml =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
      '</Types>';

    const rootRelsXml =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
      '</Relationships>';

    const docRelsXml =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"/>';

    const zip = new JSZip();
    zip.file('[Content_Types].xml', contentTypesXml);
    zip.file('_rels/.rels', rootRelsXml);
    zip.file('word/_rels/document.xml.rels', docRelsXml);
    zip.file('word/document.xml', documentXml);

    return await zip.generateAsync({
      type: 'blob',
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    });
  } catch (err) {
    throw new Error(getFriendlyPdfError(err));
  }
}

/**
 * 6. PDF -> EXCEL (.xlsx)
 */
export async function pdfToExcel(pdfBytes, options = {}, onProgress) {
  try {
    const pagesData = await extractPagesStructuredText(pdfBytes, {
      enableOcr: options.enableOcr !== false,
      onProgress,
    });
    if (onProgress) onProgress('Building Excel (.xlsx) workbook...');

    const wb = XLSX.utils.book_new();
    pagesData.forEach((pg) => {
      const aoa = pg.rows.map((row) => {
        // Merge cells that are close horizontally; split into separate Excel columns on wider gaps
        const cols = [];
        let cur = '';
        let prevEnd = null;
        for (const cell of row.cells) {
          const gap = prevEnd == null ? 0 : cell.x - prevEnd;
          if (prevEnd != null && gap > Math.max(14, cell.fontSize * 1.25)) {
            cols.push(cur.trim());
            cur = cell.text;
          } else {
            cur = cur ? `${cur} ${cell.text}` : cell.text;
          }
          prevEnd = cell.x + cell.width;
        }
        if (cur.trim()) cols.push(cur.trim());
        return cols;
      });

      const sheet = XLSX.utils.aoa_to_sheet(aoa.length > 0 ? aoa : [['(No text detected)']]);
      XLSX.utils.book_append_sheet(wb, sheet, `Page ${pg.pageNumber}`);
    });

    const outArray = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
    return new Blob([outArray], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
  } catch (err) {
    throw new Error(getFriendlyPdfError(err));
  }
}

/**
 * 7. PDF -> IMAGES (PNG or JPG; single file or ZIP for multi-page)
 */
export async function pdfToImages(pdfBytes, baseName, options = {}, onProgress) {
  const { format = 'png', scale = 2.0 } = options;
  const mime = format === 'jpg' ? 'image/jpeg' : 'image/png';
  const ext = format === 'jpg' ? 'jpg' : 'png';

  try {
    const loadingTask = pdfjsLib.getDocument({
      data: pdfBytes.slice(),
      useSystemFonts: true,
      isEvalSupported: false,
    });
    const pdfDoc = await loadingTask.promise;
    const total = pdfDoc.numPages;
    const cleanBase = (baseName || 'document').replace(/\.pdf$/i, '');

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { alpha: false });

    if (total === 1) {
      if (onProgress) onProgress('Rendering page 1 to high-DPI image...');
      const page = await pdfDoc.getPage(1);
      const vp = page.getViewport({ scale });
      canvas.width = Math.max(1, Math.floor(vp.width));
      canvas.height = Math.max(1, Math.floor(vp.height));
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: ctx, viewport: vp }).promise;
      const dataUrl = canvas.toDataURL(mime, 0.92);
      canvas.width = 0;
      canvas.height = 0;
      return {
        blob: new Blob([dataUrlToUint8Array(dataUrl)], { type: mime }),
        filename: `${cleanBase}-page-1.${ext}`,
      };
    }

    const zip = new JSZip();
    const padLen = Math.max(2, String(total).length);

    for (let p = 1; p <= total; p += 1) {
      if (onProgress) onProgress(`Rendering page ${p} of ${total}...`);
      const page = await pdfDoc.getPage(p);
      const vp = page.getViewport({ scale });
      canvas.width = Math.max(1, Math.floor(vp.width));
      canvas.height = Math.max(1, Math.floor(vp.height));
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: ctx, viewport: vp }).promise;
      const dataUrl = canvas.toDataURL(mime, 0.92);
      const num = String(p).padStart(padLen, '0');
      zip.file(`${cleanBase}-page-${num}.${ext}`, dataUrlToUint8Array(dataUrl));
    }

    canvas.width = 0;
    canvas.height = 0;
    const blob = await zip.generateAsync({ type: 'blob' });
    return { blob, filename: `${cleanBase}-${ext}-pages.zip` };
  } catch (err) {
    throw new Error(getFriendlyPdfError(err));
  }
}

/**
 * 8. PDF -> PLAIN TEXT (.txt)
 */
export async function pdfToText(pdfBytes, options = {}, onProgress) {
  try {
    const pagesData = await extractPagesStructuredText(pdfBytes, {
      enableOcr: options.enableOcr !== false,
      onProgress,
    });
    const text = pagesData
      .map((pg) => {
        const body = pg.rows.map((r) => r.cells.map((c) => c.text).join(' ')).join('\n');
        return `--- Page ${pg.pageNumber} ---\n${body}`;
      })
      .join('\n\n');
    return new Blob([text], { type: 'text/plain;charset=utf-8' });
  } catch (err) {
    throw new Error(getFriendlyPdfError(err));
  }
}
