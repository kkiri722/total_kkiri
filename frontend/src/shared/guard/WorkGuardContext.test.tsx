// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LanguageProvider } from '../i18n/LanguageContext';
import {
  WorkGuardProvider,
  isRefreshKeyShortcut,
  suppressWorkGuardFor,
  summarizeWorkGuards,
  useRegisterWorkGuard,
  useWorkGuard,
} from './WorkGuardContext';

function TestNavButton({ onProceed }: { onProceed: () => void }) {
  const { confirmNavigation } = useWorkGuard();
  return (
    <button type="button" onClick={() => confirmNavigation(onProceed)}>
      navigate-away
    </button>
  );
}

function TestWorker({
  id,
  active,
  processing = false,
  blockTabLeave = false,
  unsavedOnly = false,
  labelKo = '커버 에디터',
  labelEn = 'Cover Editor',
}: {
  id: string;
  active: boolean;
  processing?: boolean;
  blockTabLeave?: boolean;
  unsavedOnly?: boolean;
  labelKo?: string;
  labelEn?: string;
}) {
  useRegisterWorkGuard(id, {
    active,
    processing,
    blockTabLeave,
    unsavedOnly,
    labelKo,
    labelEn,
  });
  return <div>worker</div>;
}

describe('WorkGuardContext', () => {
  let container: HTMLDivElement | null = null;
  let root: ReturnType<typeof createRoot> | null = null;

  beforeEach(() => {
    suppressWorkGuardFor(0);
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    suppressWorkGuardFor(0);
    if (root) {
      act(() => {
        root?.unmount();
      });
    }
    container?.remove();
    container = null;
    root = null;
    vi.restoreAllMocks();
  });

  it('detects refresh shortcuts accurately without hijacking normal keys', () => {
    expect(isRefreshKeyShortcut({ key: 'F5' })).toBe(true);
    expect(isRefreshKeyShortcut({ key: 'r', ctrlKey: true })).toBe(true);
    expect(isRefreshKeyShortcut({ key: 'R', metaKey: true })).toBe(true);
    expect(isRefreshKeyShortcut({ key: 'r' })).toBe(false);
    expect(isRefreshKeyShortcut({ key: 'r', altKey: true, ctrlKey: true })).toBe(false);
    expect(isRefreshKeyShortcut({ key: 'F4' })).toBe(false);
  });

  it('summarizes active and processing guards cleanly', () => {
    const empty = summarizeWorkGuards([
      { id: 'a', active: false, processing: false, labelKo: 'A', labelEn: 'A' },
    ]);
    expect(empty.hasWork).toBe(false);
    expect(empty.hasProcessing).toBe(false);

    const active = summarizeWorkGuards([
      { id: 'a', active: false, labelKo: 'A', labelEn: 'A' },
      { id: 'b', active: true, labelKo: '커버 에디터', labelEn: 'Cover Editor' },
    ]);
    expect(active.hasWork).toBe(true);
    expect(active.hasProcessing).toBe(false);
    expect(active.activeEntries).toHaveLength(1);

    const busy = summarizeWorkGuards([
      { id: 'c', active: true, processing: true, labelKo: '1곡 정밀 분석', labelEn: 'Track Analysis' },
    ]);
    expect(busy.hasWork).toBe(true);
    expect(busy.hasProcessing).toBe(true);
  });

  it('does not block F5 or beforeunload when all workspaces are idle', () => {
    act(() => {
      root?.render(
        <LanguageProvider>
          <WorkGuardProvider>
            <TestWorker id="idle-1" active={false} />
          </WorkGuardProvider>
        </LanguageProvider>,
      );
    });

    const f5 = new KeyboardEvent('keydown', { key: 'F5', cancelable: true, bubbles: true });
    act(() => {
      window.dispatchEvent(f5);
    });
    expect(f5.defaultPrevented).toBe(false);
    expect(document.body.textContent).not.toContain('새로고침하면 현재 작업이 초기화됩니다');

    const unload = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(unload);
    expect(unload.defaultPrevented).toBe(false);
  });

  it('shows Zero-Retention modal on F5 when work is active and closes on Keep Working', () => {
    act(() => {
      root?.render(
        <LanguageProvider>
          <WorkGuardProvider>
            <TestWorker id="cover" active={true} labelKo="커버 에디터" labelEn="Cover Editor" />
          </WorkGuardProvider>
        </LanguageProvider>,
      );
    });

    const f5 = new KeyboardEvent('keydown', { key: 'F5', cancelable: true, bubbles: true });
    act(() => {
      window.dispatchEvent(f5);
    });
    expect(f5.defaultPrevented).toBe(true);
    expect(document.body.textContent).toContain('새로고침하면 현재 작업이 초기화됩니다');
    expect(document.body.textContent).toContain('커버 에디터');

    const keepBtn = Array.from(document.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('계속 작업하기'),
    );
    expect(keepBtn).toBeTruthy();
    act(() => {
      keepBtn?.click();
    });
    expect(document.body.textContent).not.toContain('새로고침하면 현재 작업이 초기화됩니다');
  });

  it('shows high-priority AI processing warning copy when processing is true', () => {
    act(() => {
      root?.render(
        <LanguageProvider>
          <WorkGuardProvider>
            <TestWorker
              id="single"
              active={true}
              processing={true}
              labelKo="1곡 정밀 분석"
              labelEn="Track Analysis"
            />
          </WorkGuardProvider>
        </LanguageProvider>,
      );
    });

    const ctrlR = new KeyboardEvent('keydown', {
      key: 'r',
      ctrlKey: true,
      cancelable: true,
      bubbles: true,
    });
    act(() => {
      window.dispatchEvent(ctrlR);
    });
    expect(ctrlR.defaultPrevented).toBe(true);
    expect(document.body.textContent).toContain('현재 AI 분석·작업이 진행 중입니다');
    expect(document.body.textContent).toContain('1곡 정밀 분석');
  });

  it('guards beforeunload while active and skips when intentionally suppressed', () => {
    act(() => {
      root?.render(
        <LanguageProvider>
          <WorkGuardProvider>
            <TestWorker id="release" active={true} labelKo="릴리즈 · 유통 서류 작업" />
          </WorkGuardProvider>
        </LanguageProvider>,
      );
    });

    const blocked = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(blocked);
    expect(blocked.defaultPrevented).toBe(true);

    suppressWorkGuardFor(5000);
    const bypassed = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(bypassed);
    expect(bypassed.defaultPrevented).toBe(false);
  });

  it('intercepts tab navigation when blockTabLeave is active and honors cancel/proceed', () => {
    const onProceed = vi.fn();
    act(() => {
      root?.render(
        <LanguageProvider>
          <WorkGuardProvider>
            <TestWorker
              id="personal-studio"
              active={true}
              blockTabLeave={true}
              unsavedOnly={true}
              labelKo="내 작업실 (저장 안 됨)"
              labelEn="My Studio (Unsaved)"
            />
            <TestNavButton onProceed={onProceed} />
          </WorkGuardProvider>
        </LanguageProvider>,
      );
    });

    const navBtn = Array.from(document.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('navigate-away'),
    );
    expect(navBtn).toBeTruthy();

    act(() => {
      navBtn?.click();
    });
    expect(onProceed).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain('저장하지 않고 이동하면 변경 내용이 사라집니다');

    const keepBtn = Array.from(document.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('계속 작업하기'),
    );
    act(() => {
      keepBtn?.click();
    });
    expect(onProceed).not.toHaveBeenCalled();
    expect(document.body.textContent).not.toContain('저장하지 않고 이동하면 변경 내용이 사라집니다');

    act(() => {
      navBtn?.click();
    });
    const leaveBtn = Array.from(document.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('저장 안 하고 이동'),
    );
    act(() => {
      leaveBtn?.click();
    });
    expect(onProceed).toHaveBeenCalledTimes(1);
  });

  it('allows immediate tab navigation when only a non-blockTabLeave guard is active', () => {
    const onProceed = vi.fn();
    act(() => {
      root?.render(
        <LanguageProvider>
          <WorkGuardProvider>
            <TestWorker id="cover" active={true} labelKo="커버 에디터" />
            <TestNavButton onProceed={onProceed} />
          </WorkGuardProvider>
        </LanguageProvider>,
      );
    });

    const navBtn = Array.from(document.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('navigate-away'),
    );
    act(() => {
      navBtn?.click();
    });
    expect(onProceed).toHaveBeenCalledTimes(1);
    expect(document.body.textContent).not.toContain('저장하지 않고 이동하면 변경 내용이 사라집니다');
  });

  it('shows unsaved-changes copy on F5 when only unsavedOnly guards are active', () => {
    act(() => {
      root?.render(
        <LanguageProvider>
          <WorkGuardProvider>
            <TestWorker
              id="personal-studio"
              active={true}
              blockTabLeave={true}
              unsavedOnly={true}
              labelKo="내 작업실 (저장 안 됨)"
            />
          </WorkGuardProvider>
        </LanguageProvider>,
      );
    });

    const f5 = new KeyboardEvent('keydown', { key: 'F5', cancelable: true, bubbles: true });
    act(() => {
      window.dispatchEvent(f5);
    });
    expect(f5.defaultPrevented).toBe(true);
    expect(document.body.textContent).toContain('저장하지 않고 새로고침하면 변경 내용이 사라집니다');
    expect(document.body.textContent).toContain('내 작업실 (저장 안 됨)');
  });
});
