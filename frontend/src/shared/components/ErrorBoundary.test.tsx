// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';
import { ErrorBoundary } from './ErrorBoundary';

function Thrower({ shouldThrow }: { shouldThrow: boolean }) {
  if (shouldThrow) {
    throw new Error('simulated crash');
  }
  return <div data-testid="ok-child">정상 렌더링</div>;
}

describe('ErrorBoundary', () => {
  it('renders fallback UI on child error and recovers on retry', () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    let fail = true;
    const onReset = vi.fn(() => {
      fail = false;
    });

    act(() => {
      root.render(
        <ErrorBoundary sectionName="스튜디오" onReset={onReset}>
          <Thrower shouldThrow={fail} />
        </ErrorBoundary>,
      );
    });

    expect(container.textContent).toContain('스튜디오 화면 표시 중 일시적인 오류가 발생했습니다');
    expect(container.textContent).toContain('simulated crash');

    const retryBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('다시 시도'),
    );
    expect(retryBtn).toBeTruthy();

    act(() => {
      root.render(
        <ErrorBoundary sectionName="스튜디오" onReset={onReset}>
          <Thrower shouldThrow={false} />
        </ErrorBoundary>,
      );
    });
    act(() => {
      retryBtn?.click();
    });

    expect(onReset).toHaveBeenCalledTimes(1);
    expect(container.textContent).toContain('정상 렌더링');

    act(() => {
      root.unmount();
    });
    container.remove();
    errSpy.mockRestore();
  });
});
