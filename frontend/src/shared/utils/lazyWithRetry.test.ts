import { describe, expect, it } from 'vitest';
import { isChunkLoadError } from './lazyWithRetry';

describe('isChunkLoadError', () => {
  it('detects Vite, Webpack, CSS preload, and undefined default-export chunk errors', () => {
    expect(isChunkLoadError(new Error('Failed to fetch dynamically imported module: /assets/AiStudioRoot-abc.js'))).toBe(true);
    expect(isChunkLoadError(new Error('Importing a module script failed.'))).toBe(true);
    expect(isChunkLoadError(new Error('Unable to preload CSS for /assets/AiStudioRoot.css'))).toBe(true);
    expect(isChunkLoadError(new Error('ChunkLoadError: Lazy module resolved without default export'))).toBe(true);
    expect(isChunkLoadError(new TypeError("Cannot read properties of undefined (reading 'default')"))).toBe(true);
    expect(isChunkLoadError("undefined is not an object (evaluating 't.default')")).toBe(true);
  });

  it('ignores normal application runtime errors', () => {
    expect(isChunkLoadError(new Error('Network timeout'))).toBe(false);
    expect(isChunkLoadError(new TypeError("Cannot read properties of null (reading 'map')"))).toBe(false);
  });
});
