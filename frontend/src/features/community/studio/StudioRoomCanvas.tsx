import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import {
  ITEM_BY_ID,
  KKIRI_BY_ID,
  MOOD_BY_ID,
  ROOM_THEME_BY_ID,
  WALK_SHEET_URL,
  clampToIsometricFloor,
  clampToRightWall,
  isInsideFootprints,
  parseSignLink,
  pushOutOfFootprints,
  resolveKkiriStep,
  resolveWalkSpriteRowAndFlip,
  sortStudioDrawables,
  type FloorFootprint,
  type RoomThemeId,
  type SignLinkInfo,
  type StudioDrawableEntry,
  type StudioRoomData,
} from './studioRoomCatalog';

const LOGICAL_W = 1600;
const LOGICAL_H = 900;

export interface StudioRoomCanvasHandle {
  exportSnapshotDataUrl: () => string | null;
  getLiveKkiriPos: () => { x: number; y: number; flipX: boolean };
}

interface StudioRoomCanvasProps {
  room: StudioRoomData;
  editable?: boolean;
  staticPreview?: boolean;
  selectedUid?: string | null;
  onSelectUid?: (uid: string | null) => void;
  onMoveItem?: (uid: string, x: number, y: number, parentUid?: string | null) => void;
  onDraggingChange?: (dragging: boolean) => void;
  onOpenSignLink?: (info: SignLinkInfo) => void;
  className?: string;
}

interface StudioSurfaceRect {
  uid: string;
  x0: number;
  x1: number;
  seatY: number;
  parentY: number;
  cxPx: number;
  seatPx: number;
  halfWPx: number;
}

interface DrawHitBox {
  uid: string;
  layer: 'floor_rug' | 'wall' | 'floor';
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

interface KkiriLiveState {
  x: number;
  y: number;
  targetX: number;
  targetY: number;
  facingDx: number;
  facingDy: number;
  flipX: boolean;
  stride: number;
  nextWanderAtMs: number;
  noteTimer: number;
  moving: boolean;
}

interface RippleFx {
  x: number;
  y: number;
  createdAtMs: number;
}

interface NoteFx {
  x: number;
  y: number;
  vy: number;
  createdAtMs: number;
  lifeMs: number;
  glyph: string;
}

function splitTwoLinesBalanced(text: string): [string, string] | null {
  const words = text.trim().split(/\s+/);
  if (words.length < 2) return null;
  let bestIdx = 1;
  let bestDiff = Infinity;
  for (let i = 1; i < words.length; i += 1) {
    const a = words.slice(0, i).join(' ');
    const b = words.slice(i).join(' ');
    const diff = Math.abs(a.length - b.length);
    if (diff < bestDiff) {
      bestDiff = diff;
      bestIdx = i;
    }
  }
  return [words.slice(0, bestIdx).join(' '), words.slice(bestIdx).join(' ')];
}

function pickWanderPoint(
  roomTheme: RoomThemeId,
  fps: FloorFootprint[],
): { x: number; y: number } {
  let candidate = clampToIsometricFloor(0.5, 0.82, roomTheme);
  for (let i = 0; i < 12; i += 1) {
    const rawX = 0.2 + Math.random() * 0.6;
    const rawY = 0.68 + Math.random() * 0.24;
    candidate = clampToIsometricFloor(rawX, rawY, roomTheme);
    if (!isInsideFootprints(candidate.x, candidate.y, fps)) {
      return candidate;
    }
  }
  return pushOutOfFootprints(candidate.x, candidate.y, fps, roomTheme);
}

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName.toLowerCase();
  return tag === 'input' || tag === 'textarea' || tag === 'select' || target.isContentEditable;
}

function drawSoftRadialShadow(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  alpha: number,
) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(1, ry / Math.max(1, rx));
  const grad = ctx.createRadialGradient(0, 0, rx * 0.08, 0, 0, rx);
  grad.addColorStop(0, `rgba(10, 6, 3, ${alpha})`);
  grad.addColorStop(0.55, `rgba(10, 6, 3, ${alpha * 0.45})`);
  grad.addColorStop(1, 'rgba(10, 6, 3, 0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(0, 0, rx, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawSelectionBrackets(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  w: number,
  h: number,
) {
  const pad = 6;
  const bx0 = x0 - pad;
  const by0 = y0 - pad;
  const bw = w + pad * 2;
  const bh = h + pad * 2;
  const arm = 16;
  ctx.save();
  ctx.strokeStyle = 'rgba(30, 215, 96, 0.92)';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(bx0, by0 + arm);
  ctx.lineTo(bx0, by0);
  ctx.lineTo(bx0 + arm, by0);
  ctx.moveTo(bx0 + bw - arm, by0);
  ctx.lineTo(bx0 + bw, by0);
  ctx.lineTo(bx0 + bw, by0 + arm);
  ctx.moveTo(bx0, by0 + bh - arm);
  ctx.lineTo(bx0, by0 + bh);
  ctx.lineTo(bx0 + arm, by0 + bh);
  ctx.moveTo(bx0 + bw - arm, by0 + bh);
  ctx.lineTo(bx0 + bw, by0 + bh);
  ctx.lineTo(bx0 + bw, by0 + bh - arm);
  ctx.stroke();
  ctx.restore();
}

export const StudioRoomCanvas = forwardRef<StudioRoomCanvasHandle, StudioRoomCanvasProps>(
  function StudioRoomCanvas(
    {
      room,
      editable = false,
      staticPreview = false,
      selectedUid = null,
      onSelectUid,
      onMoveItem,
      onDraggingChange,
      onOpenSignLink,
      className = '',
    },
    ref,
  ) {
    const containerRef = useRef<HTMLDivElement | null>(null);
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const imgCacheRef = useRef<Map<string, HTMLImageElement>>(new Map());
    const failedImgRef = useRef<Set<string>>(new Set());
    const hitBoxesRef = useRef<DrawHitBox[]>([]);
    const footprintsRef = useRef<FloorFootprint[]>([]);
    const surfacesRef = useRef<StudioSurfaceRect[]>([]);
    const visualBaseRef = useRef<Map<string, { x: number; y: number }>>(new Map());
    const hoverSurfaceUidRef = useRef<string | null>(null);
    const keysDownRef = useRef<Set<string>>(new Set());
    const dragStateRef = useRef<{
      uid: string;
      layer: 'floor_rug' | 'wall' | 'floor';
      offsetX: number;
      offsetY: number;
    } | null>(null);

    const kkiriLiveRef = useRef<KkiriLiveState>({
      x: room.kkiri_pos.x,
      y: room.kkiri_pos.y,
      targetX: room.kkiri_pos.x,
      targetY: room.kkiri_pos.y,
      facingDx: 0,
      facingDy: 1,
      flipX: room.kkiri_pos.flipX,
      stride: 0,
      nextWanderAtMs: Date.now() + 4500,
      noteTimer: 3.4,
      moving: false,
    });
    const ripplesRef = useRef<RippleFx[]>([]);
    const notesRef = useRef<NoteFx[]>([]);
    const animSecRef = useRef(0);

    const [assetVersion, setAssetVersion] = useState(0);
    const [dragging, setDragging] = useState(false);

    const viewRectRef = useRef({
      vx: 0,
      vy: 0,
      vw: LOGICAL_W,
      vh: LOGICAL_H,
      cw: LOGICAL_W,
      ch: LOGICAL_H,
    });

    const updateDragging = useCallback(
      (next: boolean) => {
        setDragging(next);
        onDraggingChange?.(next);
      },
      [onDraggingChange],
    );

    useEffect(() => {
      const clamped = clampToIsometricFloor(room.kkiri_pos.x, room.kkiri_pos.y, room.room_theme);
      kkiriLiveRef.current = {
        x: clamped.x,
        y: clamped.y,
        targetX: clamped.x,
        targetY: clamped.y,
        facingDx: 0,
        facingDy: 1,
        flipX: room.kkiri_pos.flipX,
        stride: 0,
        nextWanderAtMs: Date.now() + 4500 + Math.random() * 2500,
        noteTimer: 3.2,
        moving: false,
      };
    }, [room.kkiri_pos.x, room.kkiri_pos.y, room.kkiri_pos.flipX, room.kkiri_id, room.room_theme]);

    const getImage = useCallback(
      (url: string | null | undefined, opts?: { crossOrigin?: boolean }): HTMLImageElement | null => {
        if (!url) return null;
        if (failedImgRef.current.has(url)) return null;
        const cache = imgCacheRef.current;
        const existing = cache.get(url);
        if (existing) {
          return existing.complete && existing.naturalWidth > 0 ? existing : null;
        }
        const img = new Image();
        img.decoding = 'async';
        if (opts?.crossOrigin) {
          img.crossOrigin = 'anonymous';
        }
        img.onload = () => setAssetVersion((v) => v + 1);
        img.onerror = () => {
          failedImgRef.current.add(url);
          setAssetVersion((v) => v + 1);
        };
        cache.set(url, img);
        img.src = url;
        return null;
      },
      [],
    );

    const isImageFailed = useCallback(
      (url: string | null | undefined): boolean => Boolean(url && failedImgRef.current.has(url)),
      [],
    );

    useEffect(() => {
      if (room.kkiri_id === 'kkiri_classic') {
        getImage(WALK_SHEET_URL);
      }
    }, [room.kkiri_id, getImage]);

    // WASD + Arrow keys listener ONLY in interactive View Mode
    useEffect(() => {
      if (editable || staticPreview) {
        keysDownRef.current.clear();
        return undefined;
      }
      const onKeyDown = (e: KeyboardEvent) => {
        if (isTypingTarget(e.target)) return;
        const k = e.key.toLowerCase();
        if (k === 'w' || k === 'a' || k === 's' || k === 'd' || k.startsWith('arrow')) {
          if (k.startsWith('arrow')) e.preventDefault();
          keysDownRef.current.add(k);
        }
      };
      const onKeyUp = (e: KeyboardEvent) => {
        keysDownRef.current.delete(e.key.toLowerCase());
      };
      const onBlur = () => {
        keysDownRef.current.clear();
      };
      window.addEventListener('keydown', onKeyDown);
      window.addEventListener('keyup', onKeyUp);
      window.addEventListener('blur', onBlur);
      return () => {
        window.removeEventListener('keydown', onKeyDown);
        window.removeEventListener('keyup', onKeyUp);
        window.removeEventListener('blur', onBlur);
      };
    }, [editable, staticPreview]);

    const drawSceneToContext = useCallback(
      (
        ctx: CanvasRenderingContext2D,
        cw: number,
        ch: number,
        options: {
          showEditorGuides: boolean;
          animateLive: boolean;
          useLiveKkiriPos?: boolean;
          forExport?: boolean;
          nowEpoch: number;
        },
      ) => {
        const theme = ROOM_THEME_BY_ID[room.room_theme] ?? ROOM_THEME_BY_ID.room_neon;
        const mood = MOOD_BY_ID[room.lighting_mood] ?? MOOD_BY_ID.warm;

        // 1. Edge-matched backdrop fill
        const bleed = ctx.createLinearGradient(0, 0, 0, ch);
        bleed.addColorStop(0, theme.bleedTop);
        bleed.addColorStop(1, theme.bleedBottom);
        ctx.fillStyle = bleed;
        ctx.fillRect(0, 0, cw, ch);

        const targetAspect = LOGICAL_W / LOGICAL_H;
        const curAspect = cw / ch;
        let vw = cw;
        let vh = ch;
        let vx = 0;
        let vy = 0;
        if (curAspect > targetAspect) {
          vh = ch;
          vw = ch * targetAspect;
          vx = (cw - vw) / 2;
        } else {
          vw = cw;
          vh = cw / targetAspect;
          vy = (ch - vh) / 2;
        }
        viewRectRef.current = { vx, vy, vw, vh, cw, ch };

        ctx.save();
        ctx.translate(vx, vy);
        ctx.scale(vw / LOGICAL_W, vh / LOGICAL_H);

        // 2. Full-bleed 16:9 studio artwork
        const roomImg = getImage(theme.assetUrl);
        if (roomImg) {
          ctx.drawImage(roomImg, 0, 0, LOGICAL_W, LOGICAL_H);
        }

        // 2b. Ultra-lightweight clipped snow animation outside the window glass (zero allocations)
        if (theme.snowWindowPoly && theme.snowWindowPoly.length >= 3) {
          const poly = theme.snowWindowPoly;
          const reducedMotion =
            typeof window !== 'undefined' &&
            Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
          const t = options.animateLive && !reducedMotion ? animSecRef.current : 0;

          let minX = Infinity;
          let maxX = -Infinity;
          let minY = Infinity;
          let maxY = -Infinity;
          ctx.save();
          ctx.beginPath();
          for (let i = 0; i < poly.length; i += 1) {
            const px = poly[i][0] * LOGICAL_W;
            const py = poly[i][1] * LOGICAL_H;
            if (px < minX) minX = px;
            if (px > maxX) maxX = px;
            if (py < minY) minY = py;
            if (py > maxY) maxY = py;
            if (i === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          ctx.closePath();
          ctx.clip();

          const spanX = Math.max(1, maxX - minX);
          const spanY = Math.max(1, maxY - minY);
          for (let i = 0; i < 26; i += 1) {
            const baseX = (i * 0.61803398875) % 1;
            const baseY = (i * 0.38196601125 + 0.13) % 1;
            const speed = 0.032 + (i % 7) * 0.006;
            const sway = Math.sin(t * 0.85 + i * 1.7) * 0.024;
            const u = (((baseX + sway + t * 0.007) % 1) + 1) % 1;
            const v = (((baseY + t * speed) % 1) + 1) % 1;
            const radius = 1.4 + (i % 4) * 0.6;
            const alpha = 0.38 + (i % 5) * 0.1;
            ctx.fillStyle = `rgba(235, 245, 255, ${alpha.toFixed(2)})`;
            ctx.beginPath();
            ctx.arc(minX + u * spanX, minY + v * spanY, radius, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.restore();
        }

        // 3. Soft click-target floor ripples
        if (options.animateLive && ripplesRef.current.length > 0) {
          for (const r of ripplesRef.current) {
            const p = Math.min(1, (options.nowEpoch - r.createdAtMs) / 560);
            ctx.save();
            ctx.strokeStyle = `rgba(30, 215, 96, ${(1 - p) * 0.58})`;
            ctx.lineWidth = 2.5;
            ctx.beginPath();
            ctx.ellipse(
              r.x * LOGICAL_W,
              r.y * LOGICAL_H,
              14 + p * 38,
              7 + p * 18,
              0,
              0,
              Math.PI * 2,
            );
            ctx.stroke();
            ctx.restore();
          }
        }

        // 4. Subtle floor placement guide ONLY while dragging in Decorate Mode
        if (options.showEditorGuides && dragging) {
          const leftY = (theme.floorCornerY + 0.44 * theme.wallSlope + 0.025) * LOGICAL_H;
          const centerY = (theme.floorCornerY + 0.025) * LOGICAL_H;
          const rightY = (theme.floorCornerY + 0.44 * theme.wallSlope + 0.025) * LOGICAL_H;
          ctx.save();
          ctx.strokeStyle = 'rgba(30, 215, 96, 0.45)';
          ctx.fillStyle = 'rgba(30, 215, 96, 0.07)';
          ctx.lineWidth = 2.5;
          ctx.setLineDash([12, 8]);
          ctx.beginPath();
          ctx.moveTo(0.06 * LOGICAL_W, leftY);
          ctx.lineTo(0.5 * LOGICAL_W, centerY);
          ctx.lineTo(0.94 * LOGICAL_W, rightY);
          ctx.lineTo(0.94 * LOGICAL_W, 0.96 * LOGICAL_H);
          ctx.lineTo(0.06 * LOGICAL_W, 0.96 * LOGICAL_H);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
          ctx.restore();
        }

        // 5. Right-wall signboard — YouTube/SoundCloud link frame or room-name text
        const sign = theme.signAnchor;
        const signLink = parseSignLink(room.sign_link);
        if (signLink) {
          const halfW = sign.innerW / 2;
          const halfH = sign.innerH / 2;
          ctx.save();
          ctx.translate(sign.x * LOGICAL_W, sign.y * LOGICAL_H);
          ctx.transform(1, sign.skewY, 0, 1, 0, 0);
          ctx.beginPath();
          ctx.rect(-halfW, -halfH, sign.innerW, sign.innerH);
          ctx.clip();

          if (signLink.kind === 'youtube') {
            const thumbUrl = signLink.youtubeId
              ? `https://i.ytimg.com/vi/${signLink.youtubeId}/mqdefault.jpg`
              : null;
            // Draw live YouTube thumbnails without CORS (i.ytimg.com omits ACAO headers);
            // fall back to the vector YouTube badge during PNG export to avoid canvas taint.
            const thumbImg =
              !options.forExport && thumbUrl && !isImageFailed(thumbUrl)
                ? getImage(thumbUrl)
                : null;
            if (thumbImg) {
              ctx.fillStyle = '#000000';
              ctx.fillRect(-halfW, -halfH, sign.innerW, sign.innerH);
              const imgAspect = thumbImg.naturalWidth / Math.max(1, thumbImg.naturalHeight);
              const boxAspect = sign.innerW / Math.max(1, sign.innerH);
              let dw = sign.innerW;
              let dh = sign.innerH;
              if (imgAspect > boxAspect) {
                dh = sign.innerH;
                dw = dh * imgAspect;
              } else {
                dw = sign.innerW;
                dh = dw / imgAspect;
              }
              ctx.drawImage(thumbImg, -dw / 2, -dh / 2, dw, dh);
              // Small ▶ badge at bottom-right
              const bw = 34;
              const bh = 24;
              const bx = halfW - bw - 8;
              const by = halfH - bh - 8;
              ctx.save();
              ctx.shadowColor = 'rgba(0,0,0,0.55)';
              ctx.shadowBlur = 6;
              ctx.fillStyle = '#ff0033';
              ctx.beginPath();
              ctx.roundRect(bx, by, bw, bh, 6);
              ctx.fill();
              ctx.restore();
              ctx.fillStyle = '#ffffff';
              ctx.beginPath();
              ctx.moveTo(bx + 13, by + 6.5);
              ctx.lineTo(bx + 13, by + bh - 6.5);
              ctx.lineTo(bx + 24, by + bh / 2);
              ctx.closePath();
              ctx.fill();
            } else {
              // Clean YouTube fallback card (channel/@handle/playlist or thumbnail loading/failed)
              ctx.fillStyle = '#14161a';
              ctx.fillRect(-halfW, -halfH, sign.innerW, sign.innerH);
              const bw = 40;
              const bh = 28;
              const totalLabelW = bw + 10 + 78;
              const startX = -totalLabelW / 2;
              ctx.fillStyle = '#ff0033';
              ctx.beginPath();
              ctx.roundRect(startX, -bh / 2, bw, bh, 7);
              ctx.fill();
              ctx.fillStyle = '#ffffff';
              ctx.beginPath();
              ctx.moveTo(startX + 15, -7);
              ctx.lineTo(startX + 15, 7);
              ctx.lineTo(startX + 28, 0);
              ctx.closePath();
              ctx.fill();
              ctx.fillStyle = '#f4f4f5';
              ctx.font = '700 18px system-ui, -apple-system, sans-serif';
              ctx.textAlign = 'left';
              ctx.textBaseline = 'middle';
              ctx.fillText('YouTube', startX + bw + 10, 1);
            }
          } else {
            // SoundCloud orange gradient card with subtle waveform bars
            const grad = ctx.createLinearGradient(-halfW, -halfH, halfW, halfH);
            grad.addColorStop(0, '#ff8800');
            grad.addColorStop(1, '#ff3300');
            ctx.fillStyle = grad;
            ctx.fillRect(-halfW, -halfH, sign.innerW, sign.innerH);

            const heights = [12, 22, 34, 18, 40, 28, 44, 24, 30, 16];
            ctx.fillStyle = 'rgba(255,255,255,0.85)';
            const barW = 4;
            const gap = 3;
            const waveStartX = -halfW + 14;
            for (let i = 0; i < heights.length; i += 1) {
              const h = heights[i];
              ctx.beginPath();
              ctx.roundRect(waveStartX + i * (barW + gap), -h / 2 + 2, barW, h, 2);
              ctx.fill();
            }

            const label = 'SoundCloud ▶';
            const rightAvail = sign.innerW - (waveStartX + heights.length * (barW + gap) + halfW) - 18;
            let fs = 17;
            ctx.font = `800 ${fs}px system-ui, -apple-system, sans-serif`;
            const tw = ctx.measureText(label).width;
            if (tw > rightAvail) {
              fs = Math.max(11, fs * (rightAvail / Math.max(1, tw)));
              ctx.font = `800 ${fs}px system-ui, -apple-system, sans-serif`;
            }
            ctx.fillStyle = '#ffffff';
            ctx.textAlign = 'right';
            ctx.textBaseline = 'middle';
            ctx.fillText(label, halfW - 12, 1);
          }
          ctx.restore();
        } else {
          const cleanTitle = (room.room_name || 'MY STUDIO').trim().slice(0, 24);
          if (cleanTitle) {
            ctx.save();
            ctx.translate(sign.x * LOGICAL_W, sign.y * LOGICAL_H);
            ctx.transform(1, sign.skewY, 0, 1, 0, 0);
            ctx.beginPath();
            ctx.rect(-sign.innerW / 2, -sign.innerH / 2, sign.innerW, sign.innerH);
            ctx.clip();

            const maxTextW = sign.innerW - 18;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.shadowColor = theme.signGlowColor;
            ctx.shadowBlur = 12;
            ctx.fillStyle = theme.signTextColor;

            let fontSize = 24;
            ctx.font = `800 ${fontSize}px system-ui, -apple-system, sans-serif`;
            const singleW = ctx.measureText(cleanTitle).width;

            if (singleW <= maxTextW) {
              ctx.fillText(cleanTitle, 0, 0);
            } else {
              const pair = splitTwoLinesBalanced(cleanTitle);
              if (pair) {
                const [line1, line2] = pair;
                fontSize = 19;
                ctx.font = `800 ${fontSize}px system-ui, -apple-system, sans-serif`;
                const widest = Math.max(
                  ctx.measureText(line1).width,
                  ctx.measureText(line2).width,
                );
                const finalSize =
                  widest > maxTextW ? Math.max(11, fontSize * (maxTextW / widest)) : fontSize;
                ctx.font = `800 ${finalSize}px system-ui, -apple-system, sans-serif`;
                const lineGap = Math.max(14, finalSize * 1.18);
                ctx.fillText(line1, 0, -lineGap * 0.5);
                ctx.fillText(line2, 0, lineGap * 0.5);
              } else {
                const finalSize = Math.max(11, fontSize * (maxTextW / singleW));
                ctx.font = `800 ${finalSize}px system-ui, -apple-system, sans-serif`;
                ctx.fillText(cleanTitle, 0, 0);
              }
            }
            ctx.restore();
          }
        }

        const hitBoxes: DrawHitBox[] = [];

        // 6. Free-draggable Wall Album Cover Frames (left & right walls, perspective-aware!)
        for (const frame of room.wall_frames || []) {
          const defaultAnchor = theme.wallFrameAnchors[frame.slot] ?? theme.wallFrameAnchors[0];
          const fx = frame.x ?? defaultAnchor.x;
          const fy = frame.y ?? defaultAnchor.y;
          const size = defaultAnchor.size * (frame.scale ?? 1);
          const half = size / 2;
          const skewY = fx < 0.5 ? -sign.skewY : sign.skewY;
          const coverImg = getImage(frame.coverDataUrl);
          const px = fx * LOGICAL_W;
          const py = fy * LOGICAL_H;

          ctx.save();
          ctx.translate(px, py);
          ctx.transform(1, skewY, 0, 1, 0, 0);
          ctx.fillStyle = 'rgba(0,0,0,0.34)';
          ctx.fillRect(-half + 4, -half + 6, size, size);
          ctx.fillStyle = '#2d1e15';
          ctx.fillRect(-half - 5, -half - 5, size + 10, size + 10);
          if (coverImg) {
            ctx.drawImage(coverImg, -half, -half, size, size);
          } else {
            ctx.fillStyle = '#1d2420';
            ctx.fillRect(-half, -half, size, size);
            ctx.fillStyle = '#4ade80';
            ctx.font = '700 12px system-ui, sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(frame.title.slice(0, 6) || 'ALBUM', 0, 0);
          }
          ctx.strokeStyle = 'rgba(255,255,255,0.16)';
          ctx.lineWidth = 1.5;
          ctx.strokeRect(-half, -half, size, size);
          ctx.restore();

          if (options.showEditorGuides) {
            const frameUid = `frame_${frame.slot}`;
            const hitX0 = px - half - 6;
            const hitY0 = py - half - 6 - Math.abs(skewY) * half * 0.5;
            const hitW = size + 12;
            const hitH = size + 12 + Math.abs(skewY) * half;
            hitBoxes.push({
              uid: frameUid,
              layer: 'wall',
              x0: hitX0,
              y0: hitY0,
              x1: hitX0 + hitW,
              y1: hitY0 + hitH,
            });
            if (selectedUid === frameUid) {
              drawSelectionBrackets(ctx, hitX0, hitY0, hitW, hitH);
            }
          }
        }

        // 7. Pre-pass: compute item sprite dimensions, floor collision footprints, and stack surfaces
        const placedList = room.placed_items || [];
        const sizeByUid = new Map<string, { drawW: number; drawH: number; img: HTMLImageElement | null }>();
        const placedByUid = new Map(placedList.map((it) => [it.uid, it]));
        const footprints: FloorFootprint[] = [];
        const surfaces: StudioSurfaceRect[] = [];
        const surfaceByUid = new Map<string, StudioSurfaceRect>();
        const visualBase = new Map<string, { x: number; y: number }>();

        for (const it of placedList) {
          const meta = ITEM_BY_ID[it.itemId];
          if (!meta) continue;
          const img = getImage(meta.assetUrl);
          const maxDim = meta.basePx * it.scale;
          let drawW = maxDim;
          let drawH = maxDim;
          if (img) {
            const aspect = img.naturalWidth / img.naturalHeight;
            if (aspect >= 1) {
              drawW = maxDim;
              drawH = maxDim / aspect;
            } else {
              drawH = maxDim;
              drawW = maxDim * aspect;
            }
          }
          sizeByUid.set(it.uid, { drawW, drawH, img });

          const parentCandidate = it.parentUid ? placedByUid.get(it.parentUid) : undefined;
          const parentMeta = parentCandidate ? ITEM_BY_ID[parentCandidate.itemId] : undefined;
          const isValidChild =
            Boolean(parentCandidate) &&
            parentCandidate!.uid !== it.uid &&
            Boolean(parentMeta?.surface) &&
            !parentCandidate!.parentUid &&
            Boolean(meta.stackable);

          if (meta.layer === 'floor' && !isValidChild) {
            const px = it.x * LOGICAL_W;
            const py = it.y * LOGICAL_H;
            const depth = Math.max(14, Math.min(70, drawH * 0.26));
            footprints.push({
              cx: px / LOGICAL_W,
              cy: (py - depth * 0.5) / LOGICAL_H,
              rx: (drawW * 0.42 + 16) / LOGICAL_W,
              ry: (depth * 0.5 + 7) / LOGICAL_H,
            });
            if (meta.surface) {
              const topPx = py - drawH + 8;
              const seatPx = topPx + meta.surface.seatY * drawH;
              const halfWPx = meta.surface.halfW * drawW;
              const rect: StudioSurfaceRect = {
                uid: it.uid,
                x0: (px - halfWPx) / LOGICAL_W,
                x1: (px + halfWPx) / LOGICAL_W,
                seatY: seatPx / LOGICAL_H,
                parentY: it.y,
                cxPx: px,
                seatPx,
                halfWPx,
              };
              surfaces.push(rect);
              surfaceByUid.set(it.uid, rect);
            }
          }
        }

        for (const it of placedList) {
          const surface = it.parentUid ? surfaceByUid.get(it.parentUid) : undefined;
          const meta = ITEM_BY_ID[it.itemId];
          if (surface && meta?.stackable) {
            visualBase.set(it.uid, { x: it.x, y: surface.seatY });
          } else {
            visualBase.set(it.uid, { x: it.x, y: it.y });
          }
        }

        footprintsRef.current = footprints;
        surfacesRef.current = surfaces;
        visualBaseRef.current = visualBase;

        // Painter-sorted sprites (rugs -> wall decor -> floor props & KKIRI)
        const live = kkiriLiveRef.current;
        const rawKkiriPos =
          options.animateLive || options.useLiveKkiriPos
            ? {
                x: live.x,
                y: live.y,
                scale: room.kkiri_pos.scale,
                flipX: live.flipX,
              }
            : room.kkiri_pos;
        const clampedKkiri = clampToIsometricFloor(
          rawKkiriPos.x,
          rawKkiriPos.y,
          room.room_theme,
        );
        const effectiveKkiriPos = {
          ...rawKkiriPos,
          x: clampedKkiri.x,
          y: clampedKkiri.y,
        };

        const drawables: StudioDrawableEntry[] = sortStudioDrawables(
          placedList,
          room.kkiri_id,
          effectiveKkiriPos,
        );
        const walkSheet =
          room.kkiri_id === 'kkiri_classic' && options.animateLive
            ? getImage(WALK_SHEET_URL)
            : null;

        for (const d of drawables) {
          const px = d.x * LOGICAL_W;
          const stackedSurface =
            d.kind === 'item' && d.parentUid ? surfaceByUid.get(d.parentUid) : undefined;
          const isStacked = Boolean(stackedSurface);
          const py = stackedSurface ? stackedSurface.seatPx : d.y * LOGICAL_H;

          // 16-frame 4-direction animated walking + vibing for classic KKIRI
          if (d.kind === 'kkiri' && walkSheet) {
            const drawSize = 122 * d.scale;
            const { row, flipX } = resolveWalkSpriteRowAndFlip(
              live.facingDx,
              live.facingDy,
              live.moving,
            );
            const vibeCycle = [0, 1, 2, 1];
            const col = live.moving
              ? Math.floor(live.stride) % 4
              : vibeCycle[Math.floor(animSecRef.current * 3.4) % vibeCycle.length];
            const hopY = live.moving
              ? Math.abs(Math.sin(live.stride * Math.PI * 0.5)) * 4.5
              : 0;

            const fw = walkSheet.width / 4;
            const fh = walkSheet.height / 4;
            const y0 = py - drawSize + 10;

            drawSoftRadialShadow(
              ctx,
              px,
              py - 3,
              drawSize * 0.28 * (1 - hopY * 0.02),
              Math.max(8, drawSize * 0.095 * (1 - hopY * 0.02)),
              0.38,
            );

            ctx.save();
            ctx.translate(px, y0 + drawSize / 2 - hopY);
            if (flipX) ctx.scale(-1, 1);
            ctx.drawImage(
              walkSheet,
              col * fw,
              row * fh,
              fw,
              fh,
              -drawSize / 2,
              -drawSize / 2,
              drawSize,
              drawSize,
            );
            ctx.restore();
            continue;
          }

          let img: HTMLImageElement | null = null;
          let drawW = 114 * d.scale;
          let drawH = 114 * d.scale;
          if (d.kind === 'kkiri') {
            img = getImage(KKIRI_BY_ID[d.itemId]?.assetUrl);
            const maxDim = 114 * d.scale;
            drawW = maxDim;
            drawH = maxDim;
            if (img) {
              const aspect = img.naturalWidth / img.naturalHeight;
              if (aspect >= 1) {
                drawW = maxDim;
                drawH = maxDim / aspect;
              } else {
                drawH = maxDim;
                drawW = maxDim * aspect;
              }
            }
          } else {
            const cachedSize = sizeByUid.get(d.uid);
            if (cachedSize) {
              img = cachedSize.img;
              drawW = cachedSize.drawW;
              drawH = cachedSize.drawH;
            }
          }

          const x0 = px - drawW / 2;
          const y0 = d.layer === 'floor' ? py - drawH + 8 : py - drawH / 2;
          const x1 = x0 + drawW;
          const y1 = y0 + drawH;

          // Smooth waddle animation for styled collectible KKIRI editions in View Mode
          let hopY = 0;
          let waddleRad = 0;
          if (d.kind === 'kkiri' && options.animateLive) {
            if (live.moving) {
              hopY = Math.abs(Math.sin(live.stride * 2.2)) * 6;
              waddleRad = Math.sin(live.stride * 2.2) * 0.08;
            } else {
              hopY = Math.sin(animSecRef.current * 2.4) * 1.8;
            }
          }

          // Grounded soft radial ambient-occlusion shadow (compact when stacked on a surface)
          if (d.layer === 'floor') {
            if (d.kind === 'kkiri') {
              const shadowScale = 1 - hopY * 0.025;
              drawSoftRadialShadow(
                ctx,
                px,
                py - 3,
                drawW * 0.34 * shadowScale,
                Math.max(8, drawW * 0.115 * shadowScale),
                0.38,
              );
            } else if (isStacked) {
              drawSoftRadialShadow(
                ctx,
                px,
                py - 2,
                drawW * 0.32,
                Math.max(5, drawH * 0.07),
                0.26,
              );
            } else {
              drawSoftRadialShadow(
                ctx,
                px,
                py - drawH * 0.14,
                drawW * 0.44,
                Math.max(10, drawH * 0.16),
                0.34,
              );
            }
          }

          if (img) {
            ctx.save();
            ctx.translate(px, y0 + drawH / 2 - hopY);
            if (waddleRad !== 0) ctx.rotate(waddleRad);
            if (d.rotation) ctx.rotate((d.rotation * Math.PI) / 180);
            if (d.flipX || d.flipY) ctx.scale(d.flipX ? -1 : 1, d.flipY ? -1 : 1);
            // Tight contact drop-shadow hugging every leg/edge of floor furniture
            if (d.layer === 'floor' && d.kind === 'item') {
              ctx.shadowColor = 'rgba(8, 5, 3, 0.44)';
              ctx.shadowBlur = isStacked ? 6 : 10;
              ctx.shadowOffsetX = 0;
              ctx.shadowOffsetY = isStacked ? 3 : 5;
            } else if (d.layer === 'wall') {
              ctx.shadowColor = 'rgba(8, 5, 3, 0.34)';
              ctx.shadowBlur = 8;
              ctx.shadowOffsetX = 2;
              ctx.shadowOffsetY = 4;
            }
            ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
            ctx.restore();
          }

          if (options.showEditorGuides) {
            hitBoxes.push({ uid: d.uid, layer: d.layer, x0, y0, x1, y1 });
            if (selectedUid && d.uid === selectedUid) {
              drawSelectionBrackets(ctx, x0, y0, drawW, drawH);
            }
          }
        }

        // Highlight target surface while dragging a stackable prop over it
        if (options.showEditorGuides && dragging && hoverSurfaceUidRef.current) {
          const hovered = surfaceByUid.get(hoverSurfaceUidRef.current);
          if (hovered) {
            ctx.save();
            ctx.fillStyle = 'rgba(30, 215, 96, 0.12)';
            ctx.strokeStyle = 'rgba(30, 215, 96, 0.85)';
            ctx.lineWidth = 2;
            ctx.setLineDash([8, 6]);
            ctx.beginPath();
            ctx.ellipse(hovered.cxPx, hovered.seatPx, hovered.halfWPx, 10, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
            ctx.restore();
          }
        }

        // 8. Soft floating musical notes above KKIRI
        if (options.animateLive && notesRef.current.length > 0) {
          for (const n of notesRef.current) {
            const p = (options.nowEpoch - n.createdAtMs) / n.lifeMs;
            ctx.save();
            ctx.globalAlpha = Math.max(0, (1 - p) * 0.85);
            ctx.fillStyle = '#4ade80';
            ctx.font = '700 20px system-ui, sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(n.glyph, n.x * LOGICAL_W, n.y * LOGICAL_H);
            ctx.restore();
          }
        }

        if (options.showEditorGuides) {
          hitBoxesRef.current = hitBoxes;
        }

        // 9. Subtle global mood lighting wash
        if (mood.id !== 'warm') {
          ctx.save();
          ctx.globalCompositeOperation = mood.overlayComposite;
          ctx.fillStyle = mood.overlayColor;
          ctx.fillRect(0, 0, LOGICAL_W, LOGICAL_H);
          ctx.restore();
        }

        ctx.restore();
      },
      [room, dragging, selectedUid, getImage, isImageFailed],
    );

    const redraw = useCallback(() => {
      const container = containerRef.current;
      const canvas = canvasRef.current;
      if (!container || !canvas) return;
      const rect = container.getBoundingClientRect();
      const cw = Math.max(staticPreview ? 120 : 260, Math.round(rect.width));
      const ch = Math.max(staticPreview ? 68 : 180, Math.round(rect.height));
      const dpr = Math.min(window.devicePixelRatio || 1, 2);

      if (canvas.width !== Math.round(cw * dpr) || canvas.height !== Math.round(ch * dpr)) {
        canvas.width = Math.round(cw * dpr);
        canvas.height = Math.round(ch * dpr);
      }
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      drawSceneToContext(ctx, cw, ch, {
        showEditorGuides: editable,
        animateLive: !editable && !staticPreview,
        nowEpoch: Date.now(),
      });
    }, [drawSceneToContext, editable, staticPreview]);

    useEffect(() => {
      redraw();
    }, [redraw, assetVersion]);

    // Lightweight RAF loop ONLY in interactive View Mode
    useEffect(() => {
      if (editable || staticPreview) return undefined;
      let rafId = 0;
      let lastPerf = performance.now();
      let stopped = false;

      const tick = (nowPerf: number) => {
        if (stopped) return;
        const dt = Math.min(0.05, Math.max(0.001, (nowPerf - lastPerf) / 1000));
        lastPerf = nowPerf;
        animSecRef.current += dt;
        const nowEpoch = Date.now();

        const live = kkiriLiveRef.current;
        const fps = footprintsRef.current;
        if (room.kkiri_id !== 'none') {
          // If KKIRI ended up inside furniture (e.g. a prop was moved onto it), push out smoothly
          if (isInsideFootprints(live.x, live.y, fps)) {
            const safe = pushOutOfFootprints(live.x, live.y, fps, room.room_theme);
            live.x = safe.x;
            live.y = safe.y;
            live.targetX = safe.x;
            live.targetY = safe.y;
          }

          let kx = 0;
          let ky = 0;
          const keys = keysDownRef.current;
          if (keys.has('a') || keys.has('arrowleft')) kx -= 1;
          if (keys.has('d') || keys.has('arrowright')) kx += 1;
          if (keys.has('w') || keys.has('arrowup')) ky -= 1;
          if (keys.has('s') || keys.has('arrowdown')) ky += 1;

          if (kx !== 0 || ky !== 0) {
            const len = Math.hypot(kx, ky);
            const speed = 0.22;
            const nx = live.x + (kx / len) * speed * dt;
            const ny = live.y + (ky / len) * speed * dt;
            const clamped = clampToIsometricFloor(nx, ny, room.room_theme);
            const resolved = resolveKkiriStep(live.x, live.y, clamped.x, clamped.y, fps);
            const moved = Math.hypot(resolved.x - live.x, resolved.y - live.y) > 1e-5;
            live.x = resolved.x;
            live.y = resolved.y;
            live.targetX = resolved.x;
            live.targetY = resolved.y;
            live.facingDx = kx / len;
            live.facingDy = ky / len;
            if (moved) live.stride += speed * dt * 20;
            live.moving = moved;
            if (Math.abs(kx) > 0.01) {
              live.flipX = kx < 0;
            }
            live.nextWanderAtMs = nowEpoch + 6500;
          } else {
            if (nowEpoch >= live.nextWanderAtMs) {
              const dest = pickWanderPoint(room.room_theme, fps);
              live.targetX = dest.x;
              live.targetY = dest.y;
              live.nextWanderAtMs = nowEpoch + 5200 + Math.random() * 3600;
            }

            const dx = live.targetX - live.x;
            const dy = live.targetY - live.y;
            const dist = Math.hypot(dx, dy);
            if (dist > 0.003) {
              const speed = 0.14;
              const step = Math.min(dist, speed * dt);
              const nextX = live.x + (dx / dist) * step;
              const nextY = live.y + (dy / dist) * step;
              const resolved = resolveKkiriStep(live.x, live.y, nextX, nextY, fps);
              if (resolved.blocked) {
                live.targetX = live.x;
                live.targetY = live.y;
                live.moving = false;
                live.nextWanderAtMs = nowEpoch + 900;
              } else {
                live.x = resolved.x;
                live.y = resolved.y;
                live.facingDx = dx / dist;
                live.facingDy = dy / dist;
                live.stride += step * 20;
                live.moving = true;
                if (Math.abs(dx) > 0.002) {
                  live.flipX = dx < 0;
                }
              }
            } else {
              live.x = live.targetX;
              live.y = live.targetY;
              live.moving = false;
            }
          }

          live.noteTimer -= dt;
          if (live.noteTimer <= 0) {
            live.noteTimer = 4.6 + Math.random() * 2.4;
            notesRef.current.push({
              x: live.x + (Math.random() - 0.5) * 0.04,
              y: live.y - 0.135,
              vy: -0.036,
              createdAtMs: nowEpoch,
              lifeMs: 1700,
              glyph: Math.random() < 0.55 ? '♪' : '♫',
            });
          }
        }

        ripplesRef.current = ripplesRef.current.filter((r) => nowEpoch - r.createdAtMs < 560);
        notesRef.current = notesRef.current.filter((n) => nowEpoch - n.createdAtMs < n.lifeMs);
        for (const n of notesRef.current) {
          n.y += n.vy * dt;
        }

        redraw();
        rafId = window.requestAnimationFrame(tick);
      };

      const start = () => {
        if (!stopped && !document.hidden) {
          lastPerf = performance.now();
          rafId = window.requestAnimationFrame(tick);
        }
      };

      const onVisibility = () => {
        if (document.hidden) {
          window.cancelAnimationFrame(rafId);
        } else {
          start();
        }
      };

      document.addEventListener('visibilitychange', onVisibility);
      start();

      return () => {
        stopped = true;
        window.cancelAnimationFrame(rafId);
        document.removeEventListener('visibilitychange', onVisibility);
      };
    }, [editable, staticPreview, room.kkiri_id, room.room_theme, redraw]);

    useEffect(() => {
      const container = containerRef.current;
      if (!container) return undefined;
      const ro = new ResizeObserver(() => redraw());
      ro.observe(container);
      return () => ro.disconnect();
    }, [redraw]);

    useImperativeHandle(
      ref,
      () => ({
        exportSnapshotDataUrl: () => {
          const off = document.createElement('canvas');
          off.width = LOGICAL_W;
          off.height = LOGICAL_H;
          const ctx = off.getContext('2d');
          if (!ctx) return null;
          drawSceneToContext(ctx, LOGICAL_W, LOGICAL_H, {
            showEditorGuides: false,
            animateLive: false,
            useLiveKkiriPos: true,
            forExport: true,
            nowEpoch: Date.now(),
          });
          try {
            return off.toDataURL('image/png');
          } catch {
            return null;
          }
        },
        getLiveKkiriPos: () => {
          const live = kkiriLiveRef.current;
          const safe = pushOutOfFootprints(
            live.x,
            live.y,
            footprintsRef.current,
            room.room_theme,
          );
          return { x: safe.x, y: safe.y, flipX: live.flipX };
        },
      }),
      [drawSceneToContext, room.room_theme],
    );

    const clientToLogical = (clientX: number, clientY: number) => {
      const canvas = canvasRef.current;
      if (!canvas) return null;
      const rect = canvas.getBoundingClientRect();
      const { vx, vy, vw, vh } = viewRectRef.current;
      const lx = ((clientX - rect.left - vx) / vw) * LOGICAL_W;
      const ly = ((clientY - rect.top - vy) / vh) * LOGICAL_H;
      return { lx, ly, nx: lx / LOGICAL_W, ny: ly / LOGICAL_H };
    };

    const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
      if (e.button !== 0) return;
      const pt = clientToLogical(e.clientX, e.clientY);
      if (!pt) return;

      if (!editable) {
        const signLink = parseSignLink(room.sign_link);
        if (signLink && onOpenSignLink) {
          const theme = ROOM_THEME_BY_ID[room.room_theme] ?? ROOM_THEME_BY_ID.room_neon;
          const sign = theme.signAnchor;
          const lx0 = pt.lx - sign.x * LOGICAL_W;
          const ly0 = pt.ly - sign.y * LOGICAL_H - sign.skewY * lx0;
          if (Math.abs(lx0) <= sign.innerW / 2 && Math.abs(ly0) <= sign.innerH / 2) {
            onOpenSignLink(signLink);
            return;
          }
        }
        if (room.kkiri_id !== 'none') {
          const dest = pushOutOfFootprints(pt.nx, pt.ny, footprintsRef.current, room.room_theme);
          kkiriLiveRef.current.targetX = dest.x;
          kkiriLiveRef.current.targetY = dest.y;
          kkiriLiveRef.current.nextWanderAtMs = Date.now() + 7000;
          ripplesRef.current.push({ x: dest.x, y: dest.y, createdAtMs: Date.now() });
        }
        return;
      }

      const boxes = hitBoxesRef.current;
      for (let i = boxes.length - 1; i >= 0; i -= 1) {
        const b = boxes[i];
        if (pt.lx >= b.x0 && pt.lx <= b.x1 && pt.ly >= b.y0 && pt.ly <= b.y1) {
          onSelectUid?.(b.uid);
          const theme = ROOM_THEME_BY_ID[room.room_theme] ?? ROOM_THEME_BY_ID.room_neon;
          let itemCenter: { x: number; y: number } | undefined;
          if (b.uid === 'kkiri') {
            itemCenter = { x: room.kkiri_pos.x, y: room.kkiri_pos.y };
          } else if (b.uid.startsWith('frame_')) {
            const slot = Number(b.uid.replace('frame_', ''));
            const f = room.wall_frames.find((fr) => fr.slot === slot);
            const anchor = theme.wallFrameAnchors[slot] ?? theme.wallFrameAnchors[0];
            if (f) {
              itemCenter = { x: f.x ?? anchor.x, y: f.y ?? anchor.y };
            }
          } else {
            itemCenter =
              visualBaseRef.current.get(b.uid) ??
              room.placed_items.find((it) => it.uid === b.uid);
          }

          if (itemCenter) {
            dragStateRef.current = {
              uid: b.uid,
              layer: b.layer,
              offsetX: pt.nx - itemCenter.x,
              offsetY: pt.ny - itemCenter.y,
            };
            updateDragging(true);
            e.currentTarget.setPointerCapture(e.pointerId);
          }
          return;
        }
      }
      onSelectUid?.(null);
    };

    const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
      const drag = dragStateRef.current;
      if (!editable || !drag || !onMoveItem) return;
      const pt = clientToLogical(e.clientX, e.clientY);
      if (!pt) return;
      const rawX = pt.nx - drag.offsetX;
      const rawY = pt.ny - drag.offsetY;

      if (drag.uid !== 'kkiri' && !drag.uid.startsWith('frame_')) {
        const draggedItem = room.placed_items.find((it) => it.uid === drag.uid);
        const draggedMeta = draggedItem ? ITEM_BY_ID[draggedItem.itemId] : undefined;
        if (draggedMeta?.stackable) {
          const hitSurface = surfacesRef.current.find(
            (s) =>
              s.uid !== drag.uid &&
              rawX >= s.x0 &&
              rawX <= s.x1 &&
              rawY >= s.seatY - 0.07 &&
              rawY <= s.seatY + 0.05,
          );
          if (hitSurface) {
            hoverSurfaceUidRef.current = hitSurface.uid;
            const snappedX = Math.max(hitSurface.x0, Math.min(hitSurface.x1, rawX));
            onMoveItem(drag.uid, snappedX, hitSurface.parentY, hitSurface.uid);
            return;
          }
          hoverSurfaceUidRef.current = null;
          const clamped = clampToIsometricFloor(rawX, rawY, room.room_theme);
          onMoveItem(drag.uid, clamped.x, clamped.y, null);
          return;
        }
      }

      hoverSurfaceUidRef.current = null;
      const clamped =
        drag.layer === 'wall'
          ? clampToRightWall(rawX, rawY, room.room_theme)
          : clampToIsometricFloor(rawX, rawY, room.room_theme);
      onMoveItem(drag.uid, clamped.x, clamped.y);
    };

    const onPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
      const drag = dragStateRef.current;
      if (drag) {
        dragStateRef.current = null;
        hoverSurfaceUidRef.current = null;
        if (drag.uid === 'kkiri' && onMoveItem) {
          const fps = footprintsRef.current;
          if (isInsideFootprints(room.kkiri_pos.x, room.kkiri_pos.y, fps)) {
            const safe = pushOutOfFootprints(
              room.kkiri_pos.x,
              room.kkiri_pos.y,
              fps,
              room.room_theme,
            );
            onMoveItem('kkiri', safe.x, safe.y);
          }
        }
        updateDragging(false);
        redraw();
        try {
          e.currentTarget.releasePointerCapture(e.pointerId);
        } catch {
          // ignore
        }
      }
    };

    return (
      <div
        ref={containerRef}
        className={`relative aspect-[16/9] w-full overflow-hidden rounded-2xl border border-white/[0.08] shadow-[0_18px_52px_rgba(0,0,0,0.45)] ${className}`}
      >
        <canvas
          ref={canvasRef}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          className={`h-full w-full touch-none select-none ${
            editable
              ? dragging
                ? 'cursor-grabbing'
                : 'cursor-grab'
              : room.kkiri_id !== 'none'
                ? 'cursor-pointer'
                : 'cursor-default'
          }`}
        />
      </div>
    );
  },
);
