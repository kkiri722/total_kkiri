import {
  createContext,
  useCallback,
  useContext,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useRegisterWorkGuard } from '../guard/WorkGuardContext';

export type PipelineArtifactKind = 'audio' | 'cover' | 'lyrics' | 'memo';

export interface PipelineArtifact {
  id: string;
  kind: PipelineArtifactKind;
  file: File;
  label: string;
  createdAt: number;
}

interface StudioPipelineContextValue {
  pendingFiles: PipelineArtifact[];
  pendingCount: number;
  enqueueFile: (kind: PipelineArtifactKind, file: File, label?: string) => void;
  consumePendingFiles: () => PipelineArtifact[];
}

const StudioPipelineContext = createContext<StudioPipelineContextValue | null>(null);

export function StudioPipelineProvider({ children }: { children: ReactNode }) {
  const [pendingFiles, setPendingFiles] = useState<PipelineArtifact[]>([]);
  const pendingRef = useRef<PipelineArtifact[]>([]);

  useRegisterWorkGuard('studio-pipeline', {
    active: pendingFiles.length > 0,
    processing: false,
    labelKo: '릴리즈 전달 대기 파일',
    labelEn: 'Queued Release Files',
  });

  const enqueueFile = useCallback(
    (kind: PipelineArtifactKind, file: File, label?: string) => {
      const nextItem: PipelineArtifact = {
        id: `${kind}:${file.name}:${Date.now()}`,
        kind,
        file,
        label: label || file.name,
        createdAt: Date.now(),
      };
      const filtered = pendingRef.current.filter(
        (item) => !(item.kind === kind && item.file.name === file.name),
      );
      const nextList = [...filtered, nextItem];
      pendingRef.current = nextList;
      setPendingFiles(nextList);
    },
    [],
  );

  const consumePendingFiles = useCallback((): PipelineArtifact[] => {
    const snapshot = pendingRef.current;
    if (snapshot.length === 0) return [];
    pendingRef.current = [];
    setPendingFiles([]);
    return snapshot;
  }, []);

  return (
    <StudioPipelineContext.Provider
      value={{
        pendingFiles,
        pendingCount: pendingFiles.length,
        enqueueFile,
        consumePendingFiles,
      }}
    >
      {children}
    </StudioPipelineContext.Provider>
  );
}

export function useStudioPipeline(): StudioPipelineContextValue {
  const ctx = useContext(StudioPipelineContext);
  if (!ctx) {
    throw new Error('useStudioPipeline must be used within StudioPipelineProvider');
  }
  return ctx;
}
