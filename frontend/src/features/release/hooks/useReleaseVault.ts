import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import {
  clearStudioProfile,
  loadStudioProfile,
  saveStudioProfile,
  type StudioProfile,
} from '../components/StudioLoginModal';
import { KKIRI_SAMPLE_MEMO } from '../data/samples';
import type { CanonicalRelease, CompileSheetResponse } from '../types/release';
import type { DetectedTemplateItem } from '../utils/fileClassifier';
import {
  deleteRecentTemplate,
  listRecentTemplates,
  saveRecentTemplate,
  type RecentTemplateRecord,
} from '../utils/recentTemplatesDb';
import {
  deleteVaultItem,
  listVaultItems,
  saveVaultItem,
  type VaultReleaseRecord,
  type VaultTemplateArtifact,
} from '../utils/releaseVaultDb';

interface PersistCompiledParams {
  relToCompile: CanonicalRelease;
  pid: string | null;
  tmpl: { base64: string; filename: string } | null;
  res: CompileSheetResponse;
  rawMemo: string;
  fixedCoverSummary: string | null;
  fixedAudioCount: number;
  isSampleMode: boolean;
  cellOverrides?: Record<string, string>;
  cellOverridesByTemplate?: Record<string, Record<string, string>>;
}

export function useReleaseVault() {
  const [studioProfile, setStudioProfile] = useState<StudioProfile | null>(loadStudioProfile);
  const [loginOpen, setLoginOpen] = useState(false);
  const [vaultItems, setVaultItems] = useState<VaultReleaseRecord[]>([]);
  const [recentTemplates, setRecentTemplates] = useState<RecentTemplateRecord[]>([]);
  const activeVaultIdRef = useRef<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const recent = await listRecentTemplates();
      if (cancelled) return;
      setRecentTemplates(recent);
      const storedVault = await listVaultItems();
      if (cancelled) return;
      const sampleRecords = storedVault.filter((rec) => rec.rawMemo === KKIRI_SAMPLE_MEMO);
      if (sampleRecords.length > 0) {
        let cleaned = storedVault;
        for (const rec of sampleRecords) {
          cleaned = await deleteVaultItem(rec.id);
        }
        if (!cancelled) setVaultItems(cleaned);
      } else {
        setVaultItems(storedVault);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const persistCompiledToVault = useCallback((params: PersistCompiledParams) => {
    const {
      relToCompile,
      pid,
      tmpl,
      res,
      rawMemo,
      fixedCoverSummary,
      fixedAudioCount,
      isSampleMode,
      cellOverrides,
      cellOverridesByTemplate,
    } = params;
    const compiledB64 = res.patched_xlsx_base64 || res.patched_docx_base64;
    if (!compiledB64 || isSampleMode) return;

    const albTitle =
      relToCompile.album.title_kr.value ||
      relToCompile.album.title_en.value ||
      '제목 미입력 앨범';
    const artName = (relToCompile.album.primary_artists.value || []).join(', ') || '';
    const tmplName =
      tmpl?.filename ||
      (pid === 'standard' ? 'KKIRI_표준시트.xlsx' : `${pid || 'release'}.xlsx`);
    const fmt: 'xlsx' | 'docx' | 'csv' = res.file_format || 'xlsx';
    const vId =
      activeVaultIdRef.current ||
      `set::${albTitle.trim().toLowerCase()}::${artName.trim().toLowerCase()}`;
    activeVaultIdRef.current = vId;
    const nowTs = Date.now();

    void saveVaultItem({
      id: vId,
      albumTitle: albTitle,
      artistName: artName,
      trackCount: relToCompile.tracks.length,
      templateFilename: tmplName,
      fileFormat: fmt,
      compiledBase64: compiledB64,
      templateBase64: tmpl?.base64 ?? null,
      presetId: tmpl ? null : pid,
      documents: [
        {
          templateFilename: tmplName,
          fileFormat: fmt,
          compiledBase64: compiledB64,
          templateBase64: tmpl?.base64 ?? null,
          presetId: tmpl ? null : pid,
          cellOverrides: cellOverrides ? { ...cellOverrides } : undefined,
          updatedAt: nowTs,
        },
      ],
      cellOverrides: cellOverrides ? { ...cellOverrides } : undefined,
      cellOverridesByTemplate: cellOverridesByTemplate
        ? structuredClone(cellOverridesByTemplate)
        : undefined,
      coverThumbDataUrl: null,
      fixedCoverSummary,
      fixedAudioCount,
      release: relToCompile,
      rawMemo,
      updatedAt: nowTs,
    }).then(setVaultItems);
  }, []);

  const handleSaveStudioProfile = useCallback(
    (p: StudioProfile, onApplyLabel?: (label: string) => void) => {
      saveStudioProfile(p);
      setStudioProfile(p);
      if (p.labelName && onApplyLabel) {
        onApplyLabel(p.labelName);
      }
      toast.success(`${p.displayName} 스튜디오 설정이 저장되었습니다.`);
    },
    []
  );

  const handleLogoutStudioProfile = useCallback(() => {
    clearStudioProfile();
    setStudioProfile(null);
    toast.info('스튜디오 정보가 초기화되었습니다.');
  }, []);

  const handleDownloadVaultDoc = useCallback(
    (rec: VaultReleaseRecord, doc: VaultTemplateArtifact) => {
      if (!doc.compiledBase64) return;
      try {
        const bin = atob(doc.compiledBase64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        const mime =
          doc.fileFormat === 'docx'
            ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
            : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
        const blob = new Blob([bytes.buffer as ArrayBuffer], { type: mime });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        const safeTitle = (rec.albumTitle || 'kkiri_release').replace(/[\\/:*?"<>|]/g, '_');
        const ext = doc.fileFormat === 'docx' ? 'docx' : 'xlsx';
        const baseDocName = doc.templateFilename.replace(/\.[^.]+$/, '');
        a.download = `${safeTitle}_${baseDocName}.${ext}`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
        toast.success(`${doc.templateFilename} 완성본을 내려받았습니다.`);
      } catch {
        toast.error('파일 다운로드 중 오류가 발생했습니다.');
      }
    },
    []
  );

  const handleExtractTemplateFromVault = useCallback(
    (
      doc: VaultTemplateArtifact,
      pinFavorite: boolean,
      onAddTemplate: (item: DetectedTemplateItem) => void
    ) => {
      if (!doc.templateBase64) return;
      if (pinFavorite) {
        void saveRecentTemplate({
          filename: doc.templateFilename,
          base64: doc.templateBase64,
        }).then((next) => {
          setRecentTemplates(next);
          toast.success(`'${doc.templateFilename}' 서식을 보관함에 담아두었습니다.`);
        });
        return;
      }
      const fmt: 'xlsx' | 'docx' = doc.fileFormat === 'docx' ? 'docx' : 'xlsx';
      onAddTemplate({
        filename: doc.templateFilename,
        relativePath: doc.templateFilename,
        base64: doc.templateBase64,
        format: fmt,
        role: 'TARGET_TEMPLATE',
        reason: '이전 발매 세트에서 빼낸 유통 서식',
      });
    },
    []
  );

  const handleDeleteVaultItem = useCallback((id: string) => {
    void deleteVaultItem(id).then((next) => {
      setVaultItems(next);
      toast.info('보관함에서 항목을 삭제했습니다.');
    });
  }, []);

  const handleDeleteRecentTemplate = useCallback((id: string) => {
    void deleteRecentTemplate(id).then(setRecentTemplates);
  }, []);

  const refreshRecentTemplates = useCallback(async () => {
    const next = await listRecentTemplates();
    setRecentTemplates(next);
    return next;
  }, []);

  return {
    studioProfile,
    loginOpen,
    setLoginOpen,
    vaultItems,
    recentTemplates,
    setRecentTemplates,
    activeVaultIdRef,
    persistCompiledToVault,
    handleSaveStudioProfile,
    handleLogoutStudioProfile,
    handleDownloadVaultDoc,
    handleExtractTemplateFromVault,
    handleDeleteVaultItem,
    handleDeleteRecentTemplate,
    refreshRecentTemplates,
  };
}
