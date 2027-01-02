import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { toast } from 'sonner';

export type PlayerSource = 'chart' | 'studio' | 'mastering' | 'release' | 'community';

export interface PlayerTrack {
  id: string;
  title: string;
  artist?: string;
  artwork?: string;
  src: string;
  source: PlayerSource;
}

export interface PlayTrackOptions {
  startAt?: number;
  forcePlay?: boolean;
}

interface GlobalPlayerContextValue {
  current: PlayerTrack | null;
  queue: PlayerTrack[];
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  progress: number;
  volume: number;
  playTrack: (track: PlayerTrack, queue?: PlayerTrack[], options?: PlayTrackOptions) => void;
  loadTrack: (track: PlayerTrack, queue?: PlayerTrack[]) => void;
  retireBlobUrl: (url: string) => void;
  seekToTime: (seconds: number) => void;
  pause: () => void;
  toggle: () => void;
  seek: (pct: number) => void;
  next: () => void;
  prev: () => void;
  setVolume: (v: number) => void;
  clear: () => void;
}

const GlobalPlayerContext = createContext<GlobalPlayerContextValue | null>(null);

export function GlobalPlayerProvider({ children }: { children: ReactNode }) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const currentRef = useRef<PlayerTrack | null>(null);
  const queueRef = useRef<PlayerTrack[]>([]);
  const volumeRef = useRef<number>(0.8);
  const pendingSeekRef = useRef<number | null>(null);
  const playSeqRef = useRef<number>(0);
  const retiredBlobUrlsRef = useRef<Set<string>>(new Set());
  const lastErrorSrcRef = useRef<string>('');

  const [current, setCurrent] = useState<PlayerTrack | null>(null);
  const [queue, setQueue] = useState<PlayerTrack[]>([]);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [progress, setProgress] = useState(0);
  const [volume, setVolumeState] = useState(0.8);

  const flushRetiredBlobUrls = useCallback((keepSrc?: string) => {
    const retired = retiredBlobUrlsRef.current;
    for (const url of Array.from(retired)) {
      if (url !== keepSrc) {
        try {
          URL.revokeObjectURL(url);
        } catch {
          // ignore revoke failures
        }
        retired.delete(url);
      }
    }
  }, []);

  const retireBlobUrl = useCallback((url: string) => {
    if (!url || !url.startsWith('blob:')) return;
    if (currentRef.current?.src === url) {
      retiredBlobUrlsRef.current.add(url);
      return;
    }
    try {
      URL.revokeObjectURL(url);
    } catch {
      // ignore revoke failures
    }
  }, []);

  const reportPlaybackError = useCallback((src: string) => {
    if (!src) return;
    if (lastErrorSrcRef.current === src) return;
    lastErrorSrcRef.current = src;
    toast.error('오디오를 재생하지 못했습니다.');
  }, []);

  const startTrackInternal = useCallback(
    (el: HTMLAudioElement, track: PlayerTrack, startAt?: number) => {
      const seq = ++playSeqRef.current;
      const targetStart =
        typeof startAt === 'number' && Number.isFinite(startAt) && startAt > 0 ? startAt : 0;
      pendingSeekRef.current = targetStart > 0 ? targetStart : null;
      lastErrorSrcRef.current = '';
      currentRef.current = track;
      flushRetiredBlobUrls(track.src);
      setCurrent(track);
      setCurrentTime(targetStart);
      setDuration(0);
      setProgress(0);
      el.pause();
      el.src = track.src;
      el.volume = volumeRef.current;
      void el.play().then(
        () => {
          if (playSeqRef.current !== seq) return;
          if (pendingSeekRef.current !== null && el.duration && Number.isFinite(el.duration)) {
            const clamped = Math.min(el.duration, Math.max(0, pendingSeekRef.current));
            el.currentTime = clamped;
            pendingSeekRef.current = null;
          }
          setIsPlaying(true);
        },
        (err: unknown) => {
          if (playSeqRef.current !== seq) return;
          if ((err as { name?: string } | null)?.name === 'AbortError') return;
          setIsPlaying(false);
          reportPlaybackError(track.src);
        },
      );
    },
    [flushRetiredBlobUrls, reportPlaybackError],
  );

  const ensureAudio = useCallback((): HTMLAudioElement => {
    if (audioRef.current) return audioRef.current;

    const el = new Audio();
    el.preload = 'metadata';
    el.volume = volumeRef.current;

    el.addEventListener('timeupdate', () => {
      const ct = el.currentTime || 0;
      const dur = el.duration && !Number.isNaN(el.duration) ? el.duration : 0;
      setCurrentTime(ct);
      setDuration(dur);
      setProgress(dur > 0 ? Math.min(100, Math.max(0, (ct / dur) * 100)) : 0);
    });

    el.addEventListener('loadedmetadata', () => {
      const dur = el.duration && !Number.isNaN(el.duration) ? el.duration : 0;
      setDuration(dur);
      if (pendingSeekRef.current !== null && dur > 0) {
        const clamped = Math.min(dur, Math.max(0, pendingSeekRef.current));
        el.currentTime = clamped;
        setCurrentTime(clamped);
        setProgress(Math.min(100, Math.max(0, (clamped / dur) * 100)));
        pendingSeekRef.current = null;
      }
    });

    el.addEventListener('play', () => setIsPlaying(true));
    el.addEventListener('pause', () => setIsPlaying(false));

    el.addEventListener('ended', () => {
      const q = queueRef.current;
      const cur = currentRef.current;
      if (cur && q.length > 1) {
        const idx = q.findIndex((t) => t.id === cur.id);
        if (idx >= 0 && idx + 1 < q.length) {
          startTrackInternal(el, q[idx + 1]);
          return;
        }
      }
      setIsPlaying(false);
      setProgress(0);
      setCurrentTime(0);
    });

    el.addEventListener('error', () => {
      const src = currentRef.current?.src || el.getAttribute('src') || '';
      if (!src) return;
      setIsPlaying(false);
      reportPlaybackError(src);
    });

    audioRef.current = el;
    return el;
  }, [reportPlaybackError, startTrackInternal]);

  useEffect(() => {
    return () => {
      playSeqRef.current += 1;
      const el = audioRef.current;
      if (el) {
        el.pause();
        el.removeAttribute('src');
        el.load();
        audioRef.current = null;
      }
      flushRetiredBlobUrls();
    };
  }, [flushRetiredBlobUrls]);

  const toggle = useCallback(() => {
    const cur = currentRef.current;
    if (!cur) return;
    const el = ensureAudio();
    if (el.paused) {
      const seq = ++playSeqRef.current;
      lastErrorSrcRef.current = '';
      void el.play().then(
        () => {
          if (playSeqRef.current !== seq) return;
          setIsPlaying(true);
        },
        (err: unknown) => {
          if (playSeqRef.current !== seq) return;
          if ((err as { name?: string } | null)?.name === 'AbortError') return;
          setIsPlaying(false);
          reportPlaybackError(cur.src);
        },
      );
    } else {
      playSeqRef.current += 1;
      el.pause();
      setIsPlaying(false);
    }
  }, [ensureAudio, reportPlaybackError]);

  const pause = useCallback(() => {
    playSeqRef.current += 1;
    const el = audioRef.current;
    if (el && !el.paused) {
      el.pause();
    }
    setIsPlaying(false);
  }, []);

  const seekToTime = useCallback((seconds: number) => {
    const target = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
    const el = audioRef.current;
    if (!el || !el.duration || Number.isNaN(el.duration)) {
      pendingSeekRef.current = target;
      setCurrentTime(target);
      return;
    }
    const clamped = Math.min(el.duration, target);
    pendingSeekRef.current = null;
    el.currentTime = clamped;
    setCurrentTime(clamped);
    setProgress(Math.min(100, Math.max(0, (clamped / el.duration) * 100)));
  }, []);

  const loadTrack = useCallback(
    (track: PlayerTrack, nextQueue?: PlayerTrack[]) => {
      if (!track.src) return;
      const el = ensureAudio();
      if (nextQueue && nextQueue.length > 0) {
        queueRef.current = nextQueue;
        setQueue(nextQueue);
      } else if (!nextQueue) {
        const single = [track];
        queueRef.current = single;
        setQueue(single);
      }
      if (currentRef.current?.id === track.id && currentRef.current?.src === track.src) {
        return;
      }
      playSeqRef.current += 1;
      pendingSeekRef.current = null;
      lastErrorSrcRef.current = '';
      el.pause();
      currentRef.current = track;
      flushRetiredBlobUrls(track.src);
      setCurrent(track);
      setIsPlaying(false);
      setCurrentTime(0);
      setDuration(0);
      setProgress(0);
      el.src = track.src;
      el.load();
    },
    [ensureAudio, flushRetiredBlobUrls],
  );

  const playTrack = useCallback(
    (track: PlayerTrack, nextQueue?: PlayerTrack[], options?: PlayTrackOptions) => {
      if (!track.src) {
        toast.info('재생할 수 있는 오디오 주소가 없습니다.');
        return;
      }
      const el = ensureAudio();
      if (nextQueue && nextQueue.length > 0) {
        queueRef.current = nextQueue;
        setQueue(nextQueue);
      } else if (!nextQueue) {
        const single = [track];
        queueRef.current = single;
        setQueue(single);
      }

      if (currentRef.current?.id === track.id && currentRef.current?.src === track.src) {
        if (typeof options?.startAt === 'number' && Number.isFinite(options.startAt)) {
          seekToTime(options.startAt);
          if (options.forcePlay && el.paused) {
            const seq = ++playSeqRef.current;
            lastErrorSrcRef.current = '';
            void el.play().then(
              () => {
                if (playSeqRef.current !== seq) return;
                setIsPlaying(true);
              },
              (err: unknown) => {
                if (playSeqRef.current !== seq) return;
                if ((err as { name?: string } | null)?.name === 'AbortError') return;
                setIsPlaying(false);
                reportPlaybackError(track.src);
              },
            );
          }
          return;
        }
        if (options?.forcePlay) {
          if (el.paused) {
            const seq = ++playSeqRef.current;
            lastErrorSrcRef.current = '';
            void el.play().then(
              () => {
                if (playSeqRef.current !== seq) return;
                setIsPlaying(true);
              },
              (err: unknown) => {
                if (playSeqRef.current !== seq) return;
                if ((err as { name?: string } | null)?.name === 'AbortError') return;
                setIsPlaying(false);
                reportPlaybackError(track.src);
              },
            );
          }
          return;
        }
        toggle();
        return;
      }

      startTrackInternal(el, track, options?.startAt);
    },
    [ensureAudio, reportPlaybackError, seekToTime, startTrackInternal, toggle],
  );

  const seek = useCallback((pct: number) => {
    const el = audioRef.current;
    if (!el || !el.duration || Number.isNaN(el.duration)) return;
    const clamped = Math.min(100, Math.max(0, pct));
    const targetTime = (clamped / 100) * el.duration;
    el.currentTime = targetTime;
    setCurrentTime(targetTime);
    setProgress(clamped);
  }, []);

  const next = useCallback(() => {
    const q = queueRef.current;
    const cur = currentRef.current;
    if (!cur || q.length === 0) return;
    const idx = q.findIndex((t) => t.id === cur.id);
    if (idx >= 0 && idx + 1 < q.length) {
      const el = ensureAudio();
      startTrackInternal(el, q[idx + 1]);
    } else if (q.length > 1) {
      const el = ensureAudio();
      startTrackInternal(el, q[0]);
    }
  }, [ensureAudio, startTrackInternal]);

  const prev = useCallback(() => {
    const el = audioRef.current;
    const cur = currentRef.current;
    if (!cur) return;
    if (el && el.currentTime > 3) {
      el.currentTime = 0;
      setCurrentTime(0);
      setProgress(0);
      return;
    }
    const q = queueRef.current;
    if (q.length <= 1) {
      if (el) {
        el.currentTime = 0;
        setCurrentTime(0);
        setProgress(0);
      }
      return;
    }
    const idx = q.findIndex((t) => t.id === cur.id);
    const prevIdx = idx > 0 ? idx - 1 : q.length - 1;
    const targetEl = ensureAudio();
    startTrackInternal(targetEl, q[prevIdx]);
  }, [ensureAudio, startTrackInternal]);

  const setVolume = useCallback((v: number) => {
    const clamped = Math.min(1, Math.max(0, v));
    volumeRef.current = clamped;
    setVolumeState(clamped);
    if (audioRef.current) {
      audioRef.current.volume = clamped;
    }
  }, []);

  const clear = useCallback(() => {
    playSeqRef.current += 1;
    const el = audioRef.current;
    if (el) {
      el.pause();
      el.removeAttribute('src');
      el.load();
    }
    currentRef.current = null;
    queueRef.current = [];
    lastErrorSrcRef.current = '';
    flushRetiredBlobUrls();
    setCurrent(null);
    setQueue([]);
    setIsPlaying(false);
    setCurrentTime(0);
    setDuration(0);
    setProgress(0);
  }, [flushRetiredBlobUrls]);

  return (
    <GlobalPlayerContext.Provider
      value={{
        current,
        queue,
        isPlaying,
        currentTime,
        duration,
        progress,
        volume,
        playTrack,
        loadTrack,
        retireBlobUrl,
        seekToTime,
        pause,
        toggle,
        seek,
        next,
        prev,
        setVolume,
        clear,
      }}
    >
      {children}
    </GlobalPlayerContext.Provider>
  );
}

export function useGlobalPlayer(): GlobalPlayerContextValue {
  const ctx = useContext(GlobalPlayerContext);
  if (!ctx) {
    throw new Error('useGlobalPlayer must be used within GlobalPlayerProvider');
  }
  return ctx;
}
