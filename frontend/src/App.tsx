import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { Toaster } from 'sonner';
import { AuthProvider } from './shared/auth/AuthContext';
import { HubShell } from './shared/layout/HubShell';
import { StudioPipelineProvider } from './shared/pipeline/StudioPipelineContext';
import { GlobalPlayerProvider } from './shared/player/GlobalPlayerContext';

export default function App() {
  return (
    <AuthProvider>
      <StudioPipelineProvider>
        <GlobalPlayerProvider>
          <BrowserRouter>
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
            <Routes>
              <Route path="/" element={<HubShell />} />
              <Route path="/studio/*" element={<HubShell />} />
              <Route path="/release/*" element={<HubShell />} />
              <Route path="/community/*" element={<HubShell />} />
              <Route path="/mypage/*" element={<HubShell />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </BrowserRouter>
        </GlobalPlayerProvider>
      </StudioPipelineProvider>
    </AuthProvider>
  );
}
