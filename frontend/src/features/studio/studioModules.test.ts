// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';

describe('Hub & Studio module smoke imports', () => {
  it('imports HubShell, AiStudioRoot, and all Studio JSX modules without ReferenceError', async () => {
    const modules = await Promise.all([
      import('../../shared/layout/HubShell'),
      import('./AiStudioRoot'),
      import('./components/SingleAnalyzer'),
      import('./components/MasteringStudio'),
      import('./components/AlbumCoverStudio'),
      import('./components/PhotoCoverEditor'),
      import('./components/TitleSelector'),
      import('./components/RhymeChecker'),
    ]);

    expect(typeof modules[0].HubShell).toBe('function');
    for (let i = 1; i < modules.length; i += 1) {
      expect(typeof (modules[i] as { default?: unknown }).default).toBe('function');
    }
  });
});
