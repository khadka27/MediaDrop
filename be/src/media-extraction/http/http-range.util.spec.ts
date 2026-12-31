import { describe, expect, it } from 'vitest';
import { parseHttpRangeHeader } from './http-range.util.js';

describe('parseHttpRangeHeader', () => {
  it('returns full when header is absent', () => {
    expect(parseHttpRangeHeader(undefined, 1000)).toEqual({ kind: 'full' });
  });

  it('parses bounded, open-ended, and suffix byte ranges', () => {
    expect(parseHttpRangeHeader('bytes=0-99', 1000)).toEqual({
      kind: 'single',
      start: 0,
      end: 99,
      length: 100,
    });

    expect(parseHttpRangeHeader('bytes=500-', 1000)).toEqual({
      kind: 'single',
      start: 500,
      end: 999,
      length: 500,
    });

    expect(parseHttpRangeHeader('bytes=-200', 1000)).toEqual({
      kind: 'single',
      start: 800,
      end: 999,
      length: 200,
    });

    expect(parseHttpRangeHeader('bytes=500-5000', 1000)).toEqual({
      kind: 'single',
      start: 500,
      end: 999,
      length: 500,
    });
  });

  it('returns unsatisfiable for invalid or out-of-bounds ranges', () => {
    expect(parseHttpRangeHeader('bytes=1000-1200', 1000)).toEqual({
      kind: 'unsatisfiable',
    });
    expect(parseHttpRangeHeader('bytes=500-100', 1000)).toEqual({
      kind: 'unsatisfiable',
    });
    expect(parseHttpRangeHeader('items=0-5', 1000)).toEqual({
      kind: 'unsatisfiable',
    });
    expect(parseHttpRangeHeader('bytes=0-10,20-30', 1000)).toEqual({
      kind: 'unsatisfiable',
    });
  });
});
