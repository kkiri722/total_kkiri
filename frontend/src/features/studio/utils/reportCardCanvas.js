import { getKeyName } from './studioConstants';

function sanitizeAccentColor(color, fallback = '#4ade80') {
  const c = String(color || '').trim().toLowerCase();
  if (
    !c ||
    c === '#8b5cf6' ||
    c === '#a855f7' ||
    c === '#c084fc' ||
    c === '#d8b4fe' ||
    c === '#9333ea' ||
    c === '#7c3aed'
  ) {
    return fallback;
  }
  return color;
}

function cleanPrimaryActionFix(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  // Split at secondary step arrow if it contains "1) ... -> 2) ..." so PNG card stays crisp and readable
  const parts = s.split(/\s*(?:→|->)\s*/).filter(Boolean);
  const first = parts[0].replace(/^1\)\s*/, '').trim();
  if (parts.length >= 2) {
    const second = parts[1].replace(/^2\)\s*/, '').trim();
    return `${first} · ${second}`;
  }
  return first;
}

export async function exportSingleAnalysisReportCard({
  result,
  lang = 'ko',
  hitProbPercent = 0,
  detectedGenreStr = 'K-POP',
  genreConf = 92,
  tierTheme = null,
  doctorImps = [],
}) {
  const isEn = lang === 'en';
  const activeCoachEntry = result?.deep_coach_by_lang?.[lang] || result?.deep_coach || null;
  const activeCoaching = activeCoachEntry?.coaching || null;
  const hasDeepCoach = Boolean(
    activeCoaching &&
      (activeCoaching.headline ||
        (Array.isArray(activeCoaching.timecode_notes) &&
          activeCoaching.timecode_notes.length > 0)),
  );

  const W = 1080;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = 100;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable');
  const FONT = '"Pretendard", "Malgun Gothic", "Apple SD Gothic Neo", sans-serif';
  const MONO = '"JetBrains Mono", "SFMono-Regular", Consolas, "Pretendard", monospace';

  const roundRect = (x, y, w, h, r, fill, stroke, lineW = 1) => {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
    if (fill) {
      ctx.fillStyle = fill;
      ctx.fill();
    }
    if (stroke) {
      ctx.lineWidth = lineW;
      ctx.strokeStyle = stroke;
      ctx.stroke();
    }
  };

  const fitText = (text, maxW) => {
    const s = String(text || '');
    if (!s || ctx.measureText(s).width <= maxW) return s;
    let lo = 0;
    let hi = s.length;
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      if (ctx.measureText(`${s.slice(0, mid)}…`).width <= maxW) {
        lo = mid;
      } else {
        hi = mid - 1;
      }
    }
    return lo > 0 ? `${s.slice(0, lo)}…` : '…';
  };

  const wrapLines = (text, maxW, maxLines = 2) => {
    const words = String(text || '').trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) return [];
    const lines = [];
    let current = '';
    for (let i = 0; i < words.length; i += 1) {
      const word = words[i];
      const candidate = current ? `${current} ${word}` : word;
      if (ctx.measureText(candidate).width <= maxW) {
        current = candidate;
        continue;
      }
      if (!current) {
        if (lines.length === maxLines - 1) {
          lines.push(fitText(words.slice(i).join(' '), maxW));
          return lines;
        }
        const chunk = fitText(word, maxW).replace(/…$/, '');
        lines.push(chunk || word.slice(0, 1));
        const rest = word.slice((chunk || word.slice(0, 1)).length);
        if (rest) words.splice(i + 1, 0, rest);
        current = '';
        continue;
      }
      if (lines.length === maxLines - 1) {
        lines.push(fitText([current, ...words.slice(i)].join(' '), maxW));
        return lines;
      }
      lines.push(current);
      current = word;
      if (ctx.measureText(current).width > maxW && lines.length === maxLines - 1) {
        lines.push(fitText(words.slice(i).join(' '), maxW));
        return lines;
      }
    }
    if (current) lines.push(fitText(current, maxW));
    return lines.slice(0, maxLines);
  };

  const imps = Array.isArray(doctorImps) ? doctorImps.slice(0, 3) : [];
  const scoreY = 232;
  const scoreH = 142;
  const specY = 392;
  const specH = 92;
  const doctorY = 502;
  const itemH = 74;
  const itemGap = 10;
  const itemsBlockH =
    imps.length === 0 ? 70 : imps.length * itemH + (imps.length - 1) * itemGap;
  const doctorH = 56 + itemsBlockH + (hasDeepCoach ? 20 : 44);

  // Deep Coach dynamic height calculation (rendered only when completed)
  let coachLayout = null;
  const coachY = doctorY + doctorH + 18;
  let coachH = 0;
  if (hasDeepCoach) {
    const dawBadgeText = isEn ? 'FULL-TRACK AUDIT' : '전곡 정밀 청취';

    ctx.font = `700 15.5px ${FONT}`;
    const headlineLines = wrapLines(activeCoaching.headline || '', W - 196, 2);
    const headlineBoxH = headlineLines.length > 0 ? 22 + headlineLines.length * 24 : 0;

    const coachNotes = (
      Array.isArray(activeCoaching.timecode_notes) ? activeCoaching.timecode_notes : []
    ).slice(0, 4);
    const hasActionFixInNotes = coachNotes.some((n) => Boolean(n?.action_fix));
    const noteRowH = hasActionFixInNotes ? 58 : 38;
    const noteGap = 8;
    const notesBlockH =
      coachNotes.length > 0
        ? 24 + coachNotes.length * noteRowH + (coachNotes.length - 1) * noteGap
        : 0;

    const rel = activeCoaching.release_action || null;
    const releaseRows = [];
    if (rel?.mastering_target) {
      releaseRows.push({
        label: isEn ? 'MASTER TARGET  ' : '마스터링 타겟  ',
        labelColor: '#4ade80',
        text: String(rel.mastering_target),
      });
    }
    if (rel?.shortform_cut_strategy) {
      releaseRows.push({
        label: isEn ? '15s SHORT-FORM  ' : '15초 숏폼  ',
        labelColor: '#a1a1aa',
        text: String(rel.shortform_cut_strategy),
      });
    }
    const releaseBoxH = releaseRows.length > 0 ? 22 + releaseRows.length * 24 : 0;

    const blocks = [];
    if (headlineBoxH > 0) blocks.push(headlineBoxH);
    if (notesBlockH > 0) blocks.push(notesBlockH);
    if (releaseBoxH > 0) blocks.push(releaseBoxH);

    const contentH =
      blocks.reduce((acc, h) => acc + h, 0) + Math.max(0, blocks.length - 1) * 14;
    coachH = 56 + contentH + 20;
    coachLayout = {
      dawBadgeText,
      headlineLines,
      headlineBoxH,
      coachNotes,
      hasActionFixInNotes,
      noteRowH,
      noteGap,
      notesBlockH,
      releaseRows,
      releaseBoxH,
    };
  }

  const qrY = hasDeepCoach ? coachY + coachH + 18 : doctorY + doctorH + 18;
  const qrH = 148;
  const H = qrY + qrH + 48;

  canvas.height = H;

  // 1. Obsidian base canvas + single subtle emerald top-left ambient glow (NO purple!)
  ctx.fillStyle = '#09090b';
  ctx.fillRect(0, 0, W, H);
  const g1 = ctx.createRadialGradient(180, 90, 10, 180, 90, 480);
  g1.addColorStop(0, 'rgba(30, 215, 96, 0.10)');
  g1.addColorStop(1, 'rgba(9, 9, 11, 0)');
  ctx.fillStyle = g1;
  ctx.fillRect(0, 0, W, H);

  // Outer Pro Studio Card (#121216)
  roundRect(28, 28, W - 56, H - 56, 24, '#121216', 'rgba(255, 255, 255, 0.08)', 1.5);

  // 2. Header (mascot + KKIRI the plug wordmark + genre pill)
  try {
    const mascot = await new Promise((res, rej) => {
      const im = new Image();
      im.crossOrigin = 'anonymous';
      im.onload = () => res(im);
      im.onerror = rej;
      im.src = '/icon-192.png';
    });
    ctx.save();
    ctx.beginPath();
    ctx.arc(88, 86, 26, 0, Math.PI * 2);
    ctx.clip();
    ctx.drawImage(mascot, 62, 60, 52, 52);
    ctx.restore();
    ctx.beginPath();
    ctx.arc(88, 86, 26, 0, Math.PI * 2);
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
    ctx.stroke();
  } catch {
    // ignore missing mascot icon
  }

  ctx.textAlign = 'left';
  ctx.fillStyle = '#ffffff';
  ctx.font = `900 25px ${FONT}`;
  const brandMain = 'KKIRI ';
  ctx.fillText(brandMain, 128, 81);
  const brandMainW = ctx.measureText(brandMain).width;
  ctx.fillStyle = '#1ed760';
  ctx.font = `800 22px ${FONT}`;
  ctx.fillText('the plug', 128 + brandMainW, 81);

  ctx.fillStyle = '#a1a1aa';
  ctx.font = `700 13px ${MONO}`;
  ctx.fillText('48kHz DSP · RELEASE SCORE REPORT', 128, 105);

  const gBadgeText = `${detectedGenreStr} · ${genreConf}%`;
  ctx.font = `800 15px ${MONO}`;
  const gbW = Math.max(150, ctx.measureText(gBadgeText).width + 34);
  roundRect(W - 60 - gbW, 64, gbW, 42, 10, '#0d2918', 'rgba(30, 215, 96, 0.42)', 1.25);
  ctx.fillStyle = '#4ade80';
  ctx.textAlign = 'center';
  ctx.fillText(gBadgeText, W - 60 - gbW / 2, 90);
  ctx.textAlign = 'left';

  // Subtle header divider
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.07)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(60, 130);
  ctx.lineTo(W - 60, 130);
  ctx.stroke();

  // 3. Track title & verdict badge (sanitized from legacy purple)
  const trackTitle = (result.file_name || 'Untitled Track').replace(/\.[^/.]+$/, '');
  ctx.fillStyle = '#ffffff';
  ctx.font = `900 33px ${FONT}`;
  ctx.fillText(fitText(trackTitle, W - 128), 60, 174);

  const verdictColor = sanitizeAccentColor(tierTheme?.color, '#4ade80');
  const verdictText = tierTheme?.badge || (isEn ? 'AI Analysis Complete' : 'AI 분석 완료');
  ctx.font = `700 15px ${FONT}`;
  const vpW = Math.min(W - 140, ctx.measureText(verdictText).width + 26);
  roundRect(60, 188, vpW, 28, 7, 'rgba(30, 215, 96, 0.10)', 'rgba(30, 215, 96, 0.28)', 1);
  ctx.fillStyle = verdictColor;
  ctx.fillText(fitText(verdictText, vpW - 22), 73, 207);

  // 4. Dual score cards (Emerald RELEASE SCORE + Neutral Obsidian Sound Quality)
  const cardW = (W - 140) / 2;
  const leftML =
    result.dual_scores?.engine_a_score ??
    result.engine_a_score ??
    result.dual_brain?.left_brain_ml?.score ??
    hitProbPercent;
  const rightDL =
    result.dual_scores?.engine_b_score ??
    result.engine_b_score ??
    result.dual_brain?.right_brain_dl?.score ??
    72;
  const meter = result?.studio_metering || result?.extracted_features?.studio_metering || null;
  const intLufs = meter?.loudness_standard?.integrated_lufs;
  const tpVal = meter?.true_peak?.true_peak_dbtp;
  const hasMeterSummary =
    intLufs !== undefined && intLufs !== null && tpVal !== undefined && tpVal !== null;

  // Left Card: RELEASE SCORE
  roundRect(60, scoreY, cardW, scoreH, 16, '#0d0d11', 'rgba(30, 215, 96, 0.38)', 1.5);
  ctx.fillStyle = '#a1a1aa';
  ctx.font = `700 14px ${FONT}`;
  ctx.fillText(
    isEn
      ? 'RELEASE SCORE · Sound 70% + Structure 30%'
      : 'RELEASE SCORE · 사운드 70% + 작곡·편곡 30%',
    84,
    scoreY + 32,
  );
  ctx.fillStyle = '#1ed760';
  ctx.font = `900 52px ${MONO}`;
  const rsStr = `${hitProbPercent}`;
  ctx.fillText(rsStr, 84, scoreY + 94);
  const rsW = ctx.measureText(rsStr).width;
  ctx.fillStyle = '#4ade80';
  ctx.font = `800 22px ${FONT}`;
  ctx.fillText(isEn ? ' pts' : '점', 84 + rsW, scoreY + 92);

  // Clean progress bar inside left score card
  const barW = cardW - 48;
  roundRect(84, scoreY + 106, barW, 5, 3, 'rgba(255, 255, 255, 0.08)', null);
  roundRect(
    84,
    scoreY + 106,
    Math.max(8, Math.round((Math.min(100, Math.max(0, Number(hitProbPercent))) / 100) * barW)),
    5,
    3,
    '#1ed760',
    null,
  );
  ctx.fillStyle = '#d4d4d8';
  ctx.font = `600 13px ${FONT}`;
  ctx.fillText(
    isEn ? `Composition Reference: ${leftML} pts` : `작곡·편곡 참고 지표: ${leftML}점`,
    84,
    scoreY + 129,
  );

  // Right Card: Sound Quality (NO purple!)
  const rxPos = 60 + cardW + 20;
  roundRect(rxPos, scoreY, cardW, scoreH, 16, '#0d0d11', 'rgba(255, 255, 255, 0.10)', 1.5);
  ctx.fillStyle = '#a1a1aa';
  ctx.font = `700 14px ${FONT}`;
  ctx.fillText(
    isEn ? 'Sound Quality · 48kHz Deep Audio Scan' : '사운드 완성도 · 48kHz 청각 정밀 스캔',
    rxPos + 24,
    scoreY + 32,
  );
  ctx.fillStyle = '#ffffff';
  ctx.font = `900 52px ${MONO}`;
  const sqStr = `${rightDL}`;
  ctx.fillText(sqStr, rxPos + 24, scoreY + 94);
  const sqW = ctx.measureText(sqStr).width;
  ctx.fillStyle = '#a1a1aa';
  ctx.font = `800 22px ${FONT}`;
  ctx.fillText(isEn ? ' pts' : '점', rxPos + 24 + sqW, scoreY + 92);

  roundRect(rxPos + 24, scoreY + 106, barW, 5, 3, 'rgba(255, 255, 255, 0.08)', null);
  roundRect(
    rxPos + 24,
    scoreY + 106,
    Math.max(8, Math.round((Math.min(100, Math.max(0, Number(rightDL))) / 100) * barW)),
    5,
    3,
    '#4ade80',
    null,
  );
  ctx.fillStyle = hasMeterSummary ? '#4ade80' : '#a1a1aa';
  ctx.font = `600 13px ${MONO}`;
  ctx.fillText(
    hasMeterSummary
      ? `${Number(intLufs).toFixed(1)} LUFS · True Peak ${Number(tpVal) > 0 ? '+' : ''}${Number(tpVal).toFixed(1)} dBTP`
      : isEn
        ? '48kHz Deep Audio Fidelity'
        : '청각 정밀 스캔',
    rxPos + 24,
    scoreY + 129,
  );

  // 5. Key audio specs 4-column grid (#0d0d11)
  const f = result.extracted_features || {};
  const boxGap = 12;
  const boxW = (W - 120 - boxGap * 3) / 4;
  const loudPrimary =
    intLufs !== undefined && intLufs !== null
      ? `${Number(intLufs).toFixed(1)} LUFS`
      : `${f.loudness ?? '-'} dB`;
  const specs = isEn
    ? [
        ['TEMPO / KEY', `${f.tempo ?? '-'} BPM`, getKeyName(f.key, f.mode)],
        ['LOUDNESS', loudPrimary, `Energy ${Math.round((f.energy ?? 0.5) * 100)}%`],
        [
          'GROOVE / MOOD',
          `${Math.round((f.danceability ?? 0.5) * 100)}%`,
          `Valence ${Math.round((f.valence ?? 0.5) * 100)}%`,
        ],
        [
          '15s SHORT-FORM HOOK',
          result.viral_hook?.label || '0:45 ~ 1:00',
          `Viral ${result.viral_hook?.viral_score ?? 80}%`,
        ],
      ]
    : [
        ['템포 / 조성', `${f.tempo ?? '-'} BPM`, getKeyName(f.key, f.mode)],
        ['마스터링 음압', loudPrimary, `에너지 ${Math.round((f.energy ?? 0.5) * 100)}%`],
        [
          '그루브 / 밝기',
          `${Math.round((f.danceability ?? 0.5) * 100)}%`,
          `밝기 ${Math.round((f.valence ?? 0.5) * 100)}%`,
        ],
        [
          '15초 숏폼 훅',
          result.viral_hook?.label || '0:45 ~ 1:00',
          `타율 ${result.viral_hook?.viral_score ?? 80}%`,
        ],
      ];
  specs.forEach(([lbl, val1, val2], idx) => {
    const bx = 60 + idx * (boxW + boxGap);
    roundRect(
      bx,
      specY,
      boxW,
      specH,
      12,
      '#0d0d11',
      idx === 3 ? 'rgba(30, 215, 96, 0.24)' : 'rgba(255, 255, 255, 0.08)',
      1,
    );
    ctx.fillStyle = '#a1a1aa';
    ctx.font = `700 12.5px ${FONT}`;
    ctx.fillText(fitText(lbl, boxW - 28), bx + 16, specY + 26);
    ctx.fillStyle = idx === 3 ? '#4ade80' : '#ffffff';
    ctx.font = `800 19px ${MONO}`;
    ctx.fillText(fitText(val1, boxW - 28), bx + 16, specY + 55);
    ctx.fillStyle = '#71717a';
    ctx.font = `600 12.5px ${FONT}`;
    ctx.fillText(fitText(val2, boxW - 28), bx + 16, specY + 78);
  });

  // 6. AI Sound Doctor summary card
  roundRect(60, doctorY, W - 120, doctorH, 16, '#0d0d11', 'rgba(255, 255, 255, 0.08)', 1);
  // Leading emerald accent bar
  roundRect(80, doctorY + 21, 4, 16, 2, '#1ed760', null);
  ctx.fillStyle = '#ffffff';
  ctx.font = `800 16px ${FONT}`;
  ctx.fillText(
    isEn
      ? 'AI SOUND DOCTOR · KEY IMPROVEMENTS'
      : 'AI SOUND DOCTOR · 핵심 개선 포인트',
    92,
    doctorY + 35,
  );

  if (imps.length === 0) {
    roundRect(80, doctorY + 56, W - 160, 70, 12, '#0d2918', 'rgba(30, 215, 96, 0.3)', 1);
    ctx.fillStyle = '#4ade80';
    ctx.font = `700 15.5px ${FONT}`;
    ctx.fillText(
      fitText(
        isEn
          ? 'No urgent sonic bottlenecks detected — release-ready balance.'
          : '뚜렷한 음향 결함이 감지되지 않았습니다 (상업 발매 가능 밸런스)',
        W - 204,
      ),
      102,
      doctorY + 97,
    );
  } else {
    let fy = doctorY + 56;
    imps.forEach((imp, idx) => {
      roundRect(80, fy, W - 160, itemH, 12, '#141419', 'rgba(255, 255, 255, 0.07)', 1);

      const badgeLabel = String(imp.badge || (isEn ? 'TIP' : '제안'));
      const isUrgent = /필수|보완|FIX|WARN|PRIORITY/i.test(badgeLabel);
      const badgeFill = isUrgent ? 'rgba(245, 158, 11, 0.14)' : 'rgba(255, 255, 255, 0.06)';
      const badgeStroke = isUrgent ? 'rgba(245, 158, 11, 0.35)' : 'rgba(255, 255, 255, 0.14)';
      const badgeTextCol = isUrgent ? '#fbbf24' : '#d4d4d8';

      ctx.font = `800 12px ${FONT}`;
      const bW = Math.max(52, ctx.measureText(badgeLabel).width + 18);
      roundRect(96, fy + 14, bW, 24, 6, badgeFill, badgeStroke, 1);
      ctx.fillStyle = badgeTextCol;
      ctx.textAlign = 'center';
      ctx.fillText(badgeLabel, 96 + bW / 2, fy + 30);
      ctx.textAlign = 'left';

      let gainPillW = 0;
      if (imp.gain) {
        const gainStr = String(imp.gain);
        ctx.font = `700 12.5px ${FONT}`;
        gainPillW = Math.max(90, ctx.measureText(gainStr).width + 20);
        roundRect(
          W - 96 - gainPillW,
          fy + 14,
          gainPillW,
          24,
          6,
          '#0d2918',
          'rgba(30, 215, 96, 0.3)',
          1,
        );
        ctx.fillStyle = '#4ade80';
        ctx.textAlign = 'center';
        ctx.fillText(gainStr, W - 96 - gainPillW / 2, fy + 30);
        ctx.textAlign = 'left';
      }

      const lineX = 96 + bW + 10;
      const titleMaxW = Math.max(120, W - 112 - lineX - gainPillW);
      ctx.fillStyle = '#f4f4f5';
      ctx.font = `700 15px ${FONT}`;
      ctx.fillText(fitText(`${idx + 1}. ${imp.line}`, titleMaxW), lineX, fy + 32);

      if (imp.delta) {
        ctx.fillStyle = '#a1a1aa';
        ctx.font = `500 13px ${FONT}`;
        ctx.fillText(fitText(imp.delta, W - 208), 96, fy + 57);
      }
      fy += itemH + itemGap;
    });
  }

  if (!hasDeepCoach) {
    ctx.fillStyle = '#71717a';
    ctx.font = `600 13px ${FONT}`;
    ctx.fillText(
      fitText(
        isEn
          ? 'Full-track ear coaching & section fixes available via KKIRI Deep Coach'
          : '전곡 정밀 청취 & 구간별 실전 처방은 KKIRI Deep Coach에서 확인하세요',
        W - 168,
      ),
      80,
      doctorY + doctorH - 16,
    );
  }

  // 6.5. DEEP COACH section card (Zero purple — unified obsidian + emerald!)
  if (hasDeepCoach && coachLayout) {
    roundRect(60, coachY, W - 120, coachH, 16, '#0d0d11', 'rgba(30, 215, 96, 0.25)', 1.25);

    roundRect(80, coachY + 21, 4, 16, 2, '#1ed760', null);
    ctx.fillStyle = '#ffffff';
    ctx.font = `800 16px ${FONT}`;
    ctx.fillText(
      isEn ? 'DEEP COACH · KEY PRESCRIPTIONS' : 'DEEP COACH · 구간별 핵심 처방',
      92,
      coachY + 35,
    );

    ctx.font = `700 12px ${FONT}`;
    const badgeLabel = fitText(coachLayout.dawBadgeText, 210);
    const badgeW = Math.max(92, ctx.measureText(badgeLabel).width + 24);
    roundRect(W - 80 - badgeW, coachY + 15, badgeW, 26, 7, '#0d2918', 'rgba(30, 215, 96, 0.36)', 1);
    ctx.fillStyle = '#4ade80';
    ctx.textAlign = 'center';
    ctx.fillText(badgeLabel, W - 80 - badgeW / 2, coachY + 32);
    ctx.textAlign = 'left';

    let cy = coachY + 56;

    if (coachLayout.headlineBoxH > 0) {
      roundRect(80, cy, W - 160, coachLayout.headlineBoxH, 12, '#141419', 'rgba(255, 255, 255, 0.07)', 1);
      roundRect(80, cy + 8, 3.5, coachLayout.headlineBoxH - 16, 2, '#1ed760', null);
      ctx.fillStyle = '#f4f4f5';
      ctx.font = `700 15.5px ${FONT}`;
      coachLayout.headlineLines.forEach((line, lIdx) => {
        ctx.fillText(line, 98, cy + 28 + lIdx * 24);
      });
      cy += coachLayout.headlineBoxH + 14;
    }

    if (coachLayout.coachNotes.length > 0) {
      ctx.fillStyle = '#71717a';
      ctx.font = `700 12px ${FONT}`;
      ctx.fillText(isEn ? 'TIMECODE PRESCRIPTIONS' : '초 단위 핵심 처방 노트', 82, cy + 14);
      let ny = cy + 24;
      coachLayout.coachNotes.forEach((note) => {
        roundRect(80, ny, W - 160, coachLayout.noteRowH, 10, '#141419', 'rgba(255, 255, 255, 0.07)', 1);

        const tLabel = fitText(String(note?.time_label || '0:00'), 54);
        roundRect(92, ny + 8, 60, 22, 6, '#0d2918', 'rgba(30, 215, 96, 0.3)', 1);
        ctx.fillStyle = '#4ade80';
        ctx.font = `700 12px ${MONO}`;
        ctx.textAlign = 'center';
        ctx.fillText(tLabel, 92 + 30, ny + 23);
        ctx.textAlign = 'left';

        const rawTag = String(note?.tag || 'ARRANGEMENT_TIP').toUpperCase();
        const tagSpec =
          rawTag === 'KILLING_PART'
            ? {
                text: isEn ? 'KILLING' : '킬링파트',
                fill: 'rgba(30, 215, 96, 0.12)',
                stroke: 'rgba(30, 215, 96, 0.32)',
                col: '#4ade80',
              }
            : rawTag === 'MIX_BOTTLENECK'
              ? {
                  text: isEn ? 'MIX CHECK' : '믹스 체크',
                  fill: 'rgba(245, 158, 11, 0.14)',
                  stroke: 'rgba(245, 158, 11, 0.34)',
                  col: '#fbbf24',
                }
              : {
                  text: isEn ? 'ARRANGE' : '편곡 팁',
                  fill: 'rgba(255, 255, 255, 0.06)',
                  stroke: 'rgba(255, 255, 255, 0.14)',
                  col: '#d4d4d8',
                };

        ctx.font = `700 11.5px ${FONT}`;
        const tagW = Math.max(58, ctx.measureText(tagSpec.text).width + 16);
        const tagX = 160;
        roundRect(tagX, ny + 8, tagW, 22, 6, tagSpec.fill, tagSpec.stroke, 1);
        ctx.fillStyle = tagSpec.col;
        ctx.textAlign = 'center';
        ctx.fillText(tagSpec.text, tagX + tagW / 2, ny + 23);
        ctx.textAlign = 'left';

        let textX = tagX + tagW + 10;
        const secLabel = String(note?.section_label || '').trim();
        if (secLabel) {
          ctx.fillStyle = '#ffffff';
          ctx.font = `700 13px ${FONT}`;
          const secFit = fitText(secLabel, 140);
          ctx.fillText(secFit, textX, ny + 23);
          textX += ctx.measureText(secFit).width + 10;
        }
        const commentMaxW = Math.max(100, W - 96 - textX);
        ctx.fillStyle = '#a1a1aa';
        ctx.font = `500 12.5px ${FONT}`;
        ctx.fillText(fitText(String(note?.comment || ''), commentMaxW), textX, ny + 23);

        if (coachLayout.hasActionFixInNotes && note?.action_fix) {
          const conciseFix = cleanPrimaryActionFix(note.action_fix);
          ctx.fillStyle = '#4ade80';
          ctx.font = `700 12.5px ${FONT}`;
          ctx.fillText('→', 94, ny + 45);
          ctx.fillStyle = '#e4e4e7';
          ctx.font = `600 12px ${FONT}`;
          ctx.fillText(fitText(conciseFix, W - 208), 112, ny + 45);
        }

        ny += coachLayout.noteRowH + coachLayout.noteGap;
      });
      cy += coachLayout.notesBlockH + 14;
    }

    if (coachLayout.releaseBoxH > 0) {
      roundRect(80, cy, W - 160, coachLayout.releaseBoxH, 11, '#141419', 'rgba(255, 255, 255, 0.07)', 1);
      coachLayout.releaseRows.forEach((row, rIdx) => {
        const ry = cy + 26 + rIdx * 24;
        ctx.font = `700 12.5px ${FONT}`;
        const lblW = ctx.measureText(row.label).width;
        ctx.fillStyle = row.labelColor;
        ctx.fillText(row.label, 96, ry);
        ctx.fillStyle = '#e4e4e7';
        ctx.font = `500 12.5px ${FONT}`;
        ctx.fillText(fitText(row.text, Math.max(120, W - 208 - lblW)), 96 + lblW, ry);
      });
    }
  }

  // 7. Bottom QR banner
  roundRect(60, qrY, W - 120, qrH, 16, '#0d0d11', 'rgba(30, 215, 96, 0.28)', 1.25);
  const qrCanvas = document.createElement('canvas');
  const { default: QRCode } = await import('qrcode');
  await QRCode.toCanvas(qrCanvas, 'https://www.kkiriplug.com', {
    width: 112,
    margin: 1,
    color: { dark: '#09090b', light: '#ffffff' },
  });
  roundRect(80, qrY + 18, 112, 112, 10, '#ffffff', null);
  ctx.drawImage(qrCanvas, 80, qrY + 18, 112, 112);

  ctx.fillStyle = '#ffffff';
  ctx.font = `800 21px ${FONT}`;
  ctx.fillText(
    fitText(
      isEn
        ? 'From Precision Track Diagnosis to Release'
        : '발매 전 내 곡, 정밀 진단부터 발매까지',
      W - 296,
    ),
    216,
    qrY + 52,
  );
  ctx.fillStyle = '#1ed760';
  ctx.font = `700 17px ${MONO}`;
  ctx.fillText('https://www.kkiriplug.com', 216, qrY + 84);
  ctx.fillStyle = '#a1a1aa';
  ctx.font = `600 13.5px ${FONT}`;
  ctx.fillText(
    fitText(
      isEn
        ? 'Sound · Cover · Distribution Docs in One Place · 100% Free'
        : '사운드 · 커버 · 유통 서류까지 한 번에 · 결제 없는 100% 무료',
      W - 296,
    ),
    216,
    qrY + 114,
  );

  // 8. Trigger immediate PNG download
  const cleanName = (result.file_name || 'Track').replace(/\.[^/.]+$/, '');
  const fileName = `KKIRI_AR_Card_${cleanName}.png`;
  await new Promise((resolve) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        resolve();
        return;
      }
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
      resolve();
    }, 'image/png');
  });
}
