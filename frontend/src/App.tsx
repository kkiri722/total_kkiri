import { Suspense, useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { Toaster } from 'sonner';
import { AuthProvider } from './shared/auth/AuthContext';
import { ErrorBoundary } from './shared/components/ErrorBoundary';
import { HubEconomyProvider } from './shared/economy/HubEconomyContext';
import { DailyMissionsModal } from './shared/economy/DailyMissionsModal';
import { WorkGuardProvider } from './shared/guard/WorkGuardContext';
import { LanguageProvider } from './shared/i18n/LanguageContext';
import { StudioPipelineProvider } from './shared/pipeline/StudioPipelineContext';
import { GlobalPlayerProvider } from './shared/player/GlobalPlayerContext';
import { lazyWithRetry } from './shared/utils/lazyWithRetry';

const AiStudioRoot = lazyWithRetry(() => import('./features/studio/AiStudioRoot'));
const HubShell = lazyWithRetry(() =>
  import('./shared/layout/HubShell').then((m) => ({ default: m.HubShell })),
);
const APP_MODE = (import.meta.env.VITE_APP_MODE || 'hub').trim().toLowerCase();

export default function App() {
  useEffect(() => {
    document.title =
      APP_MODE === 'studio' ? 'KKIRI AI Sound Producer' : 'KKIRI the plug';
  }, []);

  const toaster = (
    <Toaster
      position="top-center"
      theme="dark"
      visibleToasts={1}
      duration={2500}
      offset={{ top: 60 }}
      mobileOffset={{ top: 60 }}
      toastOptions={{
        style: {
          background: '#18181b',
          border: '1px solid rgba(255, 255, 255, 0.12)',
          color: '#f4f4f5',
        },
      }}
    />
  );

  if (APP_MODE === 'studio') {
    return (
      <ErrorBoundary sectionName="KKIRI AI 스튜디오">
        <LanguageProvider>
          <WorkGuardProvider>
          <AuthProvider>
            <StudioPipelineProvider>
              <GlobalPlayerProvider>
                <BrowserRouter>
                  <HubEconomyProvider>
                    {toaster}
                    <DailyMissionsModal />
                    <Suspense
                      fallback={
                        <div className="flex min-h-screen items-center justify-center bg-[#09090b] text-sm text-zinc-400">
                          KKIRI AI 스튜디오를 불러오는 중입니다...
                        </div>
                      }
                    >
                      <AiStudioRoot enableExitGuard={true} hubEmbedded={false} />
                    </Suspense>
                  </HubEconomyProvider>
                </BrowserRouter>
              </GlobalPlayerProvider>
            </StudioPipelineProvider>
          </AuthProvider>
          </WorkGuardProvider>
        </LanguageProvider>
      </ErrorBoundary>
    );
  }

  return (
    <ErrorBoundary sectionName="KKIRI the plug">
      <LanguageProvider>
        <WorkGuardProvider>
        <AuthProvider>
          <StudioPipelineProvider>
            <GlobalPlayerProvider>
              <BrowserRouter>
                <HubEconomyProvider>
                  {toaster}
                  <DailyMissionsModal />
                  <Suspense
                    fallback={
                      <div className="flex min-h-screen items-center justify-center bg-[#09090b] text-sm text-zinc-400">
                        KKIRI the plug 불러오는 중...
                      </div>
                    }
                  >
                    <Routes>
                      <Route path="/" element={<HubShell />} />
                      <Route path="/studio/*" element={<HubShell />} />
                      <Route path="/creative/*" element={<HubShell />} />
                      <Route path="/release/*" element={<HubShell />} />
                      <Route path="/community/*" element={<HubShell />} />
                      <Route path="/mypage/*" element={<HubShell />} />
                      <Route path="*" element={<Navigate to="/" replace />} />
                    </Routes>
                  </Suspense>
                </HubEconomyProvider>
              </BrowserRouter>
            </GlobalPlayerProvider>
          </StudioPipelineProvider>
        </AuthProvider>
        </WorkGuardProvider>
      </LanguageProvider>
    </ErrorBoundary>
  );
}
