import { FolderOpen } from 'lucide-react';

interface StatusProgressOverlayProps {
  visible: boolean;
  isExporting: boolean;
}

export function StatusProgressOverlay({
  visible,
  isExporting,
}: StatusProgressOverlayProps) {
  if (!visible) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-[88px] left-1/2 z-50 -translate-x-1/2 kkiri-pop-in pointer-events-none"
    >
      <div className="flex items-center gap-3 rounded-xl border border-[#22C55E]/55 bg-[#101014]/95 px-4 py-2.5 shadow-2xl shadow-black/70 backdrop-blur-md kkiri-brand-ring">
        <img
          src="/kkiri-loading.webp"
          alt="KKIRI 작업 중"
          className="h-9 w-9 shrink-0 object-contain"
        />
        <div className="min-w-0">
          <p className="text-xs font-extrabold text-[#F2F6FC]">
            {isExporting
              ? '끼리가 발매 폴더를 만들고 있어요...'
              : '끼리가 유통 문서를 정리하고 있어요...'}
          </p>
          <p className="text-[10px] text-[#A3B1C2]">
            잠시만 기다려 주세요 · 브라우저 로컬 처리
          </p>
        </div>
      </div>
    </div>
  );
}

interface ExportSetupModalProps {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
}

export function ExportSetupModal({
  open,
  onClose,
  onConfirm,
}: ExportSetupModalProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-md rounded-xl border border-[#2A2A32] bg-[#101014] p-5 shadow-2xl">
        <div className="flex items-center gap-2.5 text-[#F1F2F2]">
          <FolderOpen className="h-5 w-5" />
          <h3 className="text-sm font-bold text-[#F3F6FA]">
            딱 한 번만 작업 폴더를 지정해 주세요
          </h3>
        </div>
        <p className="mt-2.5 text-xs leading-relaxed text-[#CBD5E1]">
          Chrome 보안상 <strong className="text-amber-300">바탕화면·다운로드</strong> 폴더 자체는
          직접 접근이 막혀 있습니다. 대신 <strong className="text-[#F3F6FA]">문서</strong> 아래나
          아무 <strong className="text-[#F3F6FA]">새 폴더(예: KKIRI_납품)</strong>를 한 번만 골라 두시면:
        </p>
        <ul className="mt-2.5 space-y-1 rounded-xl border border-white/8 bg-[#1A1A20] p-3 text-[11px] text-[#9AA6B2]">
          <li>
            • 다음부터는 매번 폴더 고를 필요 없이{' '}
            <strong className="text-[#4ADE80]">원클릭 바로 저장</strong>
          </li>
          <li>
            • 그 안에 <strong className="text-[#F3F6FA]">[KKIRI] 아티스트 - 앨범명</strong> 폴더가 자동 생성
          </li>
        </ul>
        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-white/10 px-3 py-1.5 text-xs text-[#9AA6B2] hover:text-[#F3F6FA] cursor-pointer"
          >
            취소
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#22C55E] px-4 py-1.5 text-xs font-bold text-[#0B0B0C] hover:bg-[#34D673] cursor-pointer"
          >
            <FolderOpen className="h-3.5 w-3.5" />
            작업 폴더 선택하고 바로 저장
          </button>
        </div>
      </div>
    </div>
  );
}
