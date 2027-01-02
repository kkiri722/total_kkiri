import React, { useState, useMemo, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { API_BASE_URL } from '../utils/studioConstants';
import { useStudioPipeline } from '../../../shared/pipeline/StudioPipelineContext';
import { trackFunnel } from '../../../shared/analytics/ga4';
import { useRegisterWorkGuard } from '../../../shared/guard/WorkGuardContext';
import { useHubEconomy } from '../../../shared/economy/HubEconomyContext';
import { buildSafeLyricsFilename } from '../../../shared/studioHistorySync';
import { isSampleLyricsText } from '../utils/rhymeSampleGuard';
import {
  KkiriBusyBanner,
  KKIRI_BUSY_MSG,
  isKkiriBusyError,
} from '../../../shared/components/KkiriBusyBanner';

const MAX_BARS = 16;

const SAMPLE_PRO_KO = [
  '내 이름 앞엔 자격이 됐어',
  '세상이 매긴 가격이 세서',
  '밤새며 음악을 틀어',
  '메마른 사막을 걸어',
  '거친 비트를 가르는 시선',
  '흐릿한 안개에 번지는 빛은',
  '피치 위로 번져가는 바이브',
  'Every single night I feel alive',
].join('\n');

const SAMPLE_WILDCARD_KO = [
  '내 이름 앞엔 자격이 됐어',
  '세상이 매긴 가격을 ?',
  '밤새며 거친 음악을 틀어',
  '메마른 사막을 걸어',
].join('\n');

const SAMPLE_VERSE16_KO = [
  '내 이름 앞엔 자격이 됐어',
  '세상이 매긴 가격이 세서',
  '밤새며 음악을 틀어',
  '메마른 사막을 걸어',
  '불빛이 번지는 거친 도로',
  '심장을 울리는 낮고 무거운 로우',
  '흔들린 시선은 거울에 비춰',
  '어제보다 오늘 더 단단히 딛고 ?',
  '차가운 새벽이 창문을 두드려',
  '식어버린 커피를 다시 또 데우며',
  '빈 노트에 눌러쓴 수백의 단어',
  '버텨낸 시간이 만들어낸 단서',
  '한 마디 뱉을 때 공기가 달라져',
  '망설이던 어젠 뒤로 다 밀어둬',
  '피치 위로 번져가는 바이브',
  'Every single night I feel alive',
].join('\n');

const SAMPLE_PRO_EN = [
  'Midnight pressure climbing higher on the wire',
  'Every bar is burning brighter in the fire',
  'Chasing shadows through the static of the night',
  'Waiting for the city neon to ignite',
  'Paper thin promises fading in the cold',
  'Heavy is the story that never got told',
  'Studio bassline locking tight across the vibe',
  'Every single night I feel alive',
].join('\n');

const SAMPLE_WILDCARD_EN = [
  'Midnight pressure built the vision and the fire',
  'Every bar is climbing ?',
  'Studio bassline locking tight across the vibe',
  'Every single night I feel alive',
].join('\n');

const SAMPLE_VERSE16_EN = [
  'Midnight pressure climbing higher on the wire',
  'Every bar is burning brighter in the fire',
  'Chasing shadows through the static of the night',
  'Waiting for the city neon to ignite',
  'Paper thin promises fading in the cold',
  'Heavy is the story that never got told',
  'Flip another page while the bassline hits',
  'Searching for a cleaner line that ?',
  'Rain on the glass keeps tapping the beat',
  'Echoes of a quiet room under my feet',
  'Draft after draft till the cadence is tight',
  'Turn a rough demo to stereo light',
  'No wasted syllable riding the snare',
  'Cutting through the noise in the studio air',
  'Studio bassline locking tight across the vibe',
  'Every single night I feel alive',
].join('\n');

const ALL_SAMPLE_LYRICS = [
  SAMPLE_WILDCARD_KO,
  SAMPLE_WILDCARD_EN,
  SAMPLE_PRO_KO,
  SAMPLE_PRO_EN,
  SAMPLE_VERSE16_KO,
  SAMPLE_VERSE16_EN,
];

const EXCLUDE_ESEO = new Set(['그래서', '어째서', '이어서', '서서', '일어서', '혼자서', '둘이서']);
const EXCLUDE_RO = new Set(['서로', '따로', '바로', '새로', '스스로', '위로', '뒤로', '앞으로', '실제로', '절대로', '제대로']);
const EXCLUDE_REUL = new Set([
  '오를', '흐를', '부를', '모를', '다를', '빠를', '자를', '누를',
  '구를', '마를', '바를', '서두를', '거스를', '머무를', '벼를', '찌를', '기를',
]);
const FIXED_PARTICLES = ['에서', '에게', '한테', '처럼', '만큼', '까지', '부터'];

function isHangulSyllable(ch) {
  if (!ch) return false;
  const code = ch.charCodeAt(0);
  return code >= 0xac00 && code <= 0xd7a3;
}

function getHangulJongIdx(word) {
  const s = String(word || '');
  for (let i = s.length - 1; i >= 0; i -= 1) {
    if (isHangulSyllable(s[i])) {
      return (s.charCodeAt(i) - 0xac00) % 28;
    }
  }
  return -1;
}

function buildSmartSwappedLine(targetLine, chipWord, isEn) {
  const cleanLine = String(targetLine || '').trim();
  const cleanChip = String(chipWord || '').trim();
  if (!cleanChip) return cleanLine;

  if (/(?:^|\s)\?+\s*$/.test(cleanLine)) {
    return cleanLine.replace(/\?+\s*$/, cleanChip);
  }
  if (/\?+\s*$/.test(cleanLine)) {
    return cleanLine.replace(/[^\s]+\?+\s*$/, cleanChip);
  }

  const spaceIdx = cleanLine.lastIndexOf(' ');
  const prefix = spaceIdx >= 0 ? cleanLine.slice(0, spaceIdx) : '';
  const lastToken = spaceIdx >= 0 ? cleanLine.slice(spaceIdx + 1) : cleanLine;

  let nextToken = cleanChip;
  const chipEndsHangul = cleanChip.length > 0 && isHangulSyllable(cleanChip[cleanChip.length - 1]);

  if (!isEn && chipEndsHangul) {
    let matchedSuffix = '';

    for (const p of FIXED_PARTICLES) {
      if (
        lastToken.length > p.length &&
        lastToken.endsWith(p) &&
        !(p === '에서' && EXCLUDE_ESEO.has(lastToken)) &&
        !cleanChip.endsWith(p)
      ) {
        matchedSuffix = p;
        break;
      }
    }

    if (
      !matchedSuffix &&
      lastToken.length >= 3 &&
      lastToken.endsWith('으로') &&
      !EXCLUDE_RO.has(lastToken) &&
      !cleanChip.endsWith('로')
    ) {
      const jong = getHangulJongIdx(cleanChip);
      matchedSuffix = jong <= 0 || jong === 8 ? '로' : '으로';
    }

    if (!matchedSuffix && lastToken.length >= 2 && lastToken.endsWith('을') && lastToken !== '갑을') {
      const stem = lastToken.slice(0, -1);
      if (getHangulJongIdx(stem) > 0 && !cleanChip.endsWith('을') && !cleanChip.endsWith('를')) {
        matchedSuffix = getHangulJongIdx(cleanChip) > 0 ? '을' : '를';
      }
    }

    if (!matchedSuffix && lastToken.length >= 2 && lastToken.endsWith('를') && !EXCLUDE_REUL.has(lastToken)) {
      const stem = lastToken.slice(0, -1);
      if (getHangulJongIdx(stem) === 0 && !cleanChip.endsWith('을') && !cleanChip.endsWith('를')) {
        matchedSuffix = getHangulJongIdx(cleanChip) > 0 ? '을' : '를';
      }
    }

    if (matchedSuffix) {
      nextToken = `${cleanChip}${matchedSuffix}`;
    }
  }

  return prefix ? `${prefix} ${nextToken}` : nextToken;
}

function localizeAnchorLabel(rawLabel, isEn) {
  const label = String(rawLabel || '').trim();
  if (!label) {
    return isEn ? 'Phonetic stem rhyme' : '앞뒤 어간 음운';
  }
  if (label === '기본 추천 어휘' || label === 'Core rhyme vocabulary') {
    return isEn ? 'Core rhyme vocabulary' : '기본 추천 어휘';
  }
  if (isEn) {
    return label.replace(/\s+운율$/, ' cadence');
  }
  return label.replace(/\s+(?:cadence|rhyme)$/, ' 운율');
}

const textareaBaseStyle = {
  width: '100%',
  boxSizing: 'border-box',
  padding: '12px 14px',
  borderRadius: '10px',
  border: '1px solid rgba(255,255,255,0.1)',
  background: '#14141a',
  color: '#ffffff',
  fontSize: '13.5px',
  lineHeight: 1.65,
  resize: 'vertical',
  outline: 'none',
};

const RHYME_PALETTE = ['#1ed760', '#f472b6', '#38bdf8', '#c084fc', '#fbbf24', '#fb923c', '#2dd4bf', '#a3e635'];

function renderHighlightedBar(text, spans, showBadges = true, isEn = false) {
  const safeText = String(text || '');
  if (!Array.isArray(spans) || spans.length === 0) {
    return <span>{safeText}</span>;
  }
  const sorted = [...spans]
    .map((sp) => {
      const gid = Number(sp.group_id ?? 0);
      return {
        start: Math.max(0, Math.min(safeText.length, Number(sp.start) || 0)),
        end: Math.max(0, Math.min(safeText.length, Number(sp.end) || 0)),
        groupLabel: sp.group_label || '',
        color: sp.color || RHYME_PALETTE[Math.abs(gid) % RHYME_PALETTE.length],
        kind: sp.kind || 'end',
      };
    })
    .filter((sp) => sp.end > sp.start)
    .sort((a, b) => (a.start !== b.start ? a.start - b.start : b.end - a.end));

  if (sorted.length === 0) return <span>{safeText}</span>;

  const nodes = [];
  let cursor = 0;
  sorted.forEach((sp, idx) => {
    if (sp.start > cursor) {
      nodes.push(<span key={`plain_${idx}`}>{safeText.slice(cursor, sp.start)}</span>);
    }
    const segStart = Math.max(cursor, sp.start);
    const seg = safeText.slice(segStart, sp.end);
    if (seg) {
      const isSlant = sp.kind === 'slant';
      nodes.push(
        <span
          key={`hi_${idx}`}
          title={isSlant ? (isEn ? 'Slant / Bending Rhyme' : '슬랜트 · 벤딩 라임') : undefined}
          style={{
            background: isSlant ? `${sp.color}18` : `${sp.color}22`,
            color: '#ffffff',
            borderBottom: isSlant ? `1.5px dashed ${sp.color}dd` : `1.5px solid ${sp.color}cc`,
            borderRadius: '4px',
            margin: 0,
            padding: '1px 3px',
            fontWeight: 750,
            boxDecorationBreak: 'clone',
            WebkitBoxDecorationBreak: 'clone',
          }}
        >
          {showBadges && sp.groupLabel ? (
            <sup
              style={{
                fontSize: '9px',
                fontWeight: 950,
                color: sp.color,
                marginRight: '2px',
                lineHeight: 0,
              }}
            >
              {sp.groupLabel}
            </sup>
          ) : null}
          {seg}
        </span>
      );
    }
    cursor = Math.max(cursor, sp.end);
  });
  if (cursor < safeText.length) {
    nodes.push(<span key="tail_plain">{safeText.slice(cursor)}</span>);
  }
  return <>{nodes}</>;
}

async function postRhymeEndpoint(path, bodyObj) {
  const reqOpts = {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(bodyObj),
  };
  let res;
  const customRhymeBase = (import.meta.env.VITE_RHYME_API_URL || '').trim();
  if (import.meta.env.DEV && customRhymeBase) {
    try {
      res = await fetch(`${customRhymeBase}${path}`, reqOpts);
      if (res.status === 404) {
        res = await fetch(`${API_BASE_URL}${path}`, reqOpts);
      }
    } catch {
      res = await fetch(`${API_BASE_URL}${path}`, reqOpts);
    }
  } else {
    res = await fetch(`${API_BASE_URL}${path}`, reqOpts);
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 503) {
      throw new Error(data.detail || KKIRI_BUSY_MSG);
    }
    throw new Error(data.detail || 'Request failed');
  }
  return data;
}

export default function RhymeChecker({ lang = 'ko', hubEmbedded = false }) {
  const isEn = lang === 'en';
  const navigate = useNavigate();
  const { enqueueFile } = useStudioPipeline();
  const { completeMission, isHubEconomyActive } = useHubEconomy();
  const useUnifiedEconomy = Boolean(hubEmbedded || isHubEconomyActive);
  const textareaRef = useRef(null);
  const suggestionCardRef = useRef(null);

  const [viewStep, setViewStep] = useState('input');
  const [lyrics, setLyrics] = useState('');
  const [undoLyrics, setUndoLyrics] = useState('');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);
  const [selectedBarIdx, setSelectedBarIdx] = useState(null);
  const [showOptionalIdeas, setShowOptionalIdeas] = useState(false);
  const [showGroupBadges, setShowGroupBadges] = useState(false);
  const [swapMode, setSwapMode] = useState('replace'); // 'replace' | 'edit'
  const [barRangeFilter, setBarRangeFilter] = useState('all'); // 'all' | 'first8' | 'second8'
  const [editingBarIdx, setEditingBarIdx] = useState(null);
  const [editingText, setEditingText] = useState('');
  const [copied, setCopied] = useState(false);

  const trimmedLyrics = lyrics.trim();
  const isSampleLyrics = isSampleLyricsText(trimmedLyrics, ALL_SAMPLE_LYRICS);
  useRegisterWorkGuard('creative-rhyme', {
    active: Boolean(loading || (trimmedLyrics.length >= 10 && !isSampleLyrics)),
    processing: Boolean(loading),
    labelKo: '작사 · 라임',
    labelEn: 'Lyrics & Rhyme',
  });

  const parsedLines = useMemo(
    () => lyrics.split(/\r?\n/).map((ln) => ln.trim()).filter(Boolean),
    [lyrics]
  );
  const lineCount = parsedLines.length;
  const isOverMax = lineCount > MAX_BARS;
  const hasWildcard = useMemo(() => parsedLines.slice(0, MAX_BARS).some((ln) => /\?\s*$/.test(ln)), [parsedLines]);

  const handleTrimToMax = () => {
    setLyrics(parsedLines.slice(0, MAX_BARS).join('\n'));
  };

  const handleInsertWildcard = () => {
    if (!lyrics.trim()) {
      setLyrics(isEn ? SAMPLE_WILDCARD_EN : SAMPLE_WILDCARD_KO);
      setUndoLyrics('');
    } else {
      const lines = lyrics.split(/\r?\n/);
      let targetIdx = -1;
      for (let i = Math.min(lines.length - 1, MAX_BARS - 1); i >= 0; i--) {
        if (lines[i].trim()) {
          targetIdx = i;
          break;
        }
      }
      if (targetIdx >= 0) {
        const cur = lines[targetIdx].trimEnd();
        if (!/\?$/.test(cur)) {
          lines[targetIdx] = `${cur} ?`;
          setLyrics(lines.join('\n'));
        }
      }
    }
    setTimeout(() => {
      if (textareaRef.current) {
        textareaRef.current.focus();
      }
    }, 30);
  };

  const runAnalyze = async (overrideText = null, keepView = false) => {
    const targetText = typeof overrideText === 'string' ? overrideText : lyrics;
    const activeCount = targetText.split(/\r?\n/).map((s) => s.trim()).filter(Boolean).length;
    if (activeCount < 2) {
      setError(
        isEn
          ? 'Please enter at least 2 bars (lines) of demo lyrics to get rhyme upgrades.'
          : '최소 2마디(줄) 이상의 데모 가사를 입력해 주세요.'
      );
      return;
    }

    const isSampleRun = isSampleLyricsText(targetText, ALL_SAMPLE_LYRICS);
    setLoading(true);
    setError('');
    if (!isSampleRun) {
      trackFunnel('rhyme', 'start');
    }
    try {
      const data = await postRhymeEndpoint('/api/analyze-rhyme', {
        lyrics: targetText,
        genre: 'hip-hop',
        lang,
      });
      setResult(data);
      if (!isSampleRun) {
        trackFunnel('rhyme', 'success');
        if (useUnifiedEconomy) {
          void completeMission('rhyme_checker');
        }
      }
      setEditingBarIdx(null);
      setEditingText('');
      setViewStep('result');
      if (!keepView) {
        setBarRangeFilter('all');
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }

      const bars = data.bars || [];
      const wcIdx = bars.findIndex((b) => b.has_wildcard);
      const spotIdx = typeof data.upgrade_spots?.[0]?.bar_index === 'number' ? data.upgrade_spots[0].bar_index : -1;
      const fallbackIdx =
        wcIdx >= 0
          ? wcIdx
          : spotIdx >= 0 && spotIdx < bars.length
            ? spotIdx
            : bars.length > 0
              ? 0
              : null;

      if (keepView && typeof selectedBarIdx === 'number' && selectedBarIdx >= 0 && selectedBarIdx < bars.length) {
        setSelectedBarIdx(selectedBarIdx);
      } else {
        setSelectedBarIdx(fallbackIdx);
      }
      setShowOptionalIdeas(wcIdx >= 0 || (data.upgrade_spots?.length || 0) > 0);
    } catch (e) {
      trackFunnel('rhyme', 'fail');
      const msg = e?.message || String(e);
      if (msg.includes('Failed to fetch') || e?.name === 'TypeError') {
        setError(
          isEn
            ? 'AI studio server is waking up or unreachable. Please retry in a few seconds.'
            : 'AI 서버가 예열 중이거나 연결이 지연되고 있습니다. 잠시 후 다시 시도해 주세요.'
        );
      } else {
        setError(msg === 'Request failed' ? (isEn ? 'Failed to analyze lyrics' : '라임 추천 분석에 실패했습니다.') : msg);
      }
    } finally {
      setLoading(false);
    }
  };

  const handleApplySuggestion = (barIdx, chipWord) => {
    const nonEmpty = lyrics.split(/\r?\n/).map((ln) => ln.trim()).filter(Boolean);
    if (barIdx < 0 || barIdx >= Math.min(MAX_BARS, nonEmpty.length)) return;

    const targetLine = nonEmpty[barIdx];
    const isWildcardLine = /(?:^|\s)\?+\s*$/.test(targetLine);
    const updatedLine = buildSmartSwappedLine(targetLine, chipWord, isEn).trim();

    if (swapMode === 'edit' && !isWildcardLine) {
      setSelectedBarIdx(barIdx);
      setEditingBarIdx(barIdx);
      setEditingText(updatedLine);
      return;
    }

    setUndoLyrics(lyrics);
    const nextAll = [...nonEmpty];
    nextAll[barIdx] = updatedLine;
    const nextLyrics = nextAll.join('\n');
    setLyrics(nextLyrics);
    runAnalyze(nextLyrics, true);
  };

  const handleJumpToSuggestions = (barIdx) => {
    setSelectedBarIdx(barIdx);
    if (barRangeFilter === 'first8' && barIdx >= 8) {
      setBarRangeFilter('second8');
    } else if (barRangeFilter === 'second8' && barIdx < 8) {
      setBarRangeFilter('first8');
    }
    setTimeout(() => {
      if (suggestionCardRef.current) {
        suggestionCardRef.current.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
    }, 40);
  };

  const handleUndo = () => {
    if (!undoLyrics) return;
    const prev = undoLyrics;
    setUndoLyrics('');
    setLyrics(prev);
    runAnalyze(prev, true);
  };

  const handleCopyLyrics = async () => {
    const activeText = lyrics
      .split(/\r?\n/)
      .map((ln) => ln.trim())
      .filter(Boolean)
      .slice(0, MAX_BARS)
      .join('\n');
    if (!activeText) return;

    let ok = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(activeText);
        ok = true;
      }
    } catch {
      ok = false;
    }

    if (!ok) {
      try {
        const ta = document.createElement('textarea');
        ta.value = activeText;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        ok = document.execCommand('copy');
        document.body.removeChild(ta);
      } catch {
        ok = false;
      }
    }

    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    }
  };

  const handleStartInlineEdit = (bar) => {
    setSelectedBarIdx(bar.line_index);
    setEditingBarIdx(bar.line_index);
    setEditingText(bar.text);
  };

  const handleCancelInlineEdit = () => {
    setEditingBarIdx(null);
    setEditingText('');
  };

  const handleSaveInlineEdit = (barIdx) => {
    const trimmed = editingText.trim();
    if (!trimmed) {
      handleCancelInlineEdit();
      return;
    }
    const nonEmpty = lyrics.split(/\r?\n/).map((ln) => ln.trim()).filter(Boolean);
    if (barIdx < 0 || barIdx >= Math.min(MAX_BARS, nonEmpty.length)) {
      handleCancelInlineEdit();
      return;
    }
    if (nonEmpty[barIdx] === trimmed) {
      handleCancelInlineEdit();
      return;
    }
    setUndoLyrics(lyrics);
    const nextAll = [...nonEmpty];
    nextAll[barIdx] = trimmed;
    const nextLyrics = nextAll.join('\n');
    setLyrics(nextLyrics);
    setEditingBarIdx(null);
    setEditingText('');
    runAnalyze(nextLyrics, true);
  };

  const selectedBar = typeof selectedBarIdx === 'number' && selectedBarIdx >= 0 ? (result?.bars?.[selectedBarIdx] || null) : null;
  const visibleBars = useMemo(() => {
    const all = result?.bars || [];
    if (all.length <= 8 || barRangeFilter === 'all') return all;
    if (barRangeFilter === 'first8') return all.filter((b) => b.line_index < 8);
    return all.filter((b) => b.line_index >= 8);
  }, [result, barRangeFilter]);

  // =====================================================================
  // [입력 화면] 데모 가사 라임 업그레이드 스튜디오 입력 뷰
  // =====================================================================
  if (viewStep === 'input' || !result) {
    const isHubWorkbench = Boolean(hubEmbedded);
    const inputPanel = (
        <section className={isHubWorkbench ? 'flex flex-col rounded-2xl border border-white/[0.08] bg-[#121216] p-5 shadow-[0_12px_36px_rgba(0,0,0,0.32)] sm:p-6 lg:col-span-7' : 'glass-panel lounge-card'}>
          <div className="lounge-header" style={{ textAlign: 'left', marginBottom: '12px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <h2 className="lounge-title" style={{ margin: 0 }}>
                {isEn ? 'Enter your demo lyrics' : '가사를 입력하고 라임을 다듬어보세요'}
              </h2>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                {result && (
                  <button
                    type="button"
                    onClick={() => {
                      setViewStep('result');
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                    }}
                    style={{
                      fontSize: '11px',
                      fontWeight: 700,
                      padding: '4px 10px',
                      borderRadius: '8px',
                      border: '1px solid rgba(255,255,255,0.14)',
                      background: '#16161d',
                      color: '#e4e4e7',
                      cursor: 'pointer',
                    }}
                  >
                    {isEn ? 'View Latest Suggestions →' : '방금 추천 결과 보기 →'}
                  </button>
                )}
                <span
                  style={{
                    fontSize: '11px',
                    fontWeight: 800,
                    padding: '4px 10px',
                    borderRadius: '8px',
                    color: isOverMax ? '#fbbf24' : lineCount >= 4 ? '#4ade80' : '#d4d4d8',
                    background: isOverMax ? 'rgba(245,158,11,0.14)' : lineCount >= 4 ? '#0d2918' : '#16161d',
                    border: isOverMax ? '1px solid rgba(245,158,11,0.4)' : lineCount >= 4 ? '1px solid rgba(30,215,96,0.35)' : '1px solid rgba(255,255,255,0.1)',
                  }}
                >
                  {Math.min(lineCount, MAX_BARS)} / {isEn ? '16 Bars' : '16마디'}
                  {isOverMax ? ` (+${lineCount - MAX_BARS})` : ''}
                </span>
              </div>
            </div>
            <p className="lounge-subtitle" style={{ marginTop: '4px', marginBottom: 0 }}>
              {isEn
                ? 'Analyzes real pronunciation & rhythm to spot weak bars and rank tighter rhyme words.'
                : '실제 발음·박자를 분석해 약한 줄을 짚고 가장 잘 붙는 라임 단어를 추천해 드려요.'}
            </p>
          </div>

          {/* ? 단어 추천 가이드 카드 (모바일/단독앱용 인라인 표시 · 허브 데스크톱은 우측 패널) */}
          <div
            className={isHubWorkbench ? 'lg:hidden' : undefined}
            style={{
              padding: '10px 12px',
              borderRadius: '11px',
              background: '#0d0d11',
              border: '1px solid rgba(255, 255, 255, 0.08)',
              marginBottom: '12px',
              display: 'flex',
              flexDirection: 'column',
              gap: '7px',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <span style={{ fontSize: '12px', fontWeight: 700, color: '#e4e4e7', minWidth: 0 }}>
                {isEn
                  ? 'Leave "?" at the end of an unfinished bar to get rhyme words that lock into surrounding lines'
                  : '막히는 마디 끝에 물음표(?)를 비워두면 앞뒤 흐름에 딱 붙는 라임 단어를 골라드려요'}
              </span>
              <button
                type="button"
                onClick={handleInsertWildcard}
                style={{
                  fontSize: '11px',
                  fontWeight: 800,
                  padding: '4px 10px',
                  borderRadius: '8px',
                  border: '1px solid rgba(30, 215, 96, 0.4)',
                  background: '#0d2918',
                  color: '#4ade80',
                  cursor: 'pointer',
                  flexShrink: 0,
                }}
              >
                {isEn ? '+ Add ? to Bar' : '+ 끝마디에 ? 넣기'}
              </button>
            </div>

            <div
              style={{
                fontSize: '11.5px',
                color: '#a1a1aa',
                background: '#141419',
                padding: '6px 10px',
                borderRadius: '8px',
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                flexWrap: 'wrap',
              }}
            >
              <span style={{ color: '#71717a', fontWeight: 800 }}>
                {isEn ? 'Demo example:' : '데모 예시:'}
              </span>
              <span style={{ color: '#e4e4e7' }}>
                {isEn ? 'Every bar is climbing ' : '세상이 매긴 가격을 '}
                <strong style={{ color: '#4ade80', fontSize: '12.5px' }}>?</strong>
              </span>
              <span style={{ color: '#71717a' }}>→</span>
              <span style={{ color: '#4ade80', fontWeight: 700 }}>
                {isEn ? 'higher · wire · fire (1-click try)' : '달려 · 상처 · 가져 (눌러서 바로 대입)'}
              </span>
            </div>
          </div>

          {/* 입력 라벨 & 빠른 샘플 / 지우기 버튼 */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '6px', marginBottom: '6px' }}>
            <label className="control-label" style={{ marginBottom: 0 }}>
              {isEn ? 'Demo Lyrics (up to 16 bars · 1 verse)' : '데모 가사 입력 (최대 16마디 · 1벌스)'}
            </label>
            <div style={{ display: 'flex', gap: '5px', flexWrap: 'wrap', alignItems: 'center' }}>
              {lyrics.trim().length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setLyrics('');
                    setUndoLyrics('');
                    setError('');
                    setTimeout(() => {
                      if (textareaRef.current) {
                        textareaRef.current.focus();
                      }
                    }, 20);
                  }}
                  style={{
                    fontSize: '11px',
                    fontWeight: 700,
                    padding: '4px 9px',
                    borderRadius: '8px',
                    border: '1px solid rgba(255,255,255,0.12)',
                    background: '#16161d',
                    color: '#a1a1aa',
                    cursor: 'pointer',
                  }}
                >
                  {isEn ? 'Clear' : '지우기'}
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setLyrics(isEn ? SAMPLE_WILDCARD_EN : SAMPLE_WILDCARD_KO);
                  setUndoLyrics('');
                }}
                style={{
                  fontSize: '11px',
                  fontWeight: 700,
                  padding: '4px 9px',
                  borderRadius: '8px',
                  border: '1px solid rgba(30,215,96,0.35)',
                  background: '#0d2918',
                  color: '#4ade80',
                  cursor: 'pointer',
                }}
              >
                {isEn ? 'Sample · ? Blank' : '샘플 · ? 빈칸추천'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setLyrics(isEn ? SAMPLE_PRO_EN : SAMPLE_PRO_KO);
                  setUndoLyrics('');
                }}
                style={{
                  fontSize: '11px',
                  fontWeight: 700,
                  padding: '4px 9px',
                  borderRadius: '8px',
                  border: '1px solid rgba(255,255,255,0.12)',
                  background: '#16161d',
                  color: '#d4d4d8',
                  cursor: 'pointer',
                }}
              >
                {isEn ? 'Sample · 8-Bar Demo' : '샘플 · 8마디 데모'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setLyrics(isEn ? SAMPLE_VERSE16_EN : SAMPLE_VERSE16_KO);
                  setUndoLyrics('');
                }}
                style={{
                  fontSize: '11px',
                  fontWeight: 700,
                  padding: '4px 9px',
                  borderRadius: '8px',
                  border: '1px solid rgba(255,255,255,0.12)',
                  background: '#16161d',
                  color: '#d4d4d8',
                  cursor: 'pointer',
                }}
              >
                {isEn ? 'Sample · 16-Bar Verse' : '샘플 · 16마디 풀벌스'}
              </button>
            </div>
          </div>

          <textarea
            ref={textareaRef}
            value={lyrics}
            onChange={(e) => setLyrics(e.target.value)}
            rows={10}
            placeholder={
              isEn
                ? 'Write your rough demo 1 bar per line (up to 16 bars · 1 full verse).\nEnd any unfinished line with ? to get matching rhyme word suggestions!'
                : '한 줄에 1마디씩 작업 중인 데모 가사를 편하게 적어보세요 (최대 16마디 · 1벌스).\n단어가 막히는 줄 끝에는 ? 를 남겨두면 어울리는 라임 단어를 바로 추천해 드립니다.'
            }
            style={{
              ...textareaBaseStyle,
              background: '#0d0d11',
              minHeight: isHubWorkbench ? '280px' : '236px',
              border: isOverMax
                ? '1px solid rgba(245,158,11,0.5)'
                : hasWildcard
                  ? '1px solid rgba(30,215,96,0.45)'
                  : '1px solid rgba(255,255,255,0.09)',
            }}
          />

          {hasWildcard && (
            <div style={{ marginTop: '7px', fontSize: '11.5px', fontWeight: 700, color: '#4ade80' }}>
              {isEn
                ? '● "?" bar detected — matching rhyme word chips will open immediately so you can swap & test.'
                : '● 물음표(?) 마디 감지됨 — 결과 화면에서 해당 마디 추천 단어 5개가 바로 열립니다.'}
            </div>
          )}

          {/* 16마디 초과 붙여넣기 자동 활성화 안내 배너 */}
          {isOverMax && (
            <div
              style={{
                marginTop: '9px',
                padding: '9px 12px',
                borderRadius: '10px',
                background: 'rgba(245,158,11,0.1)',
                border: '1px solid rgba(245,158,11,0.35)',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: '8px',
                flexWrap: 'wrap',
                fontSize: '12px',
                color: '#fde68a',
              }}
            >
              <span>
                {isEn
                  ? `Detected ${lineCount} bars — top 16 bars (1 full verse) are auto-activated first.`
                  : `총 ${lineCount}마디가 입력되어 1벌스 기준 상위 16마디까지 먼저 다듬습니다. (나머지 ${lineCount - MAX_BARS}마디 제외)`}
              </span>
              <button
                type="button"
                onClick={handleTrimToMax}
                style={{
                  padding: '4px 10px',
                  borderRadius: '8px',
                  border: '1px solid rgba(245,158,11,0.45)',
                  background: '#16161d',
                  color: '#fbbf24',
                  fontSize: '11px',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                {isEn ? 'Keep Top 16 Only' : '상위 16마디로 정리'}
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={() => runAnalyze()}
            disabled={loading}
            className="analyze-btn"
            style={{ marginTop: '14px', marginBottom: 0 }}
          >
            {loading
              ? (isEn ? 'Analyzing Rhymes...' : '라임 분석 중...')
              : (isEn ? 'Get Rhyme & Word Ideas' : '라임 · 단어 추천받기')}
          </button>

          {error && (
            isKkiriBusyError(error) ? (
              <div style={{ marginTop: '10px' }}>
                <KkiriBusyBanner context="rhyme" />
              </div>
            ) : (
              <div style={{ marginTop: '10px', fontSize: '12px', color: '#fbbf24', fontWeight: 700 }}>
                {error}
              </div>
            )
          )}
        </section>
    );

    if (isHubWorkbench) {
      return (
        <div className="app-stage-container">
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 lg:items-stretch">
            {inputPanel}
            <aside className="hidden flex-col gap-4 lg:col-span-5 lg:flex">
              <div className="rounded-2xl border border-white/[0.08] bg-[#121216] p-5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[13px] font-extrabold text-white">
                    {isEn ? '? Blank Rhyme Guide' : '? 빈칸 라임 추천 가이드'}
                  </span>
                  <button
                    type="button"
                    onClick={handleInsertWildcard}
                    className="cursor-pointer rounded-lg border border-[#1ed760]/40 bg-[#0d2918] px-2.5 py-1 text-[11px] font-bold text-[#4ade80] transition hover:border-[#1ed760]/70"
                  >
                    {isEn ? '+ Add ? to Bar' : '+ 끝마디에 ? 넣기'}
                  </button>
                </div>
                <p className="mt-2.5 text-[12px] leading-relaxed text-zinc-400">
                  {isEn
                    ? 'Leave "?" at the end of an unfinished line to get 5 rhyme words locked into surrounding vowel patterns.'
                    : '단어가 막히는 마디 끝에 물음표(?)를 비워두면 앞뒤 모음 흐름에 딱 붙는 라임 단어 5개를 골라드려요.'}
                </p>
                <div className="mt-3 rounded-xl border border-white/[0.07] bg-[#0d0d11] p-3.5 text-[12px]">
                  <div className="text-[10.5px] font-bold text-zinc-500">
                    {isEn ? 'EXAMPLE' : '입력 예시'}
                  </div>
                  <div className="mt-1.5 text-zinc-200">
                    {isEn ? 'Every bar is climbing ' : '세상이 매긴 가격을 '}
                    <strong className="text-[#4ade80]">?</strong>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11.5px]">
                    <span className="text-zinc-500">→</span>
                    {(isEn ? ['higher', 'wire', 'fire'] : ['달려', '상처', '가져']).map((w) => (
                      <span
                        key={w}
                        className="rounded-md border border-[#1ed760]/30 bg-[#0d2918] px-2 py-0.5 font-semibold text-[#4ade80]"
                      >
                        {w}
                      </span>
                    ))}
                  </div>
                </div>
              </div>

              <div className="flex flex-1 flex-col rounded-2xl border border-white/[0.08] bg-[#121216] p-5">
                <div className="mb-3 text-[13px] font-extrabold text-white">
                  {isEn ? 'Workflow & Release Sync' : '운율 분석 · 릴리즈 연동'}
                </div>
                <div className="space-y-2 text-[12px]">
                  <div className="flex items-center justify-between gap-2 rounded-xl border border-white/[0.06] bg-[#0d0d11] px-3.5 py-2.5">
                    <span className="text-zinc-400">지원 분량</span>
                    <span className="font-bold text-zinc-100">최대 16마디 (1벌스 기준)</span>
                  </div>
                  <div className="flex items-center justify-between gap-2 rounded-xl border border-white/[0.06] bg-[#0d0d11] px-3.5 py-2.5">
                    <span className="text-zinc-400">편집 기능</span>
                    <span className="font-bold text-[#4ade80]">원탭 대입 · 어미 직접 다듬기</span>
                  </div>
                  <div className="flex items-center justify-between gap-2 rounded-xl border border-white/[0.06] bg-[#0d0d11] px-3.5 py-2.5">
                    <span className="text-zinc-400">파이프라인 연동</span>
                    <span className="font-bold text-zinc-200">완성 가사 릴리즈 즉시 전송</span>
                  </div>
                </div>
              </div>
            </aside>
          </div>
        </div>
      );
    }

    return (
      <div className="app-stage-container">
        {inputPanel}
      </div>
    );
  }

  // =====================================================================
  // [결과 화면] 1곡 분석과 동일한 결과 대시보드 + 하단 엔지니어링 상세 스펙 접기
  // =====================================================================
  return (
    <div className="app-stage-container result-dashboard">
      {/* ① 결과 상단 1줄 요약 배너 */}
      <div className="verified-summary-banner">
        <span style={{ color: '#1ed760', marginRight: '4px' }}>●</span>{' '}
        {isEn
          ? 'Mapped your current rhyme flow and prepared word ideas to sharpen your demo bars'
          : '현재 살아있는 라임 결과 더 찰지게 다듬을 수 있는 추천 단어를 준비했어요'}
      </div>

      {/* 상단 네비게이션 바 */}
      <div className="report-nav-header">
        <button
          type="button"
          className="back-to-lounge-btn"
          onClick={() => setViewStep('input')}
        >
          {isEn ? '← Edit Demo Lyrics' : '← 데모 가사 수정 · 다시 넣기'}
        </button>

        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          <button
            type="button"
            onClick={handleCopyLyrics}
            style={{
              fontSize: '11.5px',
              fontWeight: 800,
              padding: '6px 11px',
              borderRadius: '999px',
              border: copied ? '1px solid rgba(30,215,96,0.55)' : '1px solid rgba(255,255,255,0.14)',
              background: copied ? 'rgba(30,215,96,0.16)' : 'rgba(255,255,255,0.05)',
              color: copied ? '#1ed760' : '#e4e4e7',
              cursor: 'pointer',
              transition: 'all 0.15s ease',
            }}
          >
            {copied ? (isEn ? 'Copied ✓' : '복사됨 ✓') : (isEn ? 'Copy All' : '가사 복사')}
          </button>

          {hubEmbedded && (
            <button
              type="button"
              onClick={() => {
                const trimmed = lyrics.trim();
                if (!trimmed) return;
                if (isSampleLyricsText(trimmed, ALL_SAMPLE_LYRICS)) {
                  toast.info(
                    isEn
                      ? 'Sample lyrics cannot be sent to Release. Enter your own lyrics first!'
                      : '샘플 가사입니다. 직접 작성한 가사를 입력하면 릴리즈로 보낼 수 있어요!'
                  );
                  return;
                }
                const safeFilename = buildSafeLyricsFilename(trimmed);
                const lyricsFile = new File([trimmed], safeFilename, {
                  type: 'text/plain;charset=utf-8',
                });
                enqueueFile('lyrics', lyricsFile, safeFilename);
                toast.success('가사를 릴리즈 대기열에 담았습니다.', {
                  action: { label: '릴리즈로 이동', onClick: () => navigate('/release') },
                });
              }}
              style={{
                fontSize: '11.5px',
                fontWeight: 800,
                padding: '6px 11px',
                borderRadius: '999px',
                border: '1px solid rgba(30,215,96,0.5)',
                background: 'rgba(30,215,96,0.14)',
                color: '#4ade80',
                cursor: 'pointer',
                transition: 'all 0.15s ease',
              }}
            >
              {isEn ? 'Send Lyrics to Release →' : '릴리즈 가사로 보내기 →'}
            </button>
          )}

          <span
            style={{
              fontSize: '11.5px',
              fontWeight: 850,
              color: '#1ed760',
              background: 'rgba(30, 215, 96, 0.1)',
              border: '1px solid rgba(30, 215, 96, 0.32)',
              padding: '6px 11px',
              borderRadius: '999px',
            }}
          >
            {result.active_bar_count}{isEn ? ' Bars' : '마디'}
          </span>
        </div>
      </div>

      {/* 2-1. 최상단: 내 가사 라임 흐름 & 업그레이드 맵 */}
      <div className="glass-panel" style={{ padding: '14px 16px', borderRadius: '14px', border: '1px solid rgba(255,255,255,0.1)' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '6px', marginBottom: '10px' }}>
          <div style={{ fontSize: '13.5px', fontWeight: 900, color: '#ffffff' }}>
            {isEn ? 'Demo Rhyme Flow & Upgrade Map' : '내 가사 라임 흐름 & 업그레이드 맵'}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={() => setShowGroupBadges((prev) => !prev)}
              style={{
                fontSize: '10.5px',
                fontWeight: 800,
                padding: '3px 9px',
                borderRadius: '999px',
                border: showGroupBadges ? '1px solid rgba(30,215,96,0.45)' : '1px solid rgba(255,255,255,0.12)',
                background: showGroupBadges ? 'rgba(30,215,96,0.12)' : 'rgba(255,255,255,0.035)',
                color: showGroupBadges ? '#1ed760' : '#a1a1aa',
                cursor: 'pointer',
              }}
            >
              {isEn
                ? `A·B Badges ${showGroupBadges ? 'ON' : 'OFF'}`
                : `A·B 배지 ${showGroupBadges ? 'ON' : 'OFF'}`}
            </button>
            <span style={{ fontSize: '11px', color: '#71717a' }}>
              {isEn
                ? 'Tap any bar to test rhyme word ideas or edit the line below'
                : '다듬고 싶은 마디를 누르면 아래에서 추천 단어·직접 편집이 열립니다'}
            </span>
          </div>
        </div>

        {/* 점수 없는 스타일 & 가사 인용 플로우 코멘트 스트립 */}
        <div
          style={{
            padding: '8px 11px',
            borderRadius: '8px',
            background: 'rgba(255,255,255,0.03)',
            borderLeft: '2.5px solid #1ed760',
            marginBottom: '10px',
            display: 'flex',
            flexDirection: 'column',
            gap: '3px',
          }}
        >
          <span
            style={{
              fontSize: '11.5px',
              fontWeight: 900,
              color: '#1ed760',
            }}
          >
            {result?.rhyme_style || (isEn ? 'Narrative Groove Flow' : '서사 · 리듬 중심 플로우')}
          </span>
          <span style={{ fontSize: '12px', fontWeight: 550, color: '#d4d4d8', lineHeight: 1.45 }}>
            {result?.rhyme_comment ||
              (isEn
                ? 'Your current rhyme layout is mapped below — tap any bar you want to punch up and try word suggestions.'
                : '입력하신 데모 가사의 라임 결을 정리했어요. 더 살려보고 싶은 마디를 눌러 추천 단어를 바로 대입해 보세요.')}
          </span>
          {result?.subtle_hint && (
            <span style={{ fontSize: '11.5px', color: '#9ca3af', lineHeight: 1.45, marginTop: '2px' }}>
              {result.subtle_hint}
            </span>
          )}
        </div>

        {/* 9~16마디 풀벌스 구간 필터 */}
        {(result.bars?.length || 0) > 8 && (
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap', marginBottom: '9px' }}>
            {[
              { id: 'all', label: isEn ? `All ${result.active_bar_count}` : `전체 ${result.active_bar_count}마디` },
              { id: 'first8', label: isEn ? 'Bars 1–8' : '1~8마디' },
              { id: 'second8', label: isEn ? `Bars 9–${result.active_bar_count}` : `9~${result.active_bar_count}마디` },
            ].map((tab) => {
              const active = barRangeFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setBarRangeFilter(tab.id)}
                  style={{
                    fontSize: '11px',
                    fontWeight: 700,
                    padding: '4px 10px',
                    borderRadius: '8px',
                    border: active ? '1px solid rgba(30,215,96,0.45)' : '1px solid rgba(255,255,255,0.1)',
                    background: active ? '#0d2918' : '#16161d',
                    color: active ? '#4ade80' : '#a1a1aa',
                    cursor: 'pointer',
                  }}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        )}

        {/* 라임 그룹 모음 설계도 칩 ([ㅏ-ㅕ-ㅣ] 자격이 됐어 · 가격이 세서) */}
        {Array.isArray(result.rhyme_groups) && result.rhyme_groups.length > 0 && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px', marginBottom: '10px' }}>
            {result.rhyme_groups.map((grp) => (
              <div
                key={grp.group_id}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  fontSize: '11px',
                  padding: '3px 8px',
                  borderRadius: '999px',
                  background: 'rgba(255,255,255,0.035)',
                  border: '1px solid rgba(255,255,255,0.08)',
                  color: '#f4f4f5',
                }}
              >
                <span
                  style={{
                    width: '7px',
                    height: '7px',
                    borderRadius: '50%',
                    background: grp.color,
                    flexShrink: 0,
                  }}
                />
                <strong style={{ color: grp.color, fontWeight: 850 }}>
                  {showGroupBadges ? `${grp.label} · ` : ''}
                  {grp.vowel_pattern ? `[${grp.vowel_pattern}]` : ''}
                </strong>
                <span style={{ color: '#d4d4d8' }}>
                  {(grp.examples || []).slice(0, 2).join(' · ')}
                </span>
              </div>
            ))}
          </div>
        )}

        <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
          {visibleBars.map((bar) => {
            const isSelected = selectedBarIdx === bar.line_index;
            const isEditing = editingBarIdx === bar.line_index;
            const showHalfDivider = barRangeFilter === 'all' && bar.line_index === 8 && (result.bars?.length || 0) > 8;

            return (
              <React.Fragment key={bar.line_index}>
                {showHalfDivider && (
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '8px',
                      margin: '5px 2px 3px',
                      fontSize: '10.5px',
                      fontWeight: 800,
                      color: '#71717a',
                    }}
                  >
                    <span style={{ flex: 1, height: '1px', background: 'rgba(255,255,255,0.08)' }} />
                    <span>
                      {isEn
                        ? `Bars 9–${result.active_bar_count} · Second Half`
                        : `9~${result.active_bar_count}마디 · 벌스 후반부`}
                    </span>
                    <span style={{ flex: 1, height: '1px', background: 'rgba(255,255,255,0.08)' }} />
                  </div>
                )}
                <div
                  role="button"
                  tabIndex={0}
                  onClick={() => {
                    setSelectedBarIdx(bar.line_index);
                    if (editingBarIdx !== null && editingBarIdx !== bar.line_index) {
                      handleCancelInlineEdit();
                    }
                  }}
                  onKeyDown={(e) => {
                    if (e.target !== e.currentTarget) return;
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setSelectedBarIdx(bar.line_index);
                      if (editingBarIdx !== null && editingBarIdx !== bar.line_index) {
                        handleCancelInlineEdit();
                      }
                    }
                  }}
                  style={{
                    width: '100%',
                    boxSizing: 'border-box',
                    textAlign: 'left',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: '8px',
                    padding: '9px 11px',
                    borderRadius: '10px',
                    cursor: 'pointer',
                    background: isSelected
                      ? 'rgba(30,215,96,0.08)'
                      : 'rgba(255,255,255,0.02)',
                    border: isSelected
                      ? '1px solid rgba(30,215,96,0.55)'
                      : bar.has_wildcard
                        ? '1px dashed rgba(245,158,11,0.5)'
                        : '1px solid rgba(255,255,255,0.06)',
                    color: '#f4f4f5',
                    transition: 'all 0.14s ease',
                    outline: 'none',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '9px', minWidth: 0, flex: 1 }}>
                    <span
                      style={{
                        fontSize: '10.5px',
                        fontWeight: 850,
                        color: bar.group_color || '#71717a',
                        minWidth: '18px',
                        flexShrink: 0,
                        fontVariantNumeric: 'tabular-nums',
                      }}
                    >
                      {String(bar.line_index + 1).padStart(2, '0')}
                    </span>

                    {isEditing ? (
                      <input
                        type="text"
                        autoFocus
                        value={editingText}
                        onChange={(e) => setEditingText(e.target.value)}
                        onClick={(e) => e.stopPropagation()}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleSaveInlineEdit(bar.line_index);
                          } else if (e.key === 'Escape') {
                            e.preventDefault();
                            handleCancelInlineEdit();
                          }
                        }}
                        aria-label={isEn ? `Edit bar ${bar.line_index + 1}` : `${bar.line_index + 1}번 마디 수정`}
                        style={{
                          flex: 1,
                          minWidth: 0,
                          fontSize: '13.5px',
                          lineHeight: 1.45,
                          padding: '4px 8px',
                          borderRadius: '7px',
                          border: '1px solid rgba(30,215,96,0.55)',
                          background: 'rgba(0,0,0,0.48)',
                          color: '#ffffff',
                          outline: 'none',
                        }}
                      />
                    ) : (
                      <span style={{ fontSize: '13.5px', lineHeight: 1.55, wordBreak: 'keep-all', whiteSpace: 'pre-wrap' }}>
                        {renderHighlightedBar(bar.text, bar.spans, showGroupBadges, isEn)}
                      </span>
                    )}
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '5px', flexShrink: 0 }}>
                    {isEditing ? (
                      <>
                        <button
                          type="button"
                          disabled={loading}
                          onClick={(e) => {
                            e.stopPropagation();
                            handleSaveInlineEdit(bar.line_index);
                          }}
                          style={{
                            fontSize: '10.5px',
                            fontWeight: 850,
                            padding: '3px 9px',
                            borderRadius: '999px',
                            border: '1px solid #1ed760',
                            background: '#1ed760',
                            color: '#04130a',
                            cursor: loading ? 'wait' : 'pointer',
                          }}
                        >
                          {isEn ? 'Save' : '적용'}
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleCancelInlineEdit();
                          }}
                          style={{
                            fontSize: '10.5px',
                            fontWeight: 800,
                            padding: '3px 8px',
                            borderRadius: '999px',
                            border: '1px solid rgba(255,255,255,0.16)',
                            background: 'rgba(255,255,255,0.06)',
                            color: '#a1a1aa',
                            cursor: 'pointer',
                          }}
                        >
                          {isEn ? 'Cancel' : '취소'}
                        </button>
                      </>
                    ) : (
                      <>
                        {bar.has_wildcard && (
                          <span style={{ fontSize: '9.5px', fontWeight: 800, padding: '1px 6px', borderRadius: '6px', background: 'rgba(245,158,11,0.14)', border: '1px solid rgba(245,158,11,0.35)', color: '#fbbf24' }}>
                            {isEn ? '? Pick' : '? 단어추천'}
                          </span>
                        )}
                        {isSelected && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleStartInlineEdit(bar);
                            }}
                            style={{
                              fontSize: '10.5px',
                              fontWeight: 800,
                              padding: '2px 8px',
                              borderRadius: '999px',
                              border: '1px solid rgba(255,255,255,0.18)',
                              background: 'rgba(255,255,255,0.07)',
                              color: '#d4d4d8',
                              cursor: 'pointer',
                            }}
                          >
                            {isEn ? 'Edit Line' : '가사 편집'}
                          </button>
                        )}
                        <span
                          style={{
                            fontSize: '11px',
                            fontWeight: 700,
                            color: '#71717a',
                            fontVariantNumeric: 'tabular-nums',
                          }}
                        >
                          {bar.syllable_count}{isEn ? ' syl' : '음절'}
                        </span>
                      </>
                    )}
                  </div>
                </div>
              </React.Fragment>
            );
          })}
        </div>

        {/* 💡 더 살려볼 수 있는 마디 보기 (선택적 영감 포인트) */}
        {Array.isArray(result.upgrade_spots) && result.upgrade_spots.length > 0 && (
          !showOptionalIdeas ? (
            <div style={{ marginTop: '10px', display: 'flex', justifyContent: 'flex-start' }}>
              <button
                type="button"
                onClick={() => setShowOptionalIdeas(true)}
                style={{
                  fontSize: '11.5px',
                  fontWeight: 800,
                  padding: '6px 12px',
                  borderRadius: '999px',
                  border: '1px solid rgba(255,255,255,0.14)',
                  background: '#16161d',
                  color: '#d4d4d8',
                  cursor: 'pointer',
                }}
              >
                {isEn
                  ? `Bars You Can Upgrade Further (${result.upgrade_spots.length})`
                  : `더 살려볼 수 있는 마디 보기 (${result.upgrade_spots.length})`}
              </button>
            </div>
          ) : (
            <div
              style={{
                marginTop: '10px',
                padding: '10px 12px',
                borderRadius: '10px',
                background: '#0d0d11',
                border: '1px solid rgba(255,255,255,0.08)',
                display: 'flex',
                flexDirection: 'column',
                gap: '7px',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                <div style={{ fontSize: '12px', fontWeight: 800, color: '#4ade80' }}>
                  {isEn ? 'Spots Where You Can Push the Rhyme Tighter' : '여기서 라임을 한층 더 살려볼 수 있어요'}
                </div>
                {!hasWildcard && (
                  <button
                    type="button"
                    onClick={() => setShowOptionalIdeas(false)}
                    style={{
                      fontSize: '10.5px',
                      fontWeight: 800,
                      padding: '2px 8px',
                      borderRadius: '999px',
                      border: '1px solid rgba(255,255,255,0.14)',
                      background: 'rgba(255,255,255,0.04)',
                      color: '#a1a1aa',
                      cursor: 'pointer',
                    }}
                  >
                    {isEn ? 'Hide' : '접기'}
                  </button>
                )}
              </div>
              {result.upgrade_spots.map((spot) => (
                <div
                  key={`${spot.bar_index}_${spot.tag}`}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: '10px',
                    flexWrap: 'wrap',
                    padding: '8px 10px',
                    borderRadius: '9px',
                    background: 'rgba(0,0,0,0.3)',
                    border: '1px solid rgba(255,255,255,0.07)',
                  }}
                >
                  <div style={{ flex: 1, minWidth: '210px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap', marginBottom: '3px' }}>
                      <span
                        style={{
                          fontSize: '10px',
                          fontWeight: 800,
                          padding: '2px 7px',
                          borderRadius: '6px',
                          background: '#0d2918',
                          color: '#4ade80',
                          border: '1px solid rgba(30,215,96,0.32)',
                        }}
                      >
                        {String(spot.bar_index + 1).padStart(2, '0')} · {spot.tag}
                      </span>
                      {spot.target_vowel && (
                        <span style={{ fontSize: '10.5px', fontWeight: 700, color: '#a1a1aa' }}>
                          [{spot.target_vowel}]
                        </span>
                      )}
                    </div>
                    <div style={{ fontSize: '12px', color: '#e4e4e7', lineHeight: 1.45 }}>
                      {spot.aha_message}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleJumpToSuggestions(spot.bar_index)}
                    style={{
                      fontSize: '11px',
                      fontWeight: 800,
                      padding: '6px 11px',
                      borderRadius: '8px',
                      border: '1px solid rgba(30,215,96,0.4)',
                      background: '#0d2918',
                      color: '#4ade80',
                      cursor: 'pointer',
                      flexShrink: 0,
                    }}
                  >
                    {isEn ? `See Words for Bar ${spot.bar_index + 1} ↓` : `${spot.bar_index + 1}번 마디 추천 단어 보기 ↓`}
                  </button>
                </div>
              ))}
            </div>
          )
        )}
      </div>

      {/* 2-2. 중단: 선택된 마디 더 찰진 라임 단어 추천 & 대입 패널 */}
      {selectedBar && Array.isArray(selectedBar.suggestions) && selectedBar.suggestions.length > 0 && (
        <div
          ref={suggestionCardRef}
          className="glass-panel"
          style={{
            padding: '15px 17px',
            borderRadius: '14px',
            background: '#121216',
            border: '1px solid rgba(30,215,96,0.28)',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '8px', marginBottom: '10px' }}>
            <div>
              <div style={{ fontSize: '13.5px', fontWeight: 900, color: '#ffffff' }}>
                {isEn
                  ? `Bar ${selectedBar.line_index + 1} · Rhyme Upgrade Word Ideas`
                  : `${selectedBar.line_index + 1}번 마디 · 더 찰진 라임 추천 단어`}
              </div>
              <div style={{ fontSize: '11.5px', color: '#4ade80', marginTop: '3px' }}>
                {selectedBar.reranked
                  ? isEn
                    ? `Matched Groove: ${localizeAnchorLabel(selectedBar.anchor_label, true)} · Ranked by phonetic & rhythm fit`
                    : `맞춤 운율: ${localizeAnchorLabel(selectedBar.anchor_label, false)} · 벌스 흐름(소리·박자) 기준 순위 정렬`
                  : isEn
                    ? `Matched Groove: ${localizeAnchorLabel(selectedBar.anchor_label, true)} · Tap a word to swap or refine the ending`
                    : `맞춤 운율: ${localizeAnchorLabel(selectedBar.anchor_label, false)} · 단어를 눌러 대입해 보거나 어미를 편하게 다듬어 보세요`}
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
              <div
                style={{
                  display: 'inline-flex',
                  padding: '2px',
                  borderRadius: '999px',
                  background: 'rgba(0,0,0,0.4)',
                  border: '1px solid rgba(255,255,255,0.12)',
                }}
              >
                {[
                  { id: 'replace', label: isEn ? '1-Tap Swap' : '바로 대입' },
                  { id: 'edit', label: isEn ? 'Edit Ending' : '어미 직접 다듬기' },
                ].map((m) => {
                  const active = swapMode === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setSwapMode(m.id)}
                      style={{
                        padding: '3px 9px',
                        borderRadius: '999px',
                        border: 'none',
                        background: active ? 'rgba(30,215,96,0.22)' : 'transparent',
                        color: active ? '#1ed760' : '#a1a1aa',
                        fontSize: '10.5px',
                        fontWeight: 850,
                        cursor: 'pointer',
                      }}
                    >
                      {m.label}
                    </button>
                  );
                })}
              </div>

              {undoLyrics && (
                <button
                  type="button"
                  onClick={handleUndo}
                  style={{
                    padding: '5px 11px',
                    borderRadius: '999px',
                    border: '1px solid rgba(255,255,255,0.2)',
                    background: 'rgba(0,0,0,0.45)',
                    color: '#e4e4e7',
                    fontSize: '11px',
                    fontWeight: 800,
                    cursor: 'pointer',
                  }}
                >
                  {isEn ? 'Undo' : '직전 되돌리기'}
                </button>
              )}
            </div>
          </div>

          {/* 대상 마디 전환 칩 */}
          <div style={{ display: 'flex', gap: '5px', flexWrap: 'wrap', marginBottom: '10px' }}>
            {(result.bars || []).map((bar) => {
              const active = selectedBar.line_index === bar.line_index;
              const needsAttention = bar.has_wildcard;
              return (
                <button
                  key={bar.line_index}
                  type="button"
                  onClick={() => setSelectedBarIdx(bar.line_index)}
                  style={{
                    padding: '3px 9px',
                    borderRadius: '999px',
                    fontSize: '11px',
                    fontWeight: 850,
                    cursor: 'pointer',
                    background: active
                      ? '#1ed760'
                      : needsAttention
                        ? 'rgba(245,158,11,0.14)'
                        : '#16161d',
                    color: active ? '#04130a' : needsAttention ? '#fbbf24' : '#a1a1aa',
                    border: active
                      ? '1px solid #1ed760'
                      : needsAttention
                        ? '1px solid rgba(245,158,11,0.4)'
                        : '1px solid rgba(255,255,255,0.1)',
                  }}
                >
                  {String(bar.line_index + 1).padStart(2, '0')}
                  {bar.has_wildcard ? ' ?' : ''}
                </button>
              );
            })}
          </div>

          {/* 현재 선택된 마디 미리보기 & 인라인 어미 다듬기 */}
          <div
            style={{
              fontSize: '12.5px',
              color: '#e4e4e7',
              background: 'rgba(0,0,0,0.34)',
              border: editingBarIdx === selectedBar.line_index ? '1px solid rgba(30,215,96,0.55)' : '1px solid rgba(255,255,255,0.08)',
              borderRadius: '9px',
              padding: '8px 11px',
              marginBottom: '10px',
              lineHeight: 1.45,
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: '8px',
              flexWrap: 'wrap',
            }}
          >
            {editingBarIdx === selectedBar.line_index ? (
              <>
                <input
                  type="text"
                  autoFocus
                  value={editingText}
                  onChange={(e) => setEditingText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleSaveInlineEdit(selectedBar.line_index);
                    } else if (e.key === 'Escape') {
                      e.preventDefault();
                      handleCancelInlineEdit();
                    }
                  }}
                  aria-label={isEn ? `Edit bar ${selectedBar.line_index + 1}` : `${selectedBar.line_index + 1}번 마디 어미 수정`}
                  style={{
                    flex: 1,
                    minWidth: '180px',
                    fontSize: '13px',
                    padding: '4px 8px',
                    borderRadius: '7px',
                    border: '1px solid rgba(30,215,96,0.45)',
                    background: 'rgba(0,0,0,0.5)',
                    color: '#ffffff',
                    outline: 'none',
                  }}
                />
                <div style={{ display: 'flex', gap: '5px', flexShrink: 0 }}>
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => handleSaveInlineEdit(selectedBar.line_index)}
                    style={{
                      fontSize: '11px',
                      fontWeight: 850,
                      padding: '4px 10px',
                      borderRadius: '999px',
                      border: '1px solid #1ed760',
                      background: '#1ed760',
                      color: '#04130a',
                      cursor: loading ? 'wait' : 'pointer',
                    }}
                  >
                    {isEn ? 'Apply' : '적용'}
                  </button>
                  <button
                    type="button"
                    onClick={handleCancelInlineEdit}
                    style={{
                      fontSize: '11px',
                      fontWeight: 800,
                      padding: '4px 9px',
                      borderRadius: '999px',
                      border: '1px solid rgba(255,255,255,0.18)',
                      background: 'rgba(255,255,255,0.06)',
                      color: '#a1a1aa',
                      cursor: 'pointer',
                    }}
                  >
                    {isEn ? 'Cancel' : '취소'}
                  </button>
                </div>
              </>
            ) : (
              <>
                <span style={{ flex: 1, minWidth: '180px' }}>“{selectedBar.text}”</span>
                <button
                  type="button"
                  onClick={() => handleStartInlineEdit(selectedBar)}
                  style={{
                    fontSize: '10.5px',
                    fontWeight: 800,
                    padding: '3px 9px',
                    borderRadius: '999px',
                    border: '1px solid rgba(255,255,255,0.16)',
                    background: 'rgba(255,255,255,0.06)',
                    color: '#d4d4d8',
                    cursor: 'pointer',
                    flexShrink: 0,
                  }}
                >
                  {isEn ? 'Edit Line' : '직접 다듬기'}
                </button>
              </>
            )}
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
            {selectedBar.suggestions.map((word, idx) => {
              const detail = Array.isArray(selectedBar.suggestion_details)
                ? selectedBar.suggestion_details.find((d) => d && d.word === word)
                : null;
              const fitTier = detail?.fit_tier || 'match';
              const fitLabel = detail?.fit_label || '';
              const delta = Number(detail?.delta || 0);
              const isStrong = idx < 2 && fitTier === 'strong';
              const showBadge = idx < 2 && Boolean(fitLabel);
              const isGood = fitTier === 'good';
              const isRhythm = fitTier === 'rhythm';
              const chipTitle = detail
                ? delta > 0
                  ? isEn
                    ? `Estimated verse fit improvement: +${delta.toFixed(1)}`
                    : `벌스 대입 시 소리·박자 밀착도 예상 상승 (+${delta.toFixed(1)})`
                  : isRhythm
                    ? isEn
                      ? 'Helps balance bar syllable flow'
                      : '마디 음절 길이를 균형 있게 맞춰 주는 후보'
                    : undefined
                : undefined;

              return (
                <button
                  key={word}
                  type="button"
                  disabled={loading}
                  title={chipTitle}
                  onClick={() => handleApplySuggestion(selectedBar.line_index, word)}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    padding: showBadge ? '7px 12px' : '8px 14px',
                    borderRadius: '999px',
                    border: isStrong
                      ? '1px solid rgba(30,215,96,0.75)'
                      : '1px solid rgba(30,215,96,0.45)',
                    background: isStrong
                      ? 'rgba(30,215,96,0.2)'
                      : 'rgba(30,215,96,0.12)',
                    color: '#1ed760',
                    fontSize: '12.5px',
                    fontWeight: 900,
                    cursor: loading ? 'wait' : 'pointer',
                    opacity: loading ? 0.65 : 1,
                  }}
                >
                  <span>+ {word}</span>
                  {showBadge && (
                    <span
                      style={{
                        fontSize: '9.5px',
                        fontWeight: 800,
                        padding: '1.5px 6px',
                        borderRadius: '999px',
                        background: isStrong
                          ? 'rgba(30,215,96,0.25)'
                          : isGood
                            ? 'rgba(56,189,248,0.18)'
                            : 'rgba(255,255,255,0.1)',
                        color: isStrong
                          ? '#86efac'
                          : isGood
                            ? '#7dd3fc'
                            : '#e4e4e7',
                        lineHeight: 1.35,
                      }}
                    >
                      {fitLabel}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
          <div style={{ fontSize: '10.5px', color: '#71717a', marginTop: '8px', lineHeight: 1.4 }}>
            {isEn
              ? 'Rankings optimize sound & syllable flow rather than lyric meaning.'
              : '추천 순위는 가사 의미가 아닌 발음 밀착도와 박자 균형 기준입니다.'}
          </div>
        </div>
      )}
    </div>
  );
}
