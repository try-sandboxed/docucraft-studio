export function downloadBlob(blobOrBytes, filename, mimeType = 'application/pdf') {
  const blob =
    blobOrBytes instanceof Blob
      ? blobOrBytes
      : new Blob([blobOrBytes], { type: mimeType });

  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);

  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function withSuffix(filename, suffix, extension = '.pdf') {
  const safeName = (filename || 'document.pdf').trim();
  const base = safeName.replace(/\.pdf$/i, '');
  return `${base}-${suffix}${extension}`;
}

export function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const value = bytes / 1024 ** i;
  return `${value >= 100 || i === 0 ? Math.round(value) : value.toFixed(2)} ${units[i]}`;
}
