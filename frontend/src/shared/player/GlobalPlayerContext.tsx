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

interface GlobalPlayerContextValue {
  current: PlayerTrack | null;
  queue: PlayerTrack[];
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  progress: number;
  volume: number;
  playTrack: (track: PlayerTrack, queue?: PlayerTrack[]) => void;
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

  const [current, setCurrent] = useState<PlayerTrack | null>(null);
  const [queue, setQueue] = useState<PlayerTrack[]>([]);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [progress, setProgress] = useState(0);
  const [volume, setVolumeState] = useState(0.8);

  const startTrackInternal = useCallback((el: HTMLAudioElement, track: PlayerTrack) => {
    currentRef.current = track;
    setCurrent(track);
    setCurrentTime(0);
    setDuration(0);
    setProgress(0);
    el.pause();
    el.src = track.src;
    el.currentTime = 0;
    el.volume = volumeRef.current;
    void el.play().then(
      () => setIsPlaying(true),
      () => {
        setIsPlaying(false);
        toast.error('오디오를 재생하지 못했습니다.');
      },
    );
  }, []);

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
      if (!el.getAttribute('src')) return;
      setIsPlaying(false);
      toast.error('오디오를 재생하지 못했습니다.');
    });

    audioRef.current = el;
    return el;
  }, [startTrackInternal]);

  useEffect(() => {
    return () => {
      const el = audioRef.current;
      if (el) {
        el.pause();
        el.removeAttribute('src');
        el.load();
        audioRef.current = null;
      }
    };
  }, []);

  const toggle = useCallback(() => {
    const cur = currentRef.current;
    if (!cur) return;
    const el = ensureAudio();
    if (el.paused) {
      void el.play().then(
        () => setIsPlaying(true),
        () => {
          setIsPlaying(false);
          toast.error('오디오를 재생하지 못했습니다.');
        },
      );
    } else {
      el.pause();
      setIsPlaying(false);
    }
  }, [ensureAudio]);

  const playTrack = useCallback(
    (track: PlayerTrack, nextQueue?: PlayerTrack[]) => {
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

      if (currentRef.current?.id === track.id) {
        toggle();
        return;
      }

      startTrackInternal(el, track);
    },
    [ensureAudio, startTrackInternal, toggle],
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
    const el = audioRef.current;
    if (el) {
      el.pause();
      el.removeAttribute('src');
      el.load();
    }
    currentRef.current = null;
    queueRef.current = [];
    setCurrent(null);
    setQueue([]);
    setIsPlaying(false);
    setCurrentTime(0);
    setDuration(0);
    setProgress(0);
  }, []);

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
