import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, Home, RotateCcw } from 'lucide-react';
import { suppressWorkGuardFor } from '../guard/WorkGuardContext';
import { isChunkLoadError, reloadOnceForChunkError } from '../utils/lazyWithRetry';

interface ErrorBoundaryProps {
  children: ReactNode;
  sectionName?: string;
  onReset?: () => void;
  onGoHome?: () => void;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = {
    hasError: false,
    errorMessage: '',
  };

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    const msg = error instanceof Error ? error.message : String(error || '');
    return {
      hasError: true,
      errorMessage: msg,
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error(
      `[ErrorBoundary${this.props.sectionName ? `:${this.props.sectionName}` : ''}]`,
      error,
      info.componentStack,
    );
    if (isChunkLoadError(error)) {
      reloadOnceForChunkError();
    }
  }

  private handleReset = (): void => {
    if (isChunkLoadError(this.state.errorMessage)) {
      suppressWorkGuardFor(5000);
      window.location.reload();
      return;
    }
    this.setState({ hasError: false, errorMessage: '' });
    this.props.onReset?.();
  };

  private handleGoHome = (): void => {
    this.setState({ hasError: false, errorMessage: '' });
    this.props.onGoHome?.();
  };

  render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const isEn =
      typeof document !== 'undefined' && document.documentElement.lang === 'en';

    return (
      <div className="flex min-h-[280px] w-full items-center justify-center p-6">
        <div className="w-full max-w-md rounded-2xl border border-white/[0.1] bg-[#111114] p-6 text-center shadow-2xl">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl border border-amber-400/30 bg-amber-500/10 text-amber-300">
            <AlertTriangle className="h-5 w-5" strokeWidth={1.8} />
          </div>
          <h2 className="mt-4 text-[15.5px] font-semibold text-zinc-100">
            {this.props.sectionName
              ? isEn
                ? `Temporary error loading ${this.props.sectionName}`
                : `${this.props.sectionName} 화면 표시 중 일시적인 오류가 발생했습니다`
              : isEn
                ? 'Temporary error loading this screen'
                : '화면 표시 중 일시적인 오류가 발생했습니다'}
          </h2>
          <p className="mt-1.5 text-[12.5px] leading-relaxed text-zinc-400">
            {isChunkLoadError(this.state.errorMessage)
              ? isEn
                ? 'A newer version was deployed. Click [Retry] below to refresh automatically.'
                : '새 버전이 배포되어 최신 화면을 불러와야 합니다. 아래 [다시 시도] 버튼을 누르면 자동으로 새로고침됩니다.'
              : isEn
                ? 'Other sections are unaffected. Click below to reload this view safely.'
                : '다른 메뉴에는 영향이 없으며, 아래 버튼으로 현재 화면만 안전하게 다시 불러올 수 있습니다.'}
          </p>
          {this.state.errorMessage && (
            <p className="font-mono-code mt-3 truncate rounded-lg border border-white/[0.06] bg-[#18181b] px-3 py-1.5 text-[11px] text-zinc-400">
              {this.state.errorMessage}
            </p>
          )}
          <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={this.handleReset}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#1ed760] px-4 py-2 text-[12.5px] font-semibold text-[#09090b] transition hover:brightness-105"
            >
              <RotateCcw className="h-3.5 w-3.5" strokeWidth={2} />
              <span>{isEn ? 'Retry' : '다시 시도'}</span>
            </button>
            {this.props.onGoHome && (
              <button
                type="button"
                onClick={this.handleGoHome}
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.12] bg-[#18181b] px-4 py-2 text-[12.5px] font-medium text-zinc-200 transition hover:bg-[#27272a]"
              >
                <Home className="h-3.5 w-3.5" strokeWidth={1.8} />
                <span>{isEn ? 'Go Home' : '홈으로 이동'}</span>
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }
}
