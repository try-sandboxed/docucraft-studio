# DocuCraft Studio

A 100% client-side, privacy-first web PDF editor and document toolkit built with React, Vite, Tailwind CSS, PDF.js, `pdf-lib`, `jszip`, and `tesseract.js`.

**Zero backend. Zero uploads. $0 static hosting.** Every PDF render, OCR scan, font-matched text edit, merge, split, watermark, and compression runs locally inside your browser.

## Key Features

- **Seamless Font & Appearance Matching:** Automatically detects the original font family, weight (400–700), italic style, ink shade, and top-to-bottom paper background gradient. Fine-tune font (9 real document fonts), weight, half-point size, tracking, horizontal width scale, baseline nudge, and **Blend Scan** softness — exported at ~288 DPI so edited text blends naturally into native and scanned documents.
- **Automatic Client-Side OCR:** Scanned and JPG-converted PDFs are automatically scanned in-browser with Tesseract.js v6 before text editing, making image-based text clickable and editable inline (with English, Hindi, English + Hindi, Spanish, French, and German support).
- **Full Interactive Editor:** Edit existing text, add new text, whiteout/redact areas, draw freehand ink or highlights, place shapes/arrows, insert drawn/typed/uploaded signatures or stamps, manage pages (rotate, reorder, duplicate, insert blank, delete/restore), and Undo/Redo.
- **PDF Utilities:**
  - **Merge PDF:** Combine multiple PDFs with drag-and-drop reordering.
  - **Split PDF:** Extract custom page ranges (e.g., `1-3, 5`) or burst every page into individual PDFs zipped with JSZip.
  - **Watermark:** Add diagonal text watermarks with custom opacity, size, angle, and color.
  - **Compress:** Reduce file size locally with configurable resolution and JPEG quality presets.

## Quick Start (Local Development)

> **Important:** Make sure you open your terminal **inside** the extracted `docucraft-studio` folder (the folder containing `package.json`).

```bash
npm install
npm run dev
```

Open the local URL printed by Vite (typically `http://localhost:5173`) in Chrome, Edge, or Firefox.

## Production Build

```bash
npm run build
```

This generates static files in `dist/` ready for $0 hosting.

## Free Static Deployment

### Cloudflare Pages
1. Push this folder to a GitHub repository.
2. Go to Cloudflare Dashboard → **Workers & Pages** → **Create** → **Pages** → **Connect to Git**.
3. Set Build command to `npm run build` and Build output directory to `dist`.

### GitHub Pages
A ready-to-use GitHub Actions workflow is included in `.github/workflows/deploy.yml`.
1. Push to the `main` branch on GitHub.
2. In repository **Settings → Pages**, set Source to **GitHub Actions**.

## Manual Testing Checklist

1. **Seamless Text Editing:** Open a native PDF, click existing text, edit a word, and confirm the matched font, ink color, and paper background look identical both on screen and in the downloaded `-edited.pdf`.
2. **Scanned / JPG PDF Auto-OCR:** Open an image-only PDF; verify OCR runs automatically, clickable text boxes appear, and enabling **Blend Scan** blends edited text smoothly into the scanned page.
3. **Coordinate Accuracy:** Place a text overlay, whiteout box, and signature near page corners and after rotating a page 90°; verify exact placement in the exported PDF.
4. **Utilities:** Test Merge (3 files reordered), Split (range `1-2` and Burst to ZIP), Watermark, and Compress.
5. **Responsive Layout:** Resize browser to mobile width and verify toolbar wrapping, touch drawing, and clean scrolling.
