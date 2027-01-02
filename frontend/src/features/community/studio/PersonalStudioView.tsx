import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Camera,
  Check,
  FlipHorizontal2,
  FlipVertical2,
  Globe,
  Heart,
  ImagePlus,
  Lock,
  LogIn,
  Minus,
  PanelRightClose,
  PanelRightOpen,
  PencilLine,
  Plus,
  RotateCcw,
  RotateCw,
  Save,
  Sparkles,
  Trash2,
  Trophy,
  Users,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '../../../shared/auth/AuthContext';
import { KkiriShellIcon } from '../../../shared/components/KkiriShellIcon';
import { useHubEconomy } from '../../../shared/economy/HubEconomyContext';
import { useRegisterWorkGuard, useWorkGuard } from '../../../shared/guard/WorkGuardContext';
import { checkContentSafety } from '../communitySafety';
import {
  ITEM_BY_ID,
  LIGHTING_MOODS,
  ROOM_THEMES,
  STARTER_OWNED_IDS,
  STUDIO_ITEMS,
  clampToIsometricFloor,
  clampToRightWall,
  createDefaultStudioRoom,
  detachStackChildren,
  normalizeRoomPositions,
  normalizeRotationDeg,
  parseSignLink,
  type SignLinkInfo,
  type StudioLifetimeStats,
  type StudioRoomData,
  type StudioWallFrame,
} from './studioRoomCatalog';
import {
  fetchMyStudioRoom,
  fetchPublicStudioRooms,
  purchaseStudioItemsBatch,
  saveMyStudioRoom,
  toggleStudioRoomHeart,
} from './studioRoomApi';
import { StudioRoomCanvas, type StudioRoomCanvasHandle } from './StudioRoomCanvas';

type DockTab = 'room' | 'props' | 'trophy';
type PropFilter = 'all' | 'season' | 'gear' | 'cozy' | 'music' | 'vibe' | 'pro';

function compressImageToDataUrl(file: File, maxSize = 256): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('이미지 읽기에 실패했습니다.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('올바른 이미지 파일이 아닙니다.'));
      img.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = maxSize;
        canvas.height = maxSize;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('캔버스를 열 수 없습니다.'));
          return;
        }
        const side = Math.min(img.width, img.height);
        const sx = (img.width - side) / 2;
        const sy = (img.height - side) / 2;
        ctx.drawImage(img, sx, sy, side, side, 0, 0, maxSize, maxSize);
        resolve(canvas.toDataURL('image/jpeg', 0.78));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export function PersonalStudioView() {
  const navigate = useNavigate();
  const { user, openAuthModal } = useAuth();
  const { confirmNavigation } = useWorkGuard();
  const { economy, applyEconomyPayload, openMissionsModal } = useHubEconomy();
  const isAdmin = Boolean(economy?.is_admin);
  const isAdminRef = useRef(isAdmin);
  isAdminRef.current = isAdmin;
  const studioEventClaimed = Boolean(economy?.daily_pass?.studio_cover_event_claimed);
  const coverFreeVouchers = Number(economy?.daily_pass?.cover_free_vouchers ?? 0);

  const displayName = useMemo(() => {
    const meta = user?.user_metadata as Record<string, unknown> | undefined;
    const fromMeta = typeof meta?.display_name === 'string' ? meta.display_name.trim() : '';
    if (fromMeta) return fromMeta.slice(0, 14);
    if (user?.email) return user.email.split('@')[0].slice(0, 14);
    return '아티스트';
  }, [user]);

  const [room, setRoom] = useState<StudioRoomData>(() => ({
    ...normalizeRoomPositions(createDefaultStudioRoom(displayName)),
    kkiri_id: 'kkiri_classic',
  }));
  const [ownedIds, setOwnedIds] = useState<string[]>(STARTER_OWNED_IDS);
  const [stats, setStats] = useState<StudioLifetimeStats>({
    total_analyses: 0,
    total_mix_masters: 0,
    total_covers: 0,
    total_actions: 0,
    longest_streak: 0,
  });

  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [editMode, setEditMode] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(true);
  const [isDraggingOnCanvas, setIsDraggingOnCanvas] = useState(false);
  const [dockTab, setDockTab] = useState<DockTab>('room');
  const [propFilter, setPropFilter] = useState<PropFilter>('all');
  const [selectedUid, setSelectedUid] = useState<string | null>(null);
  const [clearAllConfirmOpen, setClearAllConfirmOpen] = useState(false);
  const [purchaseConfirmOpen, setPurchaseConfirmOpen] = useState(false);
  const [purchasingBatch, setPurchasingBatch] = useState(false);
  const [voucherGrantedOpen, setVoucherGrantedOpen] = useState(false);
  const [signLinkDraft, setSignLinkDraft] = useState('');
  const [pendingExternalLink, setPendingExternalLink] = useState<SignLinkInfo | null>(null);

  const [galleryOpen, setGalleryOpen] = useState(false);
  const [publicRooms, setPublicRooms] = useState<StudioRoomData[]>([]);
  const [previewRoom, setPreviewRoom] = useState<StudioRoomData | null>(null);

  const canvasRef = useRef<StudioRoomCanvasHandle | null>(null);
  const lastOwnedThemeRef = useRef<StudioRoomData['room_theme']>('room_neon');
  const latestRoomRef = useRef<StudioRoomData>(room);
  const editSeqRef = useRef(0);
  latestRoomRef.current = room;

  useRegisterWorkGuard('personal-studio', {
    active: hasUnsavedChanges,
    blockTabLeave: true,
    unsavedOnly: true,
    labelKo: '내 작업실 (저장 안 됨)',
    labelEn: 'My Studio (Unsaved)',
  });

  const isOwned = useCallback(
    (id: string) => isAdmin || id === 'none' || ownedIds.includes(id),
    [isAdmin, ownedIds],
  );

  useEffect(() => {
    let cancelled = false;

    if (!user) {
      setLoadError(false);
      setHasUnsavedChanges(false);
      setSaveState('idle');
      return undefined;
    }

    setLoading(true);
    setLoadError(false);
    fetchMyStudioRoom()
      .then((res) => {
        if (cancelled) return;
        const hydrated = { ...normalizeRoomPositions(res.room), kkiri_id: 'kkiri_classic' };
        setRoom(hydrated);
        setSignLinkDraft(hydrated.sign_link ?? '');
        setOwnedIds(res.owned_item_ids);
        if (isAdminRef.current || res.owned_item_ids.includes(hydrated.room_theme)) {
          lastOwnedThemeRef.current = hydrated.room_theme;
        }
        setStats(res.stats);
        setLoadError(false);
        setHasUnsavedChanges(false);
        setSaveState('saved');
        const unlockedProps = res.newly_unlocked_trophy_ids.filter((id) => Boolean(ITEM_BY_ID[id]));
        if (unlockedProps.length > 0) {
          const names = unlockedProps.map((id) => ITEM_BY_ID[id].name).join(', ');
          toast.success(`새 영구 보상 해금: ${names}`);
        }
      })
      .catch(() => {
        if (cancelled) return;
        setLoadError(true);
        setHasUnsavedChanges(false);
        setSaveState('error');
        toast.error('작업실 정보를 불러오지 못했습니다. 다시 시도해 주세요.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [user, displayName, reloadNonce]);

  const flushSave = useCallback(
    async (targetRoom?: StudioRoomData, opts?: { silent?: boolean }): Promise<boolean> => {
      const payload = targetRoom ?? latestRoomRef.current;
      if (!user) {
        openAuthModal();
        return false;
      }
      if (loadError) {
        toast.error('작업실 정보를 불러오지 못해 저장할 수 없습니다. 먼저 다시 불러와 주세요.');
        return false;
      }
      if (payload.is_public) {
        if (payload.room_name.trim()) {
          const nameCheck = checkContentSafety(payload.room_name);
          if (!nameCheck.ok) {
            toast.error(`작업실 이름: ${nameCheck.reason}`);
            return false;
          }
        }
        for (const frame of payload.wall_frames || []) {
          if (frame.title && frame.title.trim()) {
            const titleCheck = checkContentSafety(frame.title);
            if (!titleCheck.ok) {
              toast.error(`벽 액자 #${frame.slot + 1} 제목: ${titleCheck.reason}`);
              return false;
            }
          }
          if (frame.memo && frame.memo.trim()) {
            const memoCheck = checkContentSafety(frame.memo);
            if (!memoCheck.ok) {
              toast.error(`벽 액자 #${frame.slot + 1} 메모: ${memoCheck.reason}`);
              return false;
            }
          }
        }
      }
      const seqAtStart = editSeqRef.current;
      setSaveState('saving');
      try {
        const res = await saveMyStudioRoom(payload);
        if (editSeqRef.current === seqAtStart) {
          setRoom((prev) => ({ ...prev, sign_link: res.room.sign_link ?? null }));
          setSignLinkDraft(res.room.sign_link ?? '');
          setHasUnsavedChanges(false);
          setSaveState('saved');
        }
        lastOwnedThemeRef.current = res.room.room_theme;
        if (res.economy) {
          applyEconomyPayload(res.economy);
        }
        if (res.event_voucher_newly_granted) {
          setVoucherGrantedOpen(true);
          toast.success('🎉 AI 아트워크 1회 무료 이용권이 지급되었습니다!');
        } else if (!opts?.silent) {
          toast.success('내 작업실이 저장되었습니다.');
        }
        return true;
      } catch (err) {
        if (editSeqRef.current === seqAtStart) {
          setSaveState('error');
        }
        toast.error(err instanceof Error ? err.message : '작업실 저장에 실패했습니다.');
        return false;
      }
    },
    [user, loadError, openAuthModal, applyEconomyPayload],
  );

  const updateRoom = useCallback((updater: (prev: StudioRoomData) => StudioRoomData) => {
    editSeqRef.current += 1;
    setRoom((prev) => updater(prev));
    setHasUnsavedChanges(true);
    setSaveState('idle');
  }, []);

  const handleTogglePublic = async () => {
    const prevPublic = room.is_public;
    const nextIsPublic = !prevPublic;
    if (!hasUnsavedChanges) {
      if (loadError) {
        toast.error('작업실 정보를 불러오지 못해 저장할 수 없습니다. 먼저 다시 불러와 주세요.');
        return;
      }
      const seqAtToggle = editSeqRef.current;
      const nextRoom = { ...room, is_public: nextIsPublic };
      setRoom(nextRoom);
      const ok = await flushSave(nextRoom, { silent: true });
      if (ok) {
        toast.success(
          nextIsPublic ? '작업실이 공개로 전환되었습니다.' : '작업실이 비공개로 전환되었습니다.',
        );
      } else if (editSeqRef.current === seqAtToggle) {
        setRoom((prev) => ({ ...prev, is_public: prevPublic }));
      }
      return;
    }
    updateRoom((prev) => ({ ...prev, is_public: nextIsPublic }));
    toast.info('공개 설정이 변경되었습니다. 상단 [저장] 버튼을 눌러 반영해 주세요.');
  };

  const pendingPurchases = useMemo(() => {
    if (isAdmin) return [];
    const items: Array<{ id: string; name: string; cost: number; kind: 'room' | 'item' }> = [];
    const seen = new Set<string>();

    const themeMeta = ROOM_THEMES.find((t) => t.id === room.room_theme);
    if (themeMeta && !isOwned(themeMeta.id) && themeMeta.shellCost > 0) {
      seen.add(themeMeta.id);
      items.push({
        id: themeMeta.id,
        name: themeMeta.name,
        cost: themeMeta.shellCost,
        kind: 'room',
      });
    }

    for (const placed of room.placed_items) {
      if (seen.has(placed.itemId)) continue;
      const meta = ITEM_BY_ID[placed.itemId];
      if (!meta || meta.unlockSource !== 'shell_shop' || meta.shellCost <= 0) continue;
      if (isOwned(meta.id)) continue;
      seen.add(meta.id);
      items.push({
        id: meta.id,
        name: meta.name,
        cost: meta.shellCost,
        kind: 'item',
      });
    }
    return items;
  }, [isAdmin, room.room_theme, room.placed_items, isOwned]);

  const pendingPurchaseIds = useMemo(
    () => new Set(pendingPurchases.map((p) => p.id)),
    [pendingPurchases],
  );
  const pendingShellTotal = useMemo(
    () => pendingPurchases.reduce((sum, p) => sum + p.cost, 0),
    [pendingPurchases],
  );
  const currentShells = Number(economy?.mission_shells ?? 0);
  const canAffordPending = isAdmin || currentShells >= pendingShellTotal;

  useEffect(() => {
    if (isOwned(room.room_theme)) {
      lastOwnedThemeRef.current = room.room_theme;
    }
  }, [room.room_theme, isOwned]);

  const handleConfirmBatchPurchaseAndSave = async () => {
    if (!user || pendingPurchases.length === 0 || purchasingBatch) return;
    if (!canAffordPending) {
      toast.error(`조개가 ${pendingShellTotal - currentShells}개 부족합니다.`);
      return;
    }
    setPurchasingBatch(true);
    try {
      const res = await purchaseStudioItemsBatch(pendingPurchases.map((p) => p.id));
      setOwnedIds(res.owned_item_ids);
      applyEconomyPayload(res.economy);
      setPurchaseConfirmOpen(false);
      setSelectedUid(null);
      setEditMode(false);
      lastOwnedThemeRef.current = latestRoomRef.current.room_theme;
      await flushSave(latestRoomRef.current);
      if (res.shells_spent > 0) {
        toast.success(`조개 ${res.shells_spent}개로 영구 소장 및 저장 완료!`);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '구매 처리에 실패했습니다.');
    } finally {
      setPurchasingBatch(false);
    }
  };

  const handleStripUnownedAndFinish = () => {
    const prev = latestRoomRef.current;
    const fallbackTheme = isOwned(lastOwnedThemeRef.current)
      ? lastOwnedThemeRef.current
      : 'room_neon';
    const removedUids = prev.placed_items
      .filter((it) => !isOwned(it.itemId))
      .map((it) => it.uid);
    let keptItems = prev.placed_items.filter((it) => isOwned(it.itemId));
    for (const removedUid of removedUids) {
      keptItems = detachStackChildren(keptItems, removedUid);
    }
    const cleaned = normalizeRoomPositions({
      ...prev,
      room_theme: isOwned(prev.room_theme) ? prev.room_theme : fallbackTheme,
      placed_items: keptItems,
    });
    editSeqRef.current += 1;
    setRoom(cleaned);
    setPurchaseConfirmOpen(false);
    setSelectedUid(null);
    setEditMode(false);
    void flushSave(cleaned, { silent: true });
    toast.info('미구매 체험 소품을 정리하고 저장했습니다.');
  };

  const handlePlaceItem = (itemId: string) => {
    const meta = ITEM_BY_ID[itemId];
    if (!meta) return;

    if (!isOwned(itemId) && meta.unlockSource === 'trophy') {
      toast.info(`${meta.name} 해금 조건: ${meta.trophyHint}`);
      return;
    }

    const uid = `it_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    const defaultPos =
      meta.layer === 'wall'
        ? clampToRightWall(0.68 + (Math.random() - 0.5) * 0.14, 0.36, room.room_theme)
        : clampToIsometricFloor(
            0.46 + (Math.random() - 0.5) * 0.24,
            0.76 + (Math.random() - 0.5) * 0.12,
            room.room_theme,
          );

    updateRoom((prev) => ({
      ...prev,
      placed_items: [
        ...prev.placed_items.slice(-23),
        {
          uid,
          itemId,
          x: defaultPos.x,
          y: defaultPos.y,
          scale: meta.defaultScale,
          flipX: false,
          flipY: false,
          rotation: 0,
          parentUid: null,
        },
      ],
    }));
    setSelectedUid(uid);
  };

  const handleSelectTheme = (themeId: StudioRoomData['room_theme']) => {
    const meta = ROOM_THEMES.find((t) => t.id === themeId);
    if (!meta) return;
    // Free preview! Auto-reclamp every placed item, wall frame, and KKIRI so nothing floats onto walls!
    updateRoom((prev) =>
      normalizeRoomPositions({
        ...prev,
        room_theme: themeId,
      }),
    );
  };

  const handleMoveDrawable = useCallback(
    (uid: string, x: number, y: number, parentUid?: string | null) => {
      updateRoom((prev) => {
        if (uid === 'kkiri') {
          return { ...prev, kkiri_pos: { ...prev.kkiri_pos, x, y } };
        }
        if (uid.startsWith('frame_')) {
          const slot = Number(uid.replace('frame_', ''));
          return {
            ...prev,
            wall_frames: prev.wall_frames.map((fr) =>
              fr.slot === slot ? { ...fr, x, y } : fr,
            ),
          };
        }
        const target = prev.placed_items.find((it) => it.uid === uid);
        const dx = target ? x - target.x : 0;
        return {
          ...prev,
          placed_items: prev.placed_items.map((it) => {
            if (it.uid === uid) {
              return {
                ...it,
                x,
                y,
                ...(parentUid !== undefined ? { parentUid } : {}),
              };
            }
            if (it.parentUid === uid) {
              return {
                ...it,
                x: Math.max(0.06, Math.min(0.94, it.x + dx)),
                y,
              };
            }
            return it;
          }),
        };
      });
    },
    [updateRoom],
  );

  const handleSetRotation = useCallback(
    (deg: number) => {
      if (!selectedUid || selectedUid === 'kkiri' || selectedUid.startsWith('frame_')) return;
      let r = normalizeRotationDeg(deg);
      if (Math.abs(r) <= 2) r = 0;
      updateRoom((prev) => ({
        ...prev,
        placed_items: prev.placed_items.map((it) =>
          it.uid === selectedUid ? { ...it, rotation: r } : it,
        ),
      }));
    },
    [selectedUid, updateRoom],
  );

  const handleAdjustSelected = (
    action: 'smaller' | 'larger' | 'flip' | 'flipY' | 'remove',
  ) => {
    if (!selectedUid) return;
    if (selectedUid === 'kkiri') {
      if (action === 'remove') return;
      updateRoom((prev) => {
        const cur = prev.kkiri_pos;
        const scale =
          action === 'larger'
            ? Math.min(1.5, cur.scale + 0.1)
            : action === 'smaller'
              ? Math.max(0.65, cur.scale - 0.1)
              : cur.scale;
        return {
          ...prev,
          kkiri_pos: { ...cur, scale, flipX: action === 'flip' ? !cur.flipX : cur.flipX },
        };
      });
      return;
    }

    if (selectedUid.startsWith('frame_')) {
      const slot = Number(selectedUid.replace('frame_', '')) as 0 | 1 | 2;
      if (action === 'remove') {
        handleRemoveFrame(slot);
        setSelectedUid(null);
        return;
      }
      updateRoom((prev) => ({
        ...prev,
        wall_frames: prev.wall_frames.map((fr) => {
          if (fr.slot !== slot) return fr;
          const curScale = fr.scale ?? 1;
          const scale =
            action === 'larger'
              ? Math.min(1.8, curScale + 0.1)
              : action === 'smaller'
                ? Math.max(0.55, curScale - 0.1)
                : curScale;
          return { ...fr, scale };
        }),
      }));
      return;
    }

    if (action === 'remove') {
      updateRoom((prev) => ({
        ...prev,
        placed_items: detachStackChildren(
          prev.placed_items.filter((it) => it.uid !== selectedUid),
          selectedUid,
        ),
      }));
      setSelectedUid(null);
      return;
    }
    updateRoom((prev) => ({
      ...prev,
      placed_items: prev.placed_items.map((it) => {
        if (it.uid !== selectedUid) return it;
        const scale =
          action === 'larger'
            ? Math.min(1.8, it.scale + 0.1)
            : action === 'smaller'
              ? Math.max(0.55, it.scale - 0.1)
              : it.scale;
        return {
          ...it,
          scale,
          flipX: action === 'flip' ? !it.flipX : it.flipX,
          flipY: action === 'flipY' ? !it.flipY : Boolean(it.flipY),
        };
      }),
    }));
  };

  const handleUploadFrameCover = async (slot: 0 | 1 | 2, file: File | undefined) => {
    if (!file) return;
    try {
      const dataUrl = await compressImageToDataUrl(file, 256);
      updateRoom((prev) => {
        const others = (prev.wall_frames || []).filter((f) => f.slot !== slot);
        const existing = (prev.wall_frames || []).find((f) => f.slot === slot);
        const nextFrame: StudioWallFrame = {
          ...(existing || {}),
          slot,
          title: existing?.title || file.name.replace(/\.[^.]+$/, '').slice(0, 20),
          memo: existing?.memo || '',
          coverDataUrl: dataUrl,
        };
        return {
          ...prev,
          wall_frames: [...others, nextFrame].sort((a, b) => a.slot - b.slot),
        };
      });
      toast.success(`벽 액자 #${slot + 1}에 앨범 커버를 걸었습니다.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '이미지 처리에 실패했습니다.');
    }
  };

  const handleRemoveFrame = (slot: 0 | 1 | 2) => {
    updateRoom((prev) => ({
      ...prev,
      wall_frames: (prev.wall_frames || []).filter((f) => f.slot !== slot),
    }));
  };

  const handleExportPng = () => {
    const dataUrl = canvasRef.current?.exportSnapshotDataUrl();
    if (!dataUrl) {
      toast.error('스냅샷을 생성하지 못했습니다.');
      return;
    }
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = `${(room.room_name || 'kkiri-studio').replace(/[^a-zA-Z0-9가-힣_-]+/g, '_')}.png`;
    a.click();
    toast.success('작업실 스크린샷을 저장했습니다.');
  };

  // Delete/Backspace to remove selected item & Q/E to fine-rotate selected placed item in Edit Mode
  useEffect(() => {
    if (!editMode || !selectedUid || clearAllConfirmOpen) return undefined;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target;
      if (target instanceof HTMLElement) {
        const tag = target.tagName.toLowerCase();
        if (tag === 'input' || tag === 'textarea' || tag === 'select' || target.isContentEditable) {
          return;
        }
      }
      const key = e.key.toLowerCase();
      if ((key === 'q' || key === 'e') && selectedUid !== 'kkiri' && !selectedUid.startsWith('frame_')) {
        e.preventDefault();
        const step = e.shiftKey ? 1 : 5;
        const delta = key === 'q' ? -step : step;
        updateRoom((prev) => ({
          ...prev,
          placed_items: prev.placed_items.map((it) => {
            if (it.uid !== selectedUid) return it;
            let nextRot = normalizeRotationDeg((it.rotation ?? 0) + delta);
            if (Math.abs(nextRot) <= 2 && !e.shiftKey) nextRot = 0;
            return { ...it, rotation: nextRot };
          }),
        }));
        return;
      }
      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (selectedUid === 'kkiri') return;
        e.preventDefault();
        if (selectedUid.startsWith('frame_')) {
          const slot = Number(selectedUid.replace('frame_', '')) as 0 | 1 | 2;
          updateRoom((prev) => ({
            ...prev,
            wall_frames: (prev.wall_frames || []).filter((f) => f.slot !== slot),
          }));
        } else {
          updateRoom((prev) => ({
            ...prev,
            placed_items: detachStackChildren(
              prev.placed_items.filter((it) => it.uid !== selectedUid),
              selectedUid,
            ),
          }));
        }
        setSelectedUid(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [editMode, selectedUid, clearAllConfirmOpen, updateRoom]);

  const handleConfirmClearAll = () => {
    updateRoom((prev) => ({
      ...prev,
      placed_items: [],
      wall_frames: [],
    }));
    setSelectedUid(null);
    setClearAllConfirmOpen(false);
    toast.success('배치한 구조물을 모두 비웠습니다.');
  };

  const handleOpenGallery = async () => {
    if (!user) {
      openAuthModal();
      return;
    }
    setGalleryOpen(true);
    setPreviewRoom(null);
    const list = await fetchPublicStudioRooms(16);
    setPublicRooms(list);
  };

  const handleToggleHeart = async (targetOwnerId: string) => {
    if (!user) {
      toast.info('로그인 후 응원 하트를 남길 수 있어요.');
      openAuthModal();
      return;
    }
    try {
      const res = await toggleStudioRoomHeart(targetOwnerId);
      setPublicRooms((prev) =>
        prev.map((r) =>
          r.user_id === targetOwnerId
            ? { ...r, heart_count: res.heart_count, hearted_by_me: res.hearted }
            : r,
        ),
      );
      setPreviewRoom((prev) =>
        prev && prev.user_id === targetOwnerId
          ? { ...prev, heart_count: res.heart_count, hearted_by_me: res.hearted }
          : prev,
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '하트 반영에 실패했습니다.');
    }
  };

  const selectedLabel = useMemo(() => {
    if (!selectedUid) return null;
    if (selectedUid === 'kkiri') return '끼리';
    if (selectedUid.startsWith('frame_')) {
      const slot = Number(selectedUid.replace('frame_', ''));
      const fr = room.wall_frames.find((f) => f.slot === slot);
      return fr ? `벽 액자 #${slot + 1} (${fr.title || '앨범'})` : `벽 액자 #${slot + 1}`;
    }
    const found = room.placed_items.find((it) => it.uid === selectedUid);
    return found ? ITEM_BY_ID[found.itemId]?.name || found.itemId : null;
  }, [selectedUid, room]);

  const isSelectedPlacedItem = Boolean(
    selectedUid && selectedUid !== 'kkiri' && !selectedUid.startsWith('frame_'),
  );
  const selectedRotation = useMemo(() => {
    if (!isSelectedPlacedItem) return 0;
    const found = room.placed_items.find((it) => it.uid === selectedUid);
    return found ? normalizeRotationDeg(found.rotation) : 0;
  }, [isSelectedPlacedItem, room.placed_items, selectedUid]);
  const isSelectedFrame = Boolean(selectedUid && selectedUid.startsWith('frame_'));

  const decorProps = useMemo(() => {
    const base = STUDIO_ITEMS.filter((it) => it.category !== 'trophy');
    if (propFilter === 'all') return base;
    return base.filter((it) => it.category === propFilter);
  }, [propFilter]);

  const trophyItems = useMemo(() => STUDIO_ITEMS.filter((it) => it.category === 'trophy'), []);

  if (!user) {
    return (
      <div className="flex min-h-0 w-full flex-1 flex-col">
        <div className="mb-4 border-b border-white/[0.07] pb-3.5">
          <p className="text-[13px] font-medium leading-snug text-zinc-300">
            나만의 스튜디오 공간을 꾸미고 다른 아티스트의 공개 작업실도 구경해 보세요.
          </p>
        </div>

        <div className="relative flex min-h-[440px] flex-1 items-center justify-center overflow-hidden rounded-xl border border-white/[0.07] bg-[#0d0d11] p-6">
          <img
            src="/assets/studio/rooms/room-neon.webp"
            alt=""
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 h-full w-full scale-105 object-cover opacity-30 blur-[6px]"
          />
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-[#09090b]/60 via-[#09090b]/75 to-[#09090b]/92" />

          <div className="relative z-10 flex w-full max-w-md flex-col items-center rounded-2xl border border-white/[0.12] bg-[#111317]/88 px-6 py-7 text-center shadow-2xl backdrop-blur-md">
            <img
              src="/assets/studio/kkiri/kkiri-classic.webp"
              alt="KKIRI"
              className="h-20 w-20 object-contain drop-shadow-[0_10px_24px_rgba(30,215,96,0.28)]"
            />
            <span className="mt-3 inline-flex items-center gap-1.5 rounded-full border border-[#1ed760]/35 bg-[#1ed760]/12 px-2.5 py-0.5 text-[10.5px] font-bold text-[#4ade80]">
              내 작업실 · 무료 영구 보관
            </span>
            <h3 className="mt-3 text-[19px] font-extrabold leading-snug tracking-tight text-white">
              로그인하고 자기만의 작업실을 꾸며보세요!
            </h3>
            <p className="mt-2 text-[12.5px] leading-relaxed text-zinc-300">
              무료 로그인하면 나만의 작업실을 꾸며 클라우드에 영구 저장하고,
              다른 아티스트의 공개 작업실 구경과 응원 하트까지 함께 이용할 수 있어요.
            </p>
            <div className="mt-4 flex flex-wrap items-center justify-center gap-1.5 text-[11px] font-semibold text-zinc-200">
              <span className="rounded-lg border border-white/10 bg-white/[0.05] px-2.5 py-1">
                클라우드 영구 저장
              </span>
              <span className="rounded-lg border border-white/10 bg-white/[0.05] px-2.5 py-1">
                공개 작업실 구경하기
              </span>
              <span className="rounded-lg border border-[#1ed760]/35 bg-[#1ed760]/10 px-2.5 py-1 text-[#4ade80]">
                공개 이벤트 · AI 아트워크 무료
              </span>
            </div>
            <button
              type="button"
              onClick={openAuthModal}
              className="mt-5 inline-flex cursor-pointer items-center gap-2 rounded-xl bg-[#1ed760] px-5 py-2.5 text-[13px] font-extrabold text-[#09090b] shadow-[0_8px_24px_rgba(30,215,96,0.28)] transition hover:brightness-105"
            >
              <LogIn className="h-4 w-4" strokeWidth={2.2} />
              <span>무료 로그인하고 작업실 열기</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-0 w-full flex-1 flex-col">
      {/* Unified SaaS Header Bar */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.07] pb-3.5">
        <p className="min-w-0 text-[13px] font-medium leading-snug text-zinc-300">
          나만의 스튜디오 공간을 꾸미고 공개해 다른 뮤지션과 영감을 나눠보세요.
        </p>

        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
          {!isAdmin && pendingShellTotal > 0 && (
            <button
              type="button"
              onClick={() => setPurchaseConfirmOpen(true)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11.5px] font-bold transition ${
                canAffordPending
                  ? 'border-amber-400/45 bg-amber-500/12 text-amber-200 hover:bg-amber-500/20'
                  : 'border-rose-400/45 bg-rose-500/12 text-rose-200 hover:bg-rose-500/20'
              }`}
            >
              <KkiriShellIcon className="h-3.5 w-3.5 shrink-0" />
              <span>
                사용 예정 {pendingShellTotal}개{!canAffordPending ? ' (부족)' : ''}
              </span>
            </button>
          )}
          <button
            type="button"
            onClick={() => void handleTogglePublic()}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11.5px] font-semibold transition ${
              room.is_public
                ? 'border-[#1ed760]/45 bg-[#1ed760]/12 text-[#4ade80] hover:bg-[#1ed760]/20'
                : 'border-white/12 bg-[#16161c] text-zinc-300 hover:border-white/25'
            }`}
          >
            {room.is_public ? (
              <>
                <Globe className="h-3.5 w-3.5" />
                <span>공개</span>
              </>
            ) : (
              <>
                <Lock className="h-3.5 w-3.5" />
                <span>비공개</span>
              </>
            )}
          </button>
          <button
            type="button"
            disabled={saveState === 'saving' || purchasingBatch}
            onClick={() => {
              if (!isAdmin && pendingPurchases.length > 0) {
                setPurchaseConfirmOpen(true);
                return;
              }
              void flushSave();
            }}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11.5px] font-bold transition disabled:opacity-50 ${
              hasUnsavedChanges
                ? 'border-[#1ed760]/65 bg-[#1ed760]/18 text-[#4ade80] shadow-[0_0_16px_rgba(30,215,96,0.18)]'
                : 'border-white/12 bg-[#16161c] text-zinc-200 hover:border-white/25'
            }`}
          >
            <Save className="h-3.5 w-3.5" />
            <span>{saveState === 'saving' ? '저장 중...' : '저장'}</span>
            {hasUnsavedChanges && saveState !== 'saving' && (
              <span className="h-1.5 w-1.5 rounded-full bg-[#1ed760]" aria-hidden="true" />
            )}
          </button>
          <button
            type="button"
            onClick={() => {
              if (editMode) {
                if (!isAdmin && pendingPurchases.length > 0) {
                  setPurchaseConfirmOpen(true);
                  return;
                }
                setSelectedUid(null);
              } else {
                const live = canvasRef.current?.getLiveKkiriPos();
                if (live) {
                  setRoom((prev) =>
                    normalizeRoomPositions({
                      ...prev,
                      kkiri_pos: {
                        ...prev.kkiri_pos,
                        x: live.x,
                        y: live.y,
                        flipX: live.flipX,
                      },
                    }),
                  );
                }
                setDrawerOpen(true);
              }
              setEditMode((v) => !v);
            }}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[11.5px] font-extrabold transition ${
              editMode
                ? 'bg-[#1ed760] text-[#09090b]'
                : 'border border-[#1ed760]/45 bg-[#1ed760]/12 text-[#4ade80] hover:bg-[#1ed760]/20'
            }`}
          >
            {editMode ? <Check className="h-3.5 w-3.5" /> : <PencilLine className="h-3.5 w-3.5" />}
            <span>{editMode ? '꾸미기 완료' : '작업실 꾸미기'}</span>
          </button>
        </div>
      </div>

      {/* Compact Launch Event Ribbon (hidden for admin or after voucher is redeemed) */}
      {!isAdmin && (!studioEventClaimed || coverFreeVouchers > 0) && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#1ed760]/30 bg-gradient-to-r from-[#1ed760]/12 via-[#121a16] to-[#121417] px-3 py-2 text-[11.5px]">
          <div className="flex min-w-0 items-center gap-2">
            <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#4ade80]" />
            {coverFreeVouchers > 0 ? (
              <span className="text-zinc-100">
                <strong className="text-[#4ade80]">AI 아트워크 1회 무료 이용권 보유 중!</strong>{' '}
                조개 소모 없이 지금 바로 만들어 보세요.
              </span>
            ) : (
              <span className="text-zinc-200">
                <strong className="text-[#4ade80]">오픈 이벤트</strong> · 내 작업실을 꾸미고{' '}
                <strong className="text-white">[공개]</strong>로 저장하면{' '}
                <strong className="text-[#4ade80]">AI 아트워크 1회 무료 이용권</strong>을 바로 드려요!
              </span>
            )}
          </div>
          {coverFreeVouchers > 0 && (
            <button
              type="button"
              onClick={() => confirmNavigation(() => navigate('/creative?tab=cover'))}
              className="shrink-0 cursor-pointer rounded-lg bg-[#1ed760] px-2.5 py-1 text-[11px] font-extrabold text-[#09090b] transition hover:brightness-105"
            >
              AI 아트워크 만들러 가기 →
            </button>
          )}
        </div>
      )}

      {/* Balanced 2-Column Stage + Inspector Layout */}
      <div
        className={
          editMode && drawerOpen
            ? 'grid w-full grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_320px] lg:items-start'
            : !editMode
              ? 'grid w-full grid-cols-1 gap-4 lg:grid-cols-12 lg:items-start'
              : 'w-full space-y-2.5'
        }
      >
        {/* Left Column: Full Unobstructed Room Canvas */}
        <div className={!editMode ? 'min-w-0 space-y-2.5 lg:col-span-8' : 'min-w-0 space-y-2.5'}>
          <div className="relative w-full">
            {loading ? (
              <div className="flex aspect-[16/9] w-full items-center justify-center rounded-2xl border border-white/[0.08] bg-[#141418] text-[12.5px] text-zinc-400">
                내 작업실을 불러오는 중입니다...
              </div>
            ) : loadError ? (
              <div className="flex aspect-[16/9] w-full flex-col items-center justify-center gap-3 rounded-2xl border border-rose-500/30 bg-[#141418] px-4 text-center">
                <p className="text-[13px] font-semibold text-rose-200">
                  작업실 정보를 불러오지 못했습니다.
                </p>
                <p className="text-[11.5px] text-zinc-400">
                  네트워크 상태를 확인한 뒤 다시 시도해 주세요. 기존 작업실 보호를 위해 저장이 차단됩니다.
                </p>
                <button
                  type="button"
                  onClick={() => setReloadNonce((n) => n + 1)}
                  className="mt-1 cursor-pointer rounded-lg border border-white/15 bg-white/[0.08] px-3.5 py-1.5 text-[12px] font-bold text-zinc-100 transition hover:bg-white/15"
                >
                  다시 불러오기
                </button>
              </div>
            ) : (
              <StudioRoomCanvas
                ref={canvasRef}
                room={room}
                editable={editMode}
                selectedUid={selectedUid}
                onSelectUid={setSelectedUid}
                onMoveItem={handleMoveDrawable}
                onDraggingChange={setIsDraggingOnCanvas}
                onOpenSignLink={setPendingExternalLink}
              />
            )}

            {/* Floating camera graphic screenshot button */}
            {!loading && !loadError && (
              <button
                type="button"
                onClick={handleExportPng}
                className={`absolute left-3 top-3 z-10 inline-flex items-center gap-2 rounded-xl border border-white/15 bg-[#0e1013]/82 py-1.5 pl-1.5 pr-3 text-[11.5px] font-bold text-zinc-100 shadow-lg backdrop-blur-md transition duration-150 hover:border-[#1ed760]/55 hover:text-[#4ade80] ${
                  isDraggingOnCanvas ? 'pointer-events-none opacity-15' : 'opacity-100'
                }`}
              >
                <span className="flex h-6 w-6 items-center justify-center rounded-lg border border-[#1ed760]/35 bg-[#1ed760]/15 text-[#4ade80]">
                  <Camera className="h-3.5 w-3.5" />
                </span>
                <span>작업실 스크린샷</span>
              </button>
            )}

            {/* Collapsed drawer toggle pill (ONLY shown in edit mode when drawer is folded) */}
            {editMode && !drawerOpen && (
              <button
                type="button"
                onClick={() => setDrawerOpen(true)}
                className="absolute right-3 top-3 z-20 inline-flex items-center gap-1.5 rounded-xl border border-[#1ed760]/50 bg-[#0e1013]/90 px-3 py-2 text-[11.5px] font-bold text-[#4ade80] shadow-xl backdrop-blur-md transition hover:bg-[#16211a]"
              >
                <PanelRightOpen className="h-4 w-4" />
                <span>소품함 열기</span>
              </button>
            )}
          </div>

          {/* Selected Item Micro-Toolbar (right below canvas — zero floor covered & visible above fold!) */}
          {editMode && selectedLabel && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#1ed760]/35 bg-[#121916] px-3 py-2">
              <span className="text-[12px] font-bold text-[#4ade80]">
                선택됨: <span className="text-white">{selectedLabel}</span>
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => handleAdjustSelected('smaller')}
                  className="inline-flex items-center gap-1 rounded-lg border border-white/12 bg-white/[0.06] px-2 py-1 text-[11px] font-semibold text-zinc-200 hover:bg-white/12"
                >
                  <Minus className="h-3 w-3" />
                  작게
                </button>
                <button
                  type="button"
                  onClick={() => handleAdjustSelected('larger')}
                  className="inline-flex items-center gap-1 rounded-lg border border-white/12 bg-white/[0.06] px-2 py-1 text-[11px] font-semibold text-zinc-200 hover:bg-white/12"
                >
                  <Plus className="h-3 w-3" />
                  크게
                </button>
                {!isSelectedFrame && (
                  <button
                    type="button"
                    onClick={() => handleAdjustSelected('flip')}
                    className="inline-flex items-center gap-1 rounded-lg border border-white/12 bg-white/[0.06] px-2 py-1 text-[11px] font-semibold text-zinc-200 hover:bg-white/12"
                  >
                    <FlipHorizontal2 className="h-3 w-3" />
                    좌우 반전
                  </button>
                )}
                {isSelectedPlacedItem && (
                  <>
                    <button
                      type="button"
                      onClick={() => handleAdjustSelected('flipY')}
                      className="inline-flex items-center gap-1 rounded-lg border border-white/12 bg-white/[0.06] px-2 py-1 text-[11px] font-semibold text-zinc-200 hover:bg-white/12"
                    >
                      <FlipVertical2 className="h-3 w-3" />
                      상하 반전
                    </button>
                    <div
                      title="미세 회전 (Q/E: 5°, Shift+Q/E: 1°)"
                      className="inline-flex items-center gap-1.5 rounded-lg border border-white/12 bg-white/[0.06] px-2 py-1"
                    >
                      <RotateCw className="h-3 w-3 text-zinc-300" />
                      <input
                        type="range"
                        min={-180}
                        max={180}
                        step={1}
                        value={selectedRotation}
                        onChange={(e) => handleSetRotation(Number(e.target.value))}
                        aria-label="미세 회전"
                        className="h-1 w-24 cursor-pointer accent-[#1ed760]"
                      />
                      <span className="w-9 text-right font-mono text-[11px] text-zinc-200">
                        {selectedRotation}°
                      </span>
                      {selectedRotation !== 0 && (
                        <button
                          type="button"
                          onClick={() => handleSetRotation(0)}
                          title="회전 초기화"
                          aria-label="회전 초기화"
                          className="rounded p-0.5 text-zinc-400 transition hover:bg-white/10 hover:text-white"
                        >
                          <RotateCcw className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                  </>
                )}
                {selectedUid !== 'kkiri' && (
                  <button
                    type="button"
                    onClick={() => handleAdjustSelected('remove')}
                    className="inline-flex items-center gap-1 rounded-lg border border-rose-500/35 bg-rose-500/15 px-2 py-1 text-[11px] font-semibold text-rose-300 hover:bg-rose-500/25"
                  >
                    <Trash2 className="h-3 w-3" />
                    치우기
                  </button>
                )}
                <button
                  type="button"
                  aria-label="선택 해제"
                  onClick={() => setSelectedUid(null)}
                  className="ml-0.5 rounded-lg p-1 text-zinc-400 transition hover:bg-white/10 hover:text-white"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}

        </div>

        {/* Right 4 Cols (View Mode): Room Profile, Activity Metrics & Wall Showcase */}
        {!editMode && (
          <aside className="flex flex-col gap-3 lg:col-span-4">
            <div className="rounded-xl border border-white/[0.07] bg-[#0d0d11] p-4">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="truncate text-[14px] font-extrabold text-white">
                    {room.room_name}
                  </div>
                  <div className="mt-1 text-[11.5px] text-zinc-400">
                    WASD · 바닥 클릭으로 끼리 이동
                  </div>
                </div>
                <span className="font-mono-code inline-flex shrink-0 items-center gap-1 rounded-md border border-white/[0.09] bg-[#16161d] px-2 py-1 text-[11.5px] font-bold text-zinc-200">
                  <Heart className="h-3.5 w-3.5 text-rose-400" />
                  {room.heart_count || 0}
                </span>
              </div>
              <button
                type="button"
                onClick={handleOpenGallery}
                className="mt-3.5 inline-flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-white/[0.12] bg-[#16161d] px-3 py-2 text-[12px] font-bold text-zinc-100 transition hover:border-[#1ed760]/45 hover:text-[#4ade80]"
              >
                <Users className="h-3.5 w-3.5 text-[#4ade80]" />
                <span>다른 아티스트 작업실 구경하기</span>
              </button>
            </div>

            <div className="rounded-xl border border-white/[0.07] bg-[#0d0d11] p-4">
              <div className="mb-3">
                <span className="text-[12.5px] font-extrabold text-zinc-100">작업실 활동 기록</span>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div className="rounded-lg border border-white/[0.06] bg-[#141419] p-2.5 text-center">
                  <div className="font-mono-code text-[16px] font-extrabold text-white">
                    {stats.total_analyses}
                  </div>
                  <div className="mt-0.5 text-[10.5px] text-zinc-400">곡 분석</div>
                </div>
                <div className="rounded-lg border border-white/[0.06] bg-[#141419] p-2.5 text-center">
                  <div className="font-mono-code text-[16px] font-extrabold text-white">
                    {stats.total_mix_masters}
                  </div>
                  <div className="mt-0.5 text-[10.5px] text-zinc-400">믹스·마스터</div>
                </div>
                <div className="rounded-lg border border-white/[0.06] bg-[#141419] p-2.5 text-center">
                  <div className="font-mono-code text-[16px] font-extrabold text-[#4ade80]">
                    {stats.longest_streak}일
                  </div>
                  <div className="mt-0.5 text-[10.5px] text-zinc-400">최장 출석</div>
                </div>
              </div>
            </div>

            <div className="rounded-xl border border-white/[0.07] bg-[#0d0d11] p-4">
              <div className="mb-2.5 flex items-center justify-between gap-2">
                <span className="text-[12.5px] font-extrabold text-zinc-100">벽면 앨범 액자</span>
                <span className="font-mono-code text-[10.5px] font-bold text-zinc-400">
                  {room.wall_frames.length} / 3
                </span>
              </div>
              {room.wall_frames.length > 0 ? (
                <div className="space-y-2">
                  {room.wall_frames.map((frame) => (
                    <div
                      key={frame.slot}
                      className="flex items-center gap-2.5 rounded-lg border border-white/[0.06] bg-[#141419] p-2"
                    >
                      {frame.coverDataUrl && (
                        <img
                          src={frame.coverDataUrl}
                          alt={frame.title}
                          className="h-10 w-10 shrink-0 rounded-md border border-white/10 object-cover"
                        />
                      )}
                      <div className="min-w-0">
                        <div className="truncate text-[12px] font-bold text-zinc-100">
                          {frame.title || `액자 #${frame.slot + 1}`}
                        </div>
                        {frame.memo && (
                          <div className="truncate text-[10.5px] text-zinc-400">{frame.memo}</div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="rounded-lg border border-dashed border-white/[0.1] bg-[#141419] px-3 py-4 text-center text-[11.5px] leading-relaxed text-zinc-400">
                  [작업실 꾸미기]에서 벽면 액자에 내 앨범 커버를 걸어보세요.
                </div>
              )}
            </div>
          </aside>
        )}

        {/* Right Column: Side-Docked Decorate Drawer (never covers any part of the room!) */}
        {editMode && drawerOpen && (
          <aside className="flex max-h-[540px] flex-col overflow-hidden rounded-xl border border-white/[0.08] bg-[#0d0d11] shadow-xl lg:h-[min(620px,calc(100vh-195px))] lg:max-h-none">
            {/* Dock Header Tabs + Collapse Button */}
            <div className="flex items-center gap-1 border-b border-white/[0.08] bg-[#0a0c0e]/90 p-1">
              <div className="grid flex-1 grid-cols-3 gap-0.5">
                {(
                    [
                      { id: 'room', label: '방·무드' },
                      { id: 'props', label: '소품' },
                      { id: 'trophy', label: '트로피' },
                    ] as const
                  ).map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setDockTab(t.id)}
                      className={`rounded-lg py-1.5 text-[11px] font-bold transition ${
                        dockTab === t.id
                          ? 'bg-[#1ed760]/18 text-[#4ade80]'
                          : 'text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  title="접기"
                  onClick={() => setDrawerOpen(false)}
                  className="hidden rounded-lg p-1.5 text-zinc-400 transition hover:bg-white/10 hover:text-white lg:inline-flex"
                >
                  <PanelRightClose className="h-3.5 w-3.5" />
                </button>
              </div>

              {/* Balance Strip */}
              <div className="flex items-center justify-between gap-2 border-b border-white/[0.06] px-3 py-2 text-[11px]">
                <span className="text-zinc-400">
                  보유 조개:{' '}
                  <strong className="text-[#4ade80]">
                    {`${economy?.mission_shells ?? 0}개`}
                  </strong>
                </span>
                <button
                  type="button"
                  disabled={room.placed_items.length === 0 && room.wall_frames.length === 0}
                  onClick={() => setClearAllConfirmOpen(true)}
                  className="inline-flex items-center gap-1 font-semibold text-rose-300/90 transition hover:text-rose-200 disabled:opacity-35"
                >
                  <Trash2 className="h-3 w-3" />
                  전체 비우기
                </button>
              </div>

              {/* Dock Body */}
              <div className="flex-1 space-y-3 overflow-y-auto p-3">
                {dockTab === 'room' && (
                  <>
                    <div>
                      <label className="mb-1 block text-[11px] font-bold text-zinc-300">
                        우드 간판 이름 (작업실명)
                      </label>
                      <input
                        type="text"
                        maxLength={24}
                        value={room.room_name}
                        onChange={(e) =>
                          updateRoom((prev) => ({ ...prev, room_name: e.target.value }))
                        }
                        placeholder="예: RAY STUDIO"
                        className="w-full rounded-lg border border-white/12 bg-[#0a0b0d] px-2.5 py-1.5 text-[12.5px] font-semibold text-zinc-100 focus:border-[#1ed760]/60 focus:outline-none"
                      />
                    </div>

                    <div>
                      <div className="mb-1 flex items-center justify-between gap-2">
                        <label className="block text-[11px] font-bold text-zinc-300">
                          간판 링크 (유튜브·사운드클라우드)
                        </label>
                        {signLinkDraft.trim() && (
                          <button
                            type="button"
                            onClick={() => {
                              setSignLinkDraft('');
                              updateRoom((prev) => ({ ...prev, sign_link: null }));
                            }}
                            className="text-[10.5px] font-semibold text-zinc-400 hover:text-white"
                          >
                            링크 지우기
                          </button>
                        )}
                      </div>
                      <input
                        type="url"
                        maxLength={300}
                        value={signLinkDraft}
                        onChange={(e) => {
                          const v = e.target.value;
                          setSignLinkDraft(v);
                          if (!v.trim()) {
                            updateRoom((prev) => ({ ...prev, sign_link: null }));
                            return;
                          }
                          const parsed = parseSignLink(v);
                          if (parsed) {
                            updateRoom((prev) => ({ ...prev, sign_link: parsed.url }));
                          }
                        }}
                        placeholder="https://youtube.com/... 또는 soundcloud.com/..."
                        className="w-full rounded-lg border border-white/12 bg-[#0a0b0d] px-2.5 py-1.5 text-[11.5px] text-zinc-100 focus:border-[#1ed760]/60 focus:outline-none"
                      />
                      {(() => {
                        const trimmed = signLinkDraft.trim();
                        if (!trimmed) {
                          return (
                            <p className="mt-1 text-[10.5px] leading-snug text-zinc-400">
                              방문자가 간판을 누르면 이동해요. 유튜브·사운드클라우드 링크만 걸 수 있어요.
                            </p>
                          );
                        }
                        const parsed = parseSignLink(trimmed);
                        if (!parsed) {
                          return (
                            <p className="mt-1 text-[10.5px] text-rose-300">
                              유튜브 또는 사운드클라우드 링크만 가능해요.
                            </p>
                          );
                        }
                        return (
                          <p className="mt-1 text-[10.5px] font-semibold text-[#4ade80]">
                            ✓ {parsed.kind === 'youtube' ? '유튜브' : '사운드클라우드'} 링크 연결됨
                          </p>
                        );
                      })()}
                    </div>

                    <div>
                      <span className="mb-1.5 block text-[11px] font-bold text-zinc-300">
                        작업실 테마 ({ROOM_THEMES.length}종)
                      </span>
                      <div className="grid grid-cols-2 gap-2">
                        {ROOM_THEMES.map((t) => {
                          const owned = isOwned(t.id);
                          const active = room.room_theme === t.id;
                          const previewing = !owned && pendingPurchaseIds.has(t.id);
                          return (
                            <button
                              key={t.id}
                              type="button"
                              onClick={() => handleSelectTheme(t.id)}
                              className={`overflow-hidden rounded-xl border text-left transition ${
                                previewing
                                  ? 'border-amber-400/70 bg-amber-500/10'
                                  : active
                                    ? 'border-[#1ed760] bg-[#1ed760]/10'
                                    : 'border-white/10 bg-[#17191d] hover:border-white/25'
                              }`}
                            >
                              <img
                                src={t.assetUrl}
                                alt={t.name}
                                loading="lazy"
                                className="aspect-[16/9] w-full object-cover"
                              />
                              <div className="p-1.5">
                                <div className="truncate text-[10.5px] font-bold text-zinc-100">
                                  {t.name}
                                </div>
                                <div
                                  className={`text-[9.5px] font-semibold ${
                                    previewing ? 'text-amber-300' : 'text-zinc-400'
                                  }`}
                                >
                                  {previewing
                                    ? `체험 중 · 조개 ${t.shellCost}개`
                                    : active
                                      ? '적용 중'
                                      : owned
                                        ? '소장 중'
                                        : `체험 · 조개 ${t.shellCost}개`}
                                </div>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div>
                      <span className="mb-1.5 block text-[11px] font-bold text-zinc-300">
                        무드 조명
                      </span>
                      <div className="grid grid-cols-2 gap-1.5">
                        {LIGHTING_MOODS.map((m) => (
                          <button
                            key={m.id}
                            type="button"
                            onClick={() => updateRoom((prev) => ({ ...prev, lighting_mood: m.id }))}
                            className={`flex items-center gap-2 rounded-lg border px-2 py-1.5 text-[10.5px] font-semibold transition ${
                              room.lighting_mood === m.id
                                ? 'border-[#1ed760]/70 bg-[#1ed760]/15 text-[#4ade80]'
                                : 'border-white/10 bg-[#17191d] text-zinc-300'
                            }`}
                          >
                            <span
                              className="h-3 w-3 shrink-0 rounded-full border border-white/20"
                              style={{ backgroundColor: m.swatch }}
                            />
                            <span className="truncate">{m.name}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  </>
                )}

                {dockTab === 'props' && (
                  <>
                    <div className="flex flex-wrap gap-1">
                      {(
                        [
                          { id: 'all', label: '전체' },
                          { id: 'season', label: '시즌' },
                          { id: 'gear', label: '장비' },
                          { id: 'cozy', label: '인테리어' },
                          { id: 'music', label: '악기' },
                          { id: 'vibe', label: '감성' },
                          { id: 'pro', label: '프로' },
                        ] as const
                      ).map((f) => (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => setPropFilter(f.id)}
                          className={`rounded-md border px-2 py-0.5 text-[10px] font-bold transition ${
                            propFilter === f.id
                              ? 'border-[#1ed760]/60 bg-[#1ed760]/15 text-[#4ade80]'
                              : 'border-white/10 text-zinc-400 hover:text-zinc-200'
                          }`}
                        >
                          {f.label}
                        </button>
                      ))}
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      {decorProps.map((item) => {
                        const owned = isOwned(item.id);
                        const previewing = !owned && pendingPurchaseIds.has(item.id);
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => handlePlaceItem(item.id)}
                            className={`flex flex-col items-center rounded-xl border p-2 text-center transition ${
                              previewing
                                ? 'border-amber-400/65 bg-amber-500/10 hover:border-amber-300'
                                : 'border-white/10 bg-[#17191d] hover:border-[#1ed760]/60'
                            }`}
                          >
                            <img
                              src={item.assetUrl}
                              alt={item.name}
                              loading="lazy"
                              className="h-14 w-14 object-contain"
                            />
                            <div className="mt-1 w-full truncate text-[10.5px] font-bold text-zinc-100">
                              {item.name}
                            </div>
                            <div
                              className={`mt-0.5 text-[9.5px] font-bold ${
                                owned ? 'text-[#4ade80]' : 'text-amber-300'
                              }`}
                            >
                              {owned
                                ? '+ 배치'
                                : previewing
                                  ? `체험 중 · 조개 ${item.shellCost}개`
                                  : `체험 · 조개 ${item.shellCost}개`}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </>
                )}

                {dockTab === 'trophy' && (
                  <>
                    <div>
                      <span className="mb-1.5 flex items-center gap-1 text-[11px] font-bold text-zinc-300">
                        <Trophy className="h-3.5 w-3.5 text-amber-300" />
                        영구 업적 트로피
                      </span>
                      <div className="grid grid-cols-2 gap-2">
                        {trophyItems.map((item) => {
                          const owned = isOwned(item.id);
                          return (
                            <button
                              key={item.id}
                              type="button"
                              onClick={() => void handlePlaceItem(item.id)}
                              className={`flex flex-col items-center rounded-xl border p-2 text-center transition ${
                                owned
                                  ? 'border-[#1ed760]/40 bg-[#1ed760]/[0.06] hover:border-[#1ed760]'
                                  : 'border-white/10 bg-[#17191d] opacity-70'
                              }`}
                            >
                              <img
                                src={item.assetUrl}
                                alt={item.name}
                                loading="lazy"
                                className={`h-12 w-12 object-contain ${owned ? '' : 'grayscale'}`}
                              />
                              <div className="mt-1 w-full truncate text-[10px] font-bold text-zinc-100">
                                {item.name}
                              </div>
                              <div className="mt-0.5 text-[9px] text-zinc-400">
                                {owned ? '+ 배치' : item.trophyHint}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="pt-2">
                      <span className="mb-1.5 block text-[11px] font-bold text-zinc-300">
                        벽면 앨범 커버 전시 (3칸)
                      </span>
                      <div className="space-y-2">
                        {([0, 1, 2] as const).map((slot) => {
                          const existing = room.wall_frames.find((f) => f.slot === slot);
                          return (
                            <div
                              key={slot}
                              className="flex items-center gap-2 rounded-xl border border-white/10 bg-[#17191d] p-2"
                            >
                              {existing?.coverDataUrl ? (
                                <img
                                  src={existing.coverDataUrl}
                                  alt={existing.title}
                                  className="h-10 w-10 shrink-0 rounded-lg object-cover"
                                />
                              ) : (
                                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-dashed border-white/15 text-[10px] text-zinc-500">
                                  #{slot + 1}
                                </div>
                              )}
                              <div className="min-w-0 flex-1 space-y-1">
                                <input
                                  type="text"
                                  maxLength={24}
                                  value={existing?.title || ''}
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    updateRoom((prev) => {
                                      const others = prev.wall_frames.filter((f) => f.slot !== slot);
                                      const cur = prev.wall_frames.find((f) => f.slot === slot);
                                      if (!val && !cur?.coverDataUrl) return prev;
                                      return {
                                        ...prev,
                                        wall_frames: [
                                          ...others,
                                          {
                                            ...(cur || {}),
                                            slot,
                                            title: val,
                                            memo: cur?.memo || '',
                                            coverDataUrl: cur?.coverDataUrl || null,
                                          },
                                        ].sort((a, b) => a.slot - b.slot),
                                      };
                                    });
                                  }}
                                  placeholder={`앨범 제목 #${slot + 1}`}
                                  className="w-full rounded border border-white/10 bg-[#0c0d10] px-2 py-0.5 text-[10.5px] text-zinc-100 focus:border-[#1ed760]/60 focus:outline-none"
                                />
                                <div className="flex items-center gap-1.5">
                                  <label className="inline-flex cursor-pointer items-center gap-1 rounded bg-white/10 px-2 py-0.5 text-[9.5px] font-bold text-zinc-200 hover:bg-white/15">
                                    <ImagePlus className="h-3 w-3" />
                                    커버 선택
                                    <input
                                      type="file"
                                      accept="image/*"
                                      className="hidden"
                                      onChange={(e) =>
                                        void handleUploadFrameCover(slot, e.target.files?.[0])
                                      }
                                    />
                                  </label>
                                  {existing && (
                                    <button
                                      type="button"
                                      onClick={() => handleRemoveFrame(slot)}
                                      className="text-[9.5px] text-rose-300 hover:underline"
                                    >
                                      비우기
                                    </button>
                                  )}
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </>
                )}
              </div>
            </aside>
        )}
      </div>

      {/* Public Studio Gallery Modal */}
      {galleryOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
          onClick={() => setGalleryOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[88vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-white/12 bg-[#121417] shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-white/[0.08] px-5 py-3.5">
              <div>
                <h3 className="text-[15px] font-extrabold text-white">공개 작업실 구경하기</h3>
                <p className="text-[11px] text-zinc-400">
                  다른 아티스트의 스튜디오를 구경하고 하트로 응원해 보세요.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setGalleryOpen(false)}
                className="rounded-lg p-1 text-zinc-400 hover:bg-white/10 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5">
              {previewRoom ? (
                <div className="space-y-3">
                  <button
                    type="button"
                    onClick={() => setPreviewRoom(null)}
                    className="text-[12px] font-bold text-[#4ade80] hover:underline"
                  >
                    ← 목록으로 돌아가기
                  </button>
                  <StudioRoomCanvas
                  room={previewRoom}
                  editable={false}
                  onOpenSignLink={setPendingExternalLink}
                />
                  <div className="flex items-center justify-between rounded-xl border border-white/10 bg-[#17191d] px-4 py-2.5">
                    <div>
                      <div className="text-[14px] font-extrabold text-white">
                        {previewRoom.room_name}
                      </div>
                      <div className="text-[11px] text-zinc-400">
                        {previewRoom.display_name || '아티스트'}
                      </div>
                    </div>
                    {previewRoom.user_id && previewRoom.user_id !== user?.id && (
                      <button
                        type="button"
                        onClick={() => void handleToggleHeart(previewRoom.user_id!)}
                        className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[12px] font-bold transition ${
                          previewRoom.hearted_by_me
                            ? 'border-rose-400/60 bg-rose-500/20 text-rose-300'
                            : 'border-white/15 bg-white/[0.04] text-zinc-200 hover:border-rose-400/50'
                        }`}
                      >
                        <Heart
                          className={`h-3.5 w-3.5 ${previewRoom.hearted_by_me ? 'fill-rose-400 text-rose-400' : ''}`}
                        />
                        <span>{previewRoom.heart_count || 0}</span>
                      </button>
                    )}
                  </div>
                </div>
              ) : publicRooms.length === 0 ? (
                <div className="py-12 text-center text-[13px] text-zinc-400">
                  아직 공개된 작업실이 없습니다. 내 작업실의 공개 스위치를 켜서 첫 번째로 전시해 보세요!
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {publicRooms.map((pr) => {
                    return (
                      <div
                        key={pr.user_id}
                        className="overflow-hidden rounded-xl border border-white/10 bg-[#17191d] transition hover:border-[#1ed760]/50"
                      >
                        <button
                          type="button"
                          onClick={() => setPreviewRoom(pr)}
                          className="block w-full text-left"
                        >
                          <div className="pointer-events-none aspect-[16/9] w-full overflow-hidden">
                            <StudioRoomCanvas room={pr} editable={false} staticPreview />
                          </div>
                        </button>
                        <div className="flex items-center justify-between gap-2 p-3">
                          <button
                            type="button"
                            onClick={() => setPreviewRoom(pr)}
                            className="min-w-0 flex-1 text-left"
                          >
                            <div className="truncate text-[13px] font-bold text-white">
                              {pr.room_name}
                            </div>
                            <div className="truncate text-[11px] text-zinc-400">
                              {pr.display_name || '아티스트'} · 소품 {pr.placed_items?.length ?? 0}개
                            </div>
                          </button>
                          <button
                            type="button"
                            onClick={() => pr.user_id && void handleToggleHeart(pr.user_id)}
                            className="inline-flex shrink-0 items-center gap-1 rounded-full border border-white/12 bg-white/[0.04] px-2.5 py-1 text-[11px] font-bold text-zinc-200 hover:border-rose-400/50"
                          >
                            <Heart
                              className={`h-3 w-3 ${pr.hearted_by_me ? 'fill-rose-400 text-rose-400' : 'text-rose-300'}`}
                            />
                            <span>{pr.heart_count || 0}</span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
      {/* Batch Shell Purchase Confirmation Modal (Try-Before-You-Buy Checkout) */}
      {purchaseConfirmOpen && pendingPurchases.length > 0 && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
          onClick={() => !purchasingBatch && setPurchaseConfirmOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl border border-white/12 bg-[#121417] p-5 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="flex h-8 w-8 items-center justify-center rounded-xl border border-amber-400/35 bg-amber-500/12 text-amber-300">
                  <KkiriShellIcon className="h-4 w-4" />
                </span>
                <h3 className="text-[15px] font-extrabold text-white">
                  꾸미기 완료 · 조개 사용 확인
                </h3>
              </div>
              <button
                type="button"
                disabled={purchasingBatch}
                onClick={() => setPurchaseConfirmOpen(false)}
                className="rounded-lg p-1 text-zinc-400 hover:bg-white/10 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <p className="mt-3 text-[13px] leading-relaxed text-zinc-200">
              꾸미기 완료 시 총{' '}
              <strong className="text-amber-300">{pendingShellTotal}개</strong>의 조개가
              사용됩니다. 사용하시겠습니까?
            </p>
            <p className="mt-1 text-[11px] text-zinc-400">
              구매한 테마·소품은 계정에 영구 보관되며, 같은 소품을 여러 개 배치해도 1회만 차감됩니다.
            </p>

            <div className="mt-3 max-h-44 space-y-1.5 overflow-y-auto rounded-xl border border-white/[0.08] bg-[#0c0e11] p-2.5">
              {pendingPurchases.map((p) => (
                <div
                  key={p.id}
                  className="flex items-center justify-between gap-2 text-[12px]"
                >
                  <span className="truncate text-zinc-200">
                    {p.name}
                    {p.kind === 'room' && (
                      <span className="ml-1.5 text-[10px] text-zinc-500">테마</span>
                    )}
                  </span>
                  <span className="shrink-0 font-bold text-amber-300">
                    조개 {p.cost}개
                  </span>
                </div>
              ))}
              <div className="mt-1.5 flex items-center justify-between border-t border-white/[0.08] pt-2 text-[12px]">
                <span className="text-zinc-400">보유 조개 {currentShells}개</span>
                <span className="font-extrabold text-white">
                  합계 <span className="text-amber-300">{pendingShellTotal}개</span>
                </span>
              </div>
            </div>

            {!canAffordPending && (
              <div className="mt-3 flex items-center justify-between gap-2 rounded-xl border border-rose-400/35 bg-rose-500/10 px-3 py-2 text-[11.5px] text-rose-200">
                <span>조개가 {pendingShellTotal - currentShells}개 부족합니다.</span>
                <button
                  type="button"
                  onClick={() => {
                    setPurchaseConfirmOpen(false);
                    openMissionsModal();
                  }}
                  className="shrink-0 font-bold text-amber-200 underline hover:text-white"
                >
                  오늘의 미션 보기
                </button>
              </div>
            )}

            <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                disabled={purchasingBatch}
                onClick={() => setPurchaseConfirmOpen(false)}
                className="rounded-xl border border-white/12 bg-white/[0.04] px-3 py-2 text-[12px] font-semibold text-zinc-200 hover:bg-white/10"
              >
                계속 꾸미기
              </button>
              <button
                type="button"
                disabled={purchasingBatch}
                onClick={handleStripUnownedAndFinish}
                className="rounded-xl border border-white/12 bg-white/[0.04] px-3 py-2 text-[12px] font-semibold text-zinc-300 hover:bg-white/10"
              >
                미구매 빼고 완료
              </button>
              <button
                type="button"
                disabled={!canAffordPending || purchasingBatch}
                onClick={() => void handleConfirmBatchPurchaseAndSave()}
                className="rounded-xl bg-[#1ed760] px-3.5 py-2 text-[12px] font-extrabold text-[#09090b] transition hover:brightness-105 disabled:opacity-40"
              >
                {purchasingBatch
                  ? '결제·저장 중...'
                  : `조개 ${pendingShellTotal}개 사용하고 저장`}
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Lightweight Voucher Earned Quick-Jump Modal */}
      {voucherGrantedOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
          onClick={() => setVoucherGrantedOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-2xl border border-[#1ed760]/35 bg-[#121417] p-5 text-center shadow-2xl"
          >
            <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-2xl border border-[#1ed760]/40 bg-[#1ed760]/12 text-[#4ade80]">
              <Sparkles className="h-5 w-5" />
            </div>
            <h3 className="mt-3 text-[15.5px] font-extrabold text-white">
              AI 아트워크 1회 무료 이용권 지급!
            </h3>
            <p className="mt-2 text-[12.5px] leading-relaxed text-zinc-300">
              작업실을 공개해 주셔서 감사해요.
              <br />
              크리에이티브의 <strong className="text-white">[AI 아트워크]</strong>로
              바로 이동해 무료로 만들어 볼까요?
            </p>
            <div className="mt-5 flex items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => setVoucherGrantedOpen(false)}
                className="rounded-xl border border-white/12 bg-white/[0.04] px-3.5 py-2 text-[12px] font-semibold text-zinc-300 hover:bg-white/10"
              >
                나중에 하기
              </button>
              <button
                type="button"
                onClick={() => {
                  setVoucherGrantedOpen(false);
                  navigate('/creative?tab=cover');
                }}
                className="rounded-xl bg-[#1ed760] px-4 py-2 text-[12px] font-extrabold text-[#09090b] transition hover:brightness-105"
              >
                바로 이동하기 →
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Clear All Placed Structures Confirmation Modal */}
      {clearAllConfirmOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
          onClick={() => setClearAllConfirmOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-2xl border border-white/12 bg-[#121417] p-5 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-2">
              <h3 className="text-[15px] font-extrabold text-white">전체 구조물 삭제</h3>
              <button
                type="button"
                onClick={() => setClearAllConfirmOpen(false)}
                className="rounded-lg p-1 text-zinc-400 hover:bg-white/10 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-2.5 text-[12.5px] leading-relaxed text-zinc-300">
              전체 삭제하면 배치한 모든 구조물이 삭제됩니다.
              <br />
              <span className="text-[11.5px] text-zinc-400">
                (구매·해금한 소품과 트로피는 영구 보관되므로 언제든 다시 배치할 수 있습니다.)
              </span>
              <br />
              그래도 삭제하시겠습니까?
            </p>
            <div className="mt-4 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setClearAllConfirmOpen(false)}
                className="rounded-xl border border-white/12 bg-white/[0.04] px-3.5 py-2 text-[12px] font-semibold text-zinc-200 hover:bg-white/10"
              >
                취소
              </button>
              <button
                type="button"
                onClick={handleConfirmClearAll}
                className="rounded-xl bg-rose-500 px-3.5 py-2 text-[12px] font-extrabold text-white hover:bg-rose-400"
              >
                전체 삭제
              </button>
            </div>
          </div>
        </div>
      )}
      {/* External Sign Link Confirm Modal */}
      {pendingExternalLink && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
          onClick={() => setPendingExternalLink(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-2xl border border-white/12 bg-[#121417] p-5 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-2">
              <h3 className="text-[15px] font-extrabold text-white">외부 사이트로 이동합니다</h3>
              <button
                type="button"
                onClick={() => setPendingExternalLink(null)}
                className="rounded-lg p-1 text-zinc-400 hover:bg-white/10 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-2.5 text-[12.5px] leading-relaxed text-zinc-300">
              <strong className="font-mono text-[#4ade80]">{pendingExternalLink.host}</strong>
              <br />
              KKIRI 밖의 페이지가 새 탭으로 열려요.
            </p>
            <div className="mt-4 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingExternalLink(null)}
                className="rounded-xl border border-white/12 bg-white/[0.04] px-3.5 py-2 text-[12px] font-semibold text-zinc-200 hover:bg-white/10"
              >
                취소
              </button>
              <button
                type="button"
                onClick={() => {
                  const verified = parseSignLink(pendingExternalLink.url);
                  setPendingExternalLink(null);
                  if (verified) {
                    window.open(verified.url, '_blank', 'noopener,noreferrer');
                  }
                }}
                className="rounded-xl bg-[#1ed760] px-3.5 py-2 text-[12px] font-extrabold text-[#09090b] hover:brightness-105"
              >
                이동하기
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default PersonalStudioView;
