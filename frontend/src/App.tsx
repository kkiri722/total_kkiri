import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { Toaster } from 'sonner';
import { AuthProvider } from './shared/auth/AuthContext';
import { HubShell } from './shared/layout/HubShell';
import { StudioPipelineProvider } from './shared/pipeline/StudioPipelineContext';

export default function App() {
  return (
    <AuthProvider>
      <StudioPipelineProvider>
        <BrowserRouter>
          <Toaster
            position="bottom-right"
            theme="dark"
            toastOptions={{
              style: {
                background: '#18181b',
                border: '1px solid rgba(255, 255, 255, 0.1)',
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
      </StudioPipelineProvider>
    </AuthProvider>
  );
}
