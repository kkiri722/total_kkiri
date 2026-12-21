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
  resolveWalkSpriteRowAndFlip,
  sortStudioDrawables,
  type RoomThemeId,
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
  selectedUid?: string | null;
  onSelectUid?: (uid: string | null) => void;
  onMoveItem?: (uid: string, x: number, y: number) => void;
  onDraggingChange?: (dragging: boolean) => void;
  className?: string;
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

function pickWanderPoint(roomTheme: RoomThemeId): { x: number; y: number } {
  const rawX = 0.2 + Math.random() * 0.6;
  const rawY = 0.68 + Math.random() * 0.24;
  return clampToIsometricFloor(rawX, rawY, roomTheme);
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
      selectedUid = null,
      onSelectUid,
      onMoveItem,
      onDraggingChange,
      className = '',
    },
    ref,
  ) {
    const containerRef = useRef<HTMLDivElement | null>(null);
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const imgCacheRef = useRef<Map<string, HTMLImageElement>>(new Map());
    const hitBoxesRef = useRef<DrawHitBox[]>([]);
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

    const getImage = useCallback((url: string | null | undefined): HTMLImageElement | null => {
      if (!url) return null;
      const cache = imgCacheRef.current;
      const existing = cache.get(url);
      if (existing) {
        return existing.complete && existing.naturalWidth > 0 ? existing : null;
      }
      const img = new Image();
      img.decoding = 'async';
      img.onload = () => setAssetVersion((v) => v + 1);
      cache.set(url, img);
      img.src = url;
      return null;
    }, []);

    useEffect(() => {
      if (room.kkiri_id === 'kkiri_classic') {
        getImage(WALK_SHEET_URL);
      }
    }, [room.kkiri_id, getImage]);

    // WASD + Arrow keys listener ONLY in View Mode
    useEffect(() => {
      if (editable) {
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
    }, [editable]);

    const drawSceneToContext = useCallback(
      (
        ctx: CanvasRenderingContext2D,
        cw: number,
        ch: number,
        options: {
          showEditorGuides: boolean;
          animateLive: boolean;
          useLiveKkiriPos?: boolean;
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

        // 5. Right-wall signboard text — strictly clipped & auto-fitted
        const sign = theme.signAnchor;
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

        // 7. Painter-sorted sprites (rugs -> wall decor -> floor props & KKIRI)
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
          room.placed_items || [],
          room.kkiri_id,
          effectiveKkiriPos,
        );
        const walkSheet =
          room.kkiri_id === 'kkiri_classic' && options.animateLive
            ? getImage(WALK_SHEET_URL)
            : null;

        for (const d of drawables) {
          const px = d.x * LOGICAL_W;
          const py = d.y * LOGICAL_H;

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

          const url =
            d.kind === 'kkiri'
              ? KKIRI_BY_ID[d.itemId]?.assetUrl
              : ITEM_BY_ID[d.itemId]?.assetUrl;
          const img = getImage(url);
          const basePx = d.kind === 'kkiri' ? 114 : ITEM_BY_ID[d.itemId]?.basePx ?? 128;
          const maxDim = basePx * d.scale;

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

          // Grounded soft radial ambient-occlusion shadow (eliminates floating dark-oval look!)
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
              ctx.shadowBlur = 10;
              ctx.shadowOffsetX = 0;
              ctx.shadowOffsetY = 5;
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
      [room, dragging, selectedUid, getImage],
    );

    const redraw = useCallback(() => {
      const container = containerRef.current;
      const canvas = canvasRef.current;
      if (!container || !canvas) return;
      const rect = container.getBoundingClientRect();
      const cw = Math.max(260, Math.round(rect.width));
      const ch = Math.max(180, Math.round(rect.height));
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
        animateLive: !editable,
        nowEpoch: Date.now(),
      });
    }, [drawSceneToContext, editable]);

    useEffect(() => {
      redraw();
    }, [redraw, assetVersion]);

    // Lightweight RAF loop ONLY in View Mode (WASD + click-to-walk + cozy idle strolling)
    useEffect(() => {
      if (editable) return undefined;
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
        if (room.kkiri_id !== 'none') {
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
            live.x = clamped.x;
            live.y = clamped.y;
            live.targetX = clamped.x;
            live.targetY = clamped.y;
            live.facingDx = kx / len;
            live.facingDy = ky / len;
            live.stride += speed * dt * 20;
            live.moving = true;
            if (Math.abs(kx) > 0.01) {
              live.flipX = kx < 0;
            }
            live.nextWanderAtMs = nowEpoch + 6500;
          } else {
            if (nowEpoch >= live.nextWanderAtMs) {
              const dest = pickWanderPoint(room.room_theme);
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
              live.x += (dx / dist) * step;
              live.y += (dy / dist) * step;
              live.facingDx = dx / dist;
              live.facingDy = dy / dist;
              live.stride += step * 20;
              live.moving = true;
              if (Math.abs(dx) > 0.002) {
                live.flipX = dx < 0;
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
    }, [editable, room.kkiri_id, room.room_theme, redraw]);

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
            nowEpoch: Date.now(),
          });
          return off.toDataURL('image/png');
        },
        getLiveKkiriPos: () => {
          const live = kkiriLiveRef.current;
          const clamped = clampToIsometricFloor(live.x, live.y, room.room_theme);
          return { x: clamped.x, y: clamped.y, flipX: live.flipX };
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
        if (room.kkiri_id !== 'none') {
          const dest = clampToIsometricFloor(pt.nx, pt.ny, room.room_theme);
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
            itemCenter = room.placed_items.find((it) => it.uid === b.uid);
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
      const clamped =
        drag.layer === 'wall'
          ? clampToRightWall(rawX, rawY, room.room_theme)
          : clampToIsometricFloor(rawX, rawY, room.room_theme);
      onMoveItem(drag.uid, clamped.x, clamped.y);
    };

    const onPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
      if (dragStateRef.current) {
        dragStateRef.current = null;
        updateDragging(false);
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
