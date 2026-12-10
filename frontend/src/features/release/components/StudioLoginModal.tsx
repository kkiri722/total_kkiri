import { useEffect, useState } from 'react';
import {
  BookmarkPlus,
  Download,
  FileSpreadsheet,
  FileText,
  History,
  LogOut,
  Plus,
  Trash2,
  User,
  X,
} from 'lucide-react';
import type { RecentTemplateRecord } from '../utils/recentTemplatesDb';
import {
  getVaultDocuments,
  type VaultReleaseRecord,
  type VaultTemplateArtifact,
} from '../utils/releaseVaultDb';

export interface StudioProfile {
  displayName: string;
  labelName: string;
  email: string;
  phone?: string;
}

const STUDIO_PROFILE_KEY = 'kkiri_studio_profile_v1';

export function loadStudioProfile(): StudioProfile | null {
  try {
    const raw = localStorage.getItem(STUDIO_PROFILE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StudioProfile>;
    if (!parsed.displayName && !parsed.labelName && !parsed.email && !parsed.phone) return null;
    return {
      displayName: String(parsed.displayName || ''),
      labelName: String(parsed.labelName || ''),
      email: String(parsed.email || ''),
      phone: parsed.phone ? String(parsed.phone) : '',
    };
  } catch {
    return null;
  }
}

export function saveStudioProfile(profile: StudioProfile): void {
  try {
    localStorage.setItem(STUDIO_PROFILE_KEY, JSON.stringify(profile));
  } catch {
    // ignore
  }
}

export function clearStudioProfile(): void {
  try {
    localStorage.removeItem(STUDIO_PROFILE_KEY);
  } catch {
    // ignore
  }
}

function formatRelativeDate(ts: number): string {
  const diffMs = Date.now() - ts;
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return '방금 전';
  if (mins < 60) return `${mins}분 전`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}시간 전`;
  const d = new Date(ts);
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

interface StudioLoginModalProps {
  open: boolean;
  profile: StudioProfile | null;
  vaultItems: VaultReleaseRecord[];
  recentTemplates: RecentTemplateRecord[];
  isCompiling: boolean;
  onClose: () => void;
  onSaveProfile: (profile: StudioProfile) => void;
  onLogout: () => void;
  onOpenVaultItem: (rec: VaultReleaseRecord) => void;
  onDownloadVaultDoc: (rec: VaultReleaseRecord, doc: VaultTemplateArtifact) => void;
  onExtractTemplateFromVault: (doc: VaultTemplateArtifact, pinFavorite: boolean) => void;
  onDeleteVaultItem: (id: string) => void;
  onUseRecentTemplate: (rec: RecentTemplateRecord) => void;
  onDeleteRecentTemplate: (id: string) => void;
}

export function StudioLoginModal({
  open,
  profile,
  vaultItems,
  recentTemplates,
  isCompiling,
  onClose,
  onSaveProfile,
  onLogout,
  onOpenVaultItem,
  onDownloadVaultDoc,
  onExtractTemplateFromVault,
  onDeleteVaultItem,
  onUseRecentTemplate,
  onDeleteRecentTemplate,
}: StudioLoginModalProps) {
  const [displayName, setDisplayName] = useState(profile?.displayName || '');
  const [labelName, setLabelName] = useState(profile?.labelName || '');
  const [email, setEmail] = useState(profile?.email || '');
  const [phone, setPhone] = useState(profile?.phone || '');

  useEffect(() => {
    if (open) {
      setDisplayName(profile?.displayName || '');
      setLabelName(profile?.labelName || '');
      setEmail(profile?.email || '');
      setPhone(profile?.phone || '');
    }
  }, [open, profile]);

  if (!open) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanedName = displayName.trim() || labelName.trim() || 'KKIRI 스튜디오';
    onSaveProfile({
      displayName: cleanedName,
      labelName: labelName.trim(),
      email: email.trim(),
      phone: phone.trim(),
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[88vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-[#2A2A32] bg-[#101014] shadow-2xl">
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between border-b border-[#25252D] bg-[#09090B] px-6 py-4">
          <div className="flex items-center gap-3">
            <img
              src="/assets/kkiri-avatar.jpg"
              alt="KKIRI"
              className="h-10 w-10 rounded-lg border border-[#22C55E]/50 object-cover"
            />
            <div>
              <h2 className="text-base font-extrabold text-[#F1F2F2]">내 스튜디오</h2>
              <p className="text-xs text-[#A1A1AA]">
                스튜디오 자동 입력 정보와 작업 세트 · 즐겨찾는 유통 서식을 관리해요
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="닫기"
            className="rounded-lg p-1.5 text-[#A3B1C2] hover:bg-white/10 hover:text-[#F2F6FC] cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 space-y-5 overflow-y-auto p-6">
          {/* Top Section: 스튜디오 정보 */}
          <form
            onSubmit={handleSubmit}
            className="rounded-xl border border-[#25252D] bg-[#131318] p-4"
          >
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <User className="h-4 w-4 text-[#22C55E]" />
                <h3 className="text-sm font-bold text-[#F1F2F2]">스튜디오 정보</h3>
                <span className="text-[11px] text-[#9AA8BA]">
                  발매 서류에 자동 입력돼요 (이 브라우저에만 저장)
                </span>
              </div>

              <div className="flex items-center gap-2">
                {profile && (
                  <button
                    type="button"
                    onClick={onLogout}
                    className="inline-flex items-center gap-1 rounded-lg border border-white/12 px-2.5 py-1 text-[11px] font-medium text-[#A3B1C2] hover:border-rose-400/40 hover:text-rose-200 cursor-pointer"
                  >
                    <LogOut className="h-3 w-3" />
                    초기화
                  </button>
                )}
                <button
                  type="submit"
                  className="kkiri-gradient-btn rounded-lg px-3.5 py-1.5 text-xs font-extrabold cursor-pointer"
                >
                  저장하기
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <label
                  htmlFor="studio-display-name"
                  className="mb-1 block text-[11px] font-medium text-[#CBD5E1]"
                >
                  담당자 · 아티스트명
                </label>
                <input
                  id="studio-display-name"
                  name="displayName"
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="예: 끼리"
                  className="w-full rounded-lg border border-[#26262E] bg-[#101014] px-3 py-1.5 text-xs text-[#F1F2F2] placeholder-[#52525B] focus:border-[#22C55E] focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="studio-label-name"
                  className="mb-1 block text-[11px] font-medium text-[#CBD5E1]"
                >
                  기본 레이블 · 기획사명
                </label>
                <input
                  id="studio-label-name"
                  name="labelName"
                  type="text"
                  value={labelName}
                  onChange={(e) => setLabelName(e.target.value)}
                  placeholder="예: 끼리유통사"
                  className="w-full rounded-lg border border-[#26262E] bg-[#101014] px-3 py-1.5 text-xs text-[#F1F2F2] placeholder-[#52525B] focus:border-[#22C55E] focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="studio-email"
                  className="mb-1 block text-[11px] font-medium text-[#CBD5E1]"
                >
                  이메일
                </label>
                <input
                  id="studio-email"
                  name="email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="kkiri@example.com"
                  className="w-full rounded-lg border border-[#26262E] bg-[#101014] px-3 py-1.5 text-xs text-[#F1F2F2] placeholder-[#52525B] focus:border-[#22C55E] focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="studio-phone"
                  className="mb-1 block text-[11px] font-medium text-[#CBD5E1]"
                >
                  연락처
                </label>
                <input
                  id="studio-phone"
                  name="phone"
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="010-1234-5678"
                  className="w-full rounded-lg border border-[#26262E] bg-[#101014] px-3 py-1.5 text-xs text-[#F1F2F2] placeholder-[#52525B] focus:border-[#22C55E] focus:outline-none"
                />
              </div>
            </div>
          </form>

          {/* Bottom 2-Column Workspace */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            {/* Left (7 cols): 최근 작업 세트 (1 release = 1 grouped card) */}
            <section className="flex flex-col rounded-xl border border-[#25252D] bg-[#131318] p-4 lg:col-span-7">
              <div className="flex items-center justify-between gap-2 border-b border-[#25252D] pb-2.5">
                <div className="flex items-center gap-2">
                  <History className="h-4 w-4 text-[#10B981]" />
                  <h3 className="text-sm font-bold text-[#F1F2F2]">
                    최근 발매 세트 ({vaultItems.length})
                  </h3>
                </div>
                <span className="text-[11px] text-[#A1A1AA]">
                  1앨범 = 1세트로 묶어 저장
                </span>
              </div>

              <div className="mt-3 max-h-72 flex-1 space-y-2.5 overflow-y-auto pr-1">
                {vaultItems.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-[#26262E] bg-[#101014]/70 py-8 text-center">
                    <p className="text-xs font-semibold text-[#D4D4D8]">
                      아직 저장된 발매 세트가 없어요
                    </p>
                    <p className="mt-1 text-[11px] text-[#71717A]">
                      문서 작성을 실행하면 앨범별로 한 세트로 묶어 저장돼요
                    </p>
                  </div>
                ) : (
                  vaultItems.map((rec) => {
                    const docs = getVaultDocuments(rec);
                    return (
                      <div
                        key={rec.id}
                        className="rounded-lg border border-[#25252D] bg-[#1A1A20] p-3 transition hover:border-[#22C55E]/45"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="truncate text-xs font-extrabold text-[#F1F2F2]">
                                {rec.albumTitle}
                              </span>
                              <span className="rounded bg-[#22C55E]/15 px-1.5 py-0.5 text-[10px] font-bold text-[#4ADE80]">
                                서류 {docs.length}종
                              </span>
                            </div>
                            <p className="mt-0.5 truncate text-[11px] text-[#A1A1AA]">
                              {rec.artistName || '아티스트 미입력'} · {rec.trackCount}곡 ·{' '}
                              {formatRelativeDate(rec.updatedAt)}
                            </p>
                          </div>

                          <div className="flex shrink-0 items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                onOpenVaultItem(rec);
                                onClose();
                              }}
                              className="rounded-md border border-[#2A2A32] bg-[#101014] px-2.5 py-1 text-[11px] font-semibold text-[#F1F2F2] hover:border-[#22C55E]/65 hover:text-[#4ADE80] cursor-pointer"
                            >
                              세트 이어 편집
                            </button>
                            <button
                              type="button"
                              onClick={() => onDeleteVaultItem(rec.id)}
                              title="세트 삭제"
                              className="rounded-lg p-1.5 text-[#9AA8BA] hover:bg-white/10 hover:text-rose-300 cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>

                        {/* Individual files inside the set — download or extract blank template */}
                        <div className="mt-2 space-y-1 border-t border-white/8 pt-2">
                          {docs.map((doc) => (
                            <div
                              key={doc.templateFilename}
                              className="flex items-center justify-between gap-2 rounded-md bg-[#101014] px-2.5 py-1.5 text-[11px]"
                            >
                              <div className="flex min-w-0 items-center gap-1.5">
                                {doc.fileFormat === 'docx' ? (
                                  <FileText className="h-3.5 w-3.5 shrink-0 text-sky-400" />
                                ) : (
                                  <FileSpreadsheet className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                                )}
                                <span className="truncate text-[#DCE5F0]">
                                  {doc.templateFilename}
                                </span>
                              </div>
                              <div className="flex shrink-0 items-center gap-1">
                                {doc.templateBase64 && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        onExtractTemplateFromVault(doc, false);
                                        onClose();
                                      }}
                                      title="이 빈 유통 서식만 따로 현재 작업에 넣기"
                                      className="rounded border border-[#22C55E]/40 bg-[#22C55E]/12 px-1.5 py-0.5 text-[10px] font-semibold text-[#4ADE80] hover:bg-[#22C55E]/25 cursor-pointer"
                                    >
                                      + 서식만 쓰기
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => onExtractTemplateFromVault(doc, true)}
                                      title="오른쪽 '자주 쓰는 유통 서식'에 고정 보관하기"
                                      className="rounded border border-white/10 p-1 text-[#9AA8BA] hover:border-amber-400/45 hover:text-amber-300 cursor-pointer"
                                    >
                                      <BookmarkPlus className="h-3 w-3" />
                                    </button>
                                  </>
                                )}
                                {doc.compiledBase64 && (
                                  <button
                                    type="button"
                                    onClick={() => onDownloadVaultDoc(rec, doc)}
                                    title="작성된 서류 다운로드"
                                    className="rounded bg-emerald-500 p-1 text-[#04150A] hover:bg-emerald-400 cursor-pointer"
                                  >
                                    <Download className="h-3 w-3" />
                                  </button>
                                )}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </section>

            {/* Right (5 cols): 자주 쓰는 유통 서식 (직접 추가 / 세트에서 담아둔 서식만 깔끔하게) */}
            <section className="flex flex-col rounded-xl border border-[#25252D] bg-[#131318] p-4 lg:col-span-5">
              <div className="flex items-center justify-between gap-2 border-b border-[#25252D] pb-2.5">
                <div className="flex items-center gap-2">
                  <FileSpreadsheet className="h-4 w-4 text-[#22C55E]" />
                  <h3 className="text-sm font-bold text-[#F1F2F2]">
                    보관된 유통 서식 ({recentTemplates.length})
                  </h3>
                </div>
              </div>

              <p className="mt-2 rounded-lg border border-[#25252D] bg-[#101014] px-3 py-2 text-[11px] leading-relaxed text-[#A1A1AA]">
                직접 올린 빈 양식이나 왼쪽 세트에서 담아둔(<BookmarkPlus className="inline h-3 w-3 text-amber-300" />) 유통 서식만 따로 보관돼요.
              </p>

              <div className="mt-3 max-h-72 flex-1 space-y-1.5 overflow-y-auto pr-1">
                {recentTemplates.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-[#26262E] bg-[#101014]/70 py-8 text-center">
                    <p className="text-xs font-semibold text-[#D4D4D8]">
                      따로 보관된 서식이 없어요
                    </p>
                    <p className="mt-1 text-[11px] text-[#71717A]">
                      왼쪽 세트에서 북마크 아이콘으로 필요한 양식만 빼둘 수 있어요
                    </p>
                  </div>
                ) : (
                  recentTemplates.map((rec) => {
                    const ext = rec.filename.toLowerCase().endsWith('.docx') ? 'docx' : 'xlsx';
                    return (
                      <div
                        key={rec.id}
                        className="flex items-center justify-between gap-2 rounded-lg border border-[#25252D] bg-[#1A1A20] px-3 py-2"
                      >
                        <div className="flex min-w-0 flex-1 items-center gap-2">
                          <span className="shrink-0 rounded bg-white/[0.08] px-1.5 py-0.5 font-mono-code text-[10px] font-semibold text-emerald-300">
                            .{ext}
                          </span>
                          <span className="truncate text-xs font-medium text-[#E2E8F0]">
                            {rec.filename}
                          </span>
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            disabled={isCompiling}
                            onClick={() => onUseRecentTemplate(rec)}
                            className="inline-flex items-center gap-1 rounded-md border border-emerald-500/35 bg-emerald-500/12 px-2 py-1 text-[11px] font-semibold text-emerald-200 transition hover:bg-emerald-500/25 disabled:opacity-50 cursor-pointer"
                          >
                            <Plus className="h-3 w-3" />
                            바로 쓰기
                          </button>
                          <button
                            type="button"
                            title="서식 삭제"
                            onClick={() => onDeleteRecentTemplate(rec.id)}
                            className="rounded p-1 text-[#7A8694] hover:bg-white/10 hover:text-rose-300 cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </section>
          </div>
        </div>
      </div>
    </div>
  );
}
