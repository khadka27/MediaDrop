export type ParsedByteRange =
  | { kind: 'full' }
  | { kind: 'single'; start: number; end: number; length: number }
  | { kind: 'unsatisfiable' };

export function parseHttpRangeHeader(
  rangeHeader: string | undefined,
  totalSize: number,
): ParsedByteRange {
  if (!rangeHeader) {
    return { kind: 'full' };
  }

  if (totalSize <= 0) {
    return { kind: 'unsatisfiable' };
  }

  const trimmed = rangeHeader.trim();
  if (!trimmed.toLowerCase().startsWith('bytes=')) {
    return { kind: 'unsatisfiable' };
  }

  const spec = trimmed.slice(6).trim();
  if (!spec || spec.includes(',')) {
    return { kind: 'unsatisfiable' };
  }

  const dashIndex = spec.indexOf('-');
  if (dashIndex === -1) {
    return { kind: 'unsatisfiable' };
  }

  const startPart = spec.slice(0, dashIndex).trim();
  const endPart = spec.slice(dashIndex + 1).trim();

  if (startPart === '' && endPart === '') {
    return { kind: 'unsatisfiable' };
  }

  if (startPart === '') {
    // Suffix byte range: bytes=-N
    if (!/^\d+$/.test(endPart)) {
      return { kind: 'unsatisfiable' };
    }
    const suffixLength = Number(endPart);
    if (!Number.isSafeInteger(suffixLength) || suffixLength <= 0) {
      return { kind: 'unsatisfiable' };
    }
    const start = Math.max(0, totalSize - suffixLength);
    const end = totalSize - 1;
    return {
      kind: 'single',
      start,
      end,
      length: end - start + 1,
    };
  }

  if (!/^\d+$/.test(startPart)) {
    return { kind: 'unsatisfiable' };
  }
  const start = Number(startPart);
  if (!Number.isSafeInteger(start) || start >= totalSize) {
    return { kind: 'unsatisfiable' };
  }

  if (endPart === '') {
    const end = totalSize - 1;
    return {
      kind: 'single',
      start,
      end,
      length: end - start + 1,
    };
  }

  if (!/^\d+$/.test(endPart)) {
    return { kind: 'unsatisfiable' };
  }
  const parsedEnd = Number(endPart);
  if (!Number.isSafeInteger(parsedEnd) || parsedEnd < start) {
    return { kind: 'unsatisfiable' };
  }

  const end = Math.min(parsedEnd, totalSize - 1);
  return {
    kind: 'single',
    start,
    end,
    length: end - start + 1,
  };
}
