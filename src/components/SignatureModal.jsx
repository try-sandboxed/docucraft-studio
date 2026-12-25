import React, { useEffect, useRef, useState } from 'react';
import { ImagePlus, PenTool, RotateCcw, Type, X } from 'lucide-react';

const INK_COLORS = ['#18181b', '#0f766e', '#1d4ed8', '#b91c1c'];
const TYPED_STYLES = [
  { id: 'script', label: 'Classic', css: 'font-signature', canvasFont: '700 86px "Dancing Script", "Brush Script MT", cursive' },
  { id: 'elegant', label: 'Formal', css: 'font-signatureAlt', canvasFont: '400 88px "Great Vibes", cursive' },
  { id: 'clean', label: 'Handwritten', css: 'font-signatureClean', canvasFont: '700 84px "Caveat", cursive' },
];

export default function SignatureModal({ open, onClose, onInsert }) {
  const [tab, setTab] = useState('draw');
  const [inkColor, setInkColor] = useState('#18181b');
  const [strokeWidth, setStrokeWidth] = useState(4.5);
  const [typedText, setTypedText] = useState('');
  const [typedStyle, setTypedStyle] = useState(TYPED_STYLES[0].id);
  const [hasStroke, setHasStroke] = useState(false);

  const canvasRef = useRef(null);
  const drawingRef = useRef(false);
  const pointsRef = useRef([]);
  const fileInputRef = useRef(null);

  useEffect(() => {
    if (!open || tab !== 'draw') return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.getContext('2d').clearRect(0, 0, canvas.width, canvas.height);
    setHasStroke(false);
  }, [open, tab]);

  if (!open) return null;

  const getPointerPos = (e) => {
    const canvas = canvasRef.current;
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) * canvas.width) / rect.width,
      y: ((e.clientY - rect.top) * canvas.height) / rect.height,
    };
  };

  const handlePointerDown = (e) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.setPointerCapture(e.pointerId);
    drawingRef.current = true;
    pointsRef.current = [getPointerPos(e)];
  };

  const handlePointerMove = (e) => {
    if (!drawingRef.current) return;
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    const pt = getPointerPos(e);
    const pts = pointsRef.current;
    pts.push(pt);

    ctx.strokeStyle = inkColor;
    ctx.lineWidth = strokeWidth;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (pts.length >= 3) {
      const p0 = pts[pts.length - 3];
      const p1 = pts[pts.length - 2];
      const p2 = pts[pts.length - 1];
      const mid1 = { x: (p0.x + p1.x) / 2, y: (p0.y + p1.y) / 2 };
      const mid2 = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
      ctx.beginPath();
      ctx.moveTo(mid1.x, mid1.y);
      ctx.quadraticCurveTo(p1.x, p1.y, mid2.x, mid2.y);
      ctx.stroke();
    } else if (pts.length === 2) {
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      ctx.lineTo(pts[1].x, pts[1].y);
      ctx.stroke();
    }

    if (!hasStroke) setHasStroke(true);
  };

  const handlePointerUp = () => {
    drawingRef.current = false;
    pointsRef.current = [];
  };

  const clearPad = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.getContext('2d').clearRect(0, 0, canvas.width, canvas.height);
    setHasStroke(false);
  };

  const trimTransparentCanvas = (sourceCanvas) => {
    const ctx = sourceCanvas.getContext('2d');
    const { width, height } = sourceCanvas;
    const imgData = ctx.getImageData(0, 0, width, height).data;
    let minX = width;
    let minY = height;
    let maxX = 0;
    let maxY = 0;
    let found = false;

    for (let y = 0; y < height; y += 2) {
      for (let x = 0; x < width; x += 2) {
        if (imgData[(y * width + x) * 4 + 3] > 10) {
          found = true;
          if (x < minX) minX = x;
          if (y < minY) minY = y;
          if (x > maxX) maxX = x;
          if (y > maxY) maxY = y;
        }
      }
    }

    if (!found) return sourceCanvas;
    const pad = 16;
    const sx = Math.max(0, minX - pad);
    const sy = Math.max(0, minY - pad);
    const sw = Math.min(width - sx, maxX - minX + pad * 2);
    const sh = Math.min(height - sy, maxY - minY + pad * 2);

    const out = document.createElement('canvas');
    out.width = Math.max(40, sw);
    out.height = Math.max(24, sh);
    out.getContext('2d').drawImage(sourceCanvas, sx, sy, sw, sh, 0, 0, out.width, out.height);
    return out;
  };

  const insertDrawn = () => {
    const canvas = canvasRef.current;
    if (!canvas || !hasStroke) return;
    const trimmed = trimTransparentCanvas(canvas);
    onInsert({
      dataUrl: trimmed.toDataURL('image/png'),
      aspectRatio: trimmed.width / Math.max(1, trimmed.height),
      widthRatio: 0.26,
    });
    onClose();
  };

  const insertTyped = () => {
    const value = typedText.trim();
    if (!value) return;
    const styleObj = TYPED_STYLES.find((s) => s.id === typedStyle) || TYPED_STYLES[0];
    const offscreen = document.createElement('canvas');
    const ctx = offscreen.getContext('2d');
    ctx.font = styleObj.canvasFont;
    const metrics = ctx.measureText(value);
    const width = Math.max(220, Math.ceil(metrics.width + 64));
    const height = 148;

    offscreen.width = width;
    offscreen.height = height;
    ctx.font = styleObj.canvasFont;
    ctx.fillStyle = inkColor;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(value, width / 2, height / 2 + 4);

    onInsert({
      dataUrl: offscreen.toDataURL('image/png'),
      aspectRatio: width / height,
      widthRatio: 0.28,
    });
    onClose();
  };

  const handleImageUpload = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const img = new Image();
      img.onload = () => {
        onInsert({
          dataUrl,
          aspectRatio: img.width / Math.max(1, img.height),
          widthRatio: Math.min(0.35, Math.max(0.18, img.width / 1600)),
        });
        onClose();
      };
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const activeTypedStyle = TYPED_STYLES.find((s) => s.id === typedStyle) || TYPED_STYLES[0];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/55 p-4 backdrop-blur-[2px]">
      <div className="w-full max-w-lg overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-zinc-200 bg-zinc-950 px-5 py-4 text-white">
          <h2 className="text-sm font-bold tracking-wide">Insert Signature or Image</h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-zinc-400 transition hover:bg-zinc-800 hover:text-white"
            aria-label="Close modal"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex border-b border-zinc-200 bg-stone-50 px-4 pt-2">
          {[
            { id: 'draw', label: 'Draw', icon: PenTool },
            { id: 'type', label: 'Type', icon: Type },
            { id: 'upload', label: 'Upload Image', icon: ImagePlus },
          ].map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`-mb-px inline-flex items-center gap-1.5 border-b-2 px-3 py-2.5 text-xs font-semibold transition sm:text-sm ${
                tab === id
                  ? 'border-studio-600 text-studio-700'
                  : 'border-transparent text-zinc-500 hover:text-zinc-800'
              }`}
            >
              <Icon className="h-4 w-4" />
              {label}
            </button>
          ))}
        </div>

        <div className="p-5">
          {(tab === 'draw' || tab === 'type') && (
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-xs font-medium text-zinc-500">Ink:</span>
                {INK_COLORS.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    onClick={() => setInkColor(hex)}
                    className={`h-6 w-6 rounded-full border-2 transition ${
                      inkColor === hex
                        ? 'scale-110 border-studio-500 ring-2 ring-studio-200'
                        : 'border-white shadow'
                    }`}
                    style={{ backgroundColor: hex }}
                    aria-label={`Select ink color ${hex}`}
                  />
                ))}
              </div>
              {tab === 'draw' && (
                <div className="flex items-center gap-3">
                  <label className="flex items-center gap-1.5 text-xs text-zinc-500">
                    Tip
                    <input
                      type="range"
                      min={2}
                      max={10}
                      step={0.5}
                      value={strokeWidth}
                      onChange={(e) => setStrokeWidth(Number(e.target.value))}
                      className="w-16 accent-studio-600"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={clearPad}
                    className="inline-flex items-center gap-1 text-xs font-medium text-zinc-600 hover:text-zinc-900"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Clear
                  </button>
                </div>
              )}
            </div>
          )}

          {tab === 'draw' && (
            <div>
              <div className="checker-bg overflow-hidden rounded-xl border border-zinc-300">
                <canvas
                  ref={canvasRef}
                  width={900}
                  height={320}
                  onPointerDown={handlePointerDown}
                  onPointerMove={handlePointerMove}
                  onPointerUp={handlePointerUp}
                  onPointerCancel={handlePointerUp}
                  className="h-44 w-full touch-none cursor-crosshair sm:h-52"
                />
              </div>
              <div className="mt-4 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-xl border border-zinc-200 px-4 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={insertDrawn}
                  disabled={!hasStroke}
                  className="rounded-xl bg-zinc-900 px-4 py-2 text-sm font-semibold text-white transition hover:bg-studio-600 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  Place Signature
                </button>
              </div>
            </div>
          )}

          {tab === 'type' && (
            <div>
              <input
                type="text"
                value={typedText}
                onChange={(e) => setTypedText(e.target.value)}
                placeholder="Type your full name..."
                maxLength={40}
                className="w-full rounded-xl border border-zinc-300 px-3.5 py-2.5 text-sm outline-none focus:border-studio-500 focus:ring-2 focus:ring-studio-100"
                autoFocus
              />
              <div className="mt-2.5 flex gap-2">
                {TYPED_STYLES.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setTypedStyle(s.id)}
                    className={`flex-1 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition ${
                      typedStyle === s.id
                        ? 'border-studio-500 bg-studio-50 text-studio-700'
                        : 'border-zinc-200 text-zinc-600 hover:bg-zinc-50'
                    }`}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
              <div className="checker-bg mt-3 flex h-32 items-center justify-center rounded-xl border border-zinc-200 px-4">
                {typedText.trim() ? (
                  <span
                    className={`${activeTypedStyle.css} select-none text-4xl sm:text-5xl`}
                    style={{ color: inkColor }}
                  >
                    {typedText}
                  </span>
                ) : (
                  <span className="text-xs text-zinc-400">Preview appears here</span>
                )}
              </div>
              <div className="mt-4 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-xl border border-zinc-200 px-4 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={insertTyped}
                  disabled={!typedText.trim()}
                  className="rounded-xl bg-zinc-900 px-4 py-2 text-sm font-semibold text-white transition hover:bg-studio-600 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  Place Signature
                </button>
              </div>
            </div>
          )}

          {tab === 'upload' && (
            <div className="text-center">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/jpg"
                className="hidden"
                onChange={handleImageUpload}
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="flex w-full flex-col items-center justify-center rounded-xl border-2 border-dashed border-zinc-300 bg-stone-50 px-6 py-12 transition hover:border-studio-500 hover:bg-studio-50/40"
              >
                <ImagePlus className="h-9 w-9 text-studio-600" />
                <span className="mt-3 text-sm font-semibold text-zinc-900">
                  Choose a PNG or JPG image
                </span>
                <span className="mt-1 text-xs text-zinc-500">
                  Transparent PNG signatures, logos, or stamps work best
                </span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
