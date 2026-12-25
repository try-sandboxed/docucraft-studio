export function parsePageRange(input, totalPages) {
  const trimmed = (input || '').trim();
  if (!trimmed) {
    return { indices: [], error: 'Enter at least one page or range (e.g. 1-3, 5).' };
  }

  const parts = trimmed.split(',');
  const seen = new Set();
  const indices = [];

  for (const rawPart of parts) {
    const part = rawPart.trim();
    if (!part) continue;

    if (/^\d+$/.test(part)) {
      const pageNum = Number(part);
      if (pageNum < 1 || pageNum > totalPages) {
        return {
          indices: [],
          error: `Page ${pageNum} is out of range. This document has ${totalPages} page${totalPages === 1 ? '' : 's'}.`,
        };
      }
      const zeroIdx = pageNum - 1;
      if (!seen.has(zeroIdx)) {
        seen.add(zeroIdx);
        indices.push(zeroIdx);
      }
    } else if (/^\d+\s*-\s*\d+$/.test(part)) {
      const [startStr, endStr] = part.split('-');
      const start = Number(startStr.trim());
      const end = Number(endStr.trim());

      if (start < 1 || end < 1 || start > totalPages || end > totalPages) {
        return {
          indices: [],
          error: `Range "${part}" is out of bounds (1–${totalPages}).`,
        };
      }

      const step = start <= end ? 1 : -1;
      for (let p = start; step > 0 ? p <= end : p >= end; p += step) {
        const zeroIdx = p - 1;
        if (!seen.has(zeroIdx)) {
          seen.add(zeroIdx);
          indices.push(zeroIdx);
        }
      }
    } else {
      return {
        indices: [],
        error: `Invalid syntax "${part}". Use numbers and ranges separated by commas (e.g. 1-3, 5).`,
      };
    }
  }

  if (indices.length === 0) {
    return { indices: [], error: 'No valid pages matched that range.' };
  }

  return { indices, error: null };
}
