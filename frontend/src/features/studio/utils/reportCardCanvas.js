import { getKeyName } from './studioConstants';

export async function exportSingleAnalysisReportCard({
  result,
  lang = 'ko',
  selectedCoachDaw = 'universal',
  hitProbPercent = 0,
  detectedGenreStr = 'K-POP',
  genreConf = 92,
  tierTheme = null,
  doctorImps = [],
  coachDawOptions = [],
  resolveCoachDawKnob,
}) {
  const isEn = lang === 'en';
  const activeCoachEntry = result?.deep_coach_by_lang?.[lang] || result?.deep_coach || null;
  const activeCoaching = activeCoachEntry?.coaching || null;
  const hasDeepCoach = Boolean(
    activeCoaching &&
      (activeCoaching.headline ||
        (Array.isArray(activeCoaching.daw_prescriptions) &&
          activeCoaching.daw_prescriptions.length > 0)),
  );

  const W = 1080;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = 100;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable');
  const FONT = '"Pretendard", "Malgun Gothic", "Apple SD Gothic Neo", sans-serif';

  const roundRect = (x, y, w, h, r, fill, stroke, lineW = 1.5) => {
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
  const scoreY = 228;
  const scoreH = 136;
  const specY = 382;
  const specH = 92;
  const doctorY = 492;
  const itemH = 78;
  const itemGap = 10;
  const itemsBlockH =
    imps.length === 0 ? 74 : imps.length * itemH + (imps.length - 1) * itemGap;
  const doctorH = 54 + itemsBlockH + (hasDeepCoach ? 18 : 44);

  // Deep Coach dynamic height calculation (rendered only when completed)
  let coachLayout = null;
  const coachY = doctorY + doctorH + 18;
  let coachH = 0;
  if (hasDeepCoach) {
    const dawOpt = coachDawOptions.find((o) => o.id === selectedCoachDaw) || coachDawOptions[0];
    const dawBadgeText =
      !dawOpt || dawOpt.id === 'universal'
        ? isEn
          ? 'EASY GUIDE'
          : '쉬운 가이드'
        : isEn
          ? dawOpt.en
          : dawOpt.ko;

    ctx.font = `800 16px ${FONT}`;
    const headlineLines = wrapLines(activeCoaching.headline || '', W - 188, 2);
    const headlineBoxH = headlineLines.length > 0 ? 22 + headlineLines.length * 24 : 0;

    const shareCoachMode = activeCoaching.coaching_mode || 'fix';
    ctx.font = `700 13.5px ${FONT}`;
    const rxCards = (
      Array.isArray(activeCoaching.daw_prescriptions) ? activeCoaching.daw_prescriptions : []
    )
      .slice(0, 3)
      .map((rx, idx) => {
        const knobText = resolveCoachDawKnob
          ? resolveCoachDawKnob(rx, selectedCoachDaw, isEn)
          : String(rx?.plugin_and_knob || '');
        const knobLines = wrapLines(knobText, W - 188, 2);
        const cardH = 44 + Math.max(1, knobLines.length) * 20;
        const prioLabel =
          shareCoachMode === 'keep_and_shine'
            ? isEn
              ? `CHECK ${idx + 1}`
              : `체크 ${idx + 1}`
            : shareCoachMode === 'polish'
              ? isEn
                ? `TIP ${idx + 1}`
                : `디테일 ${idx + 1}`
              : isEn
                ? `STEP ${idx + 1}`
                : `${idx + 1}순위`;
        return {
          prioLabel,
          target: String(rx?.target_element || ''),
          fact: String(rx?.measured_fact || ''),
          knobLines,
          cardH,
        };
      });

    const coachNotes = (
      Array.isArray(activeCoaching.timecode_notes) ? activeCoaching.timecode_notes : []
    ).slice(0, 3);
    const notesBlockH =
      coachNotes.length > 0 ? 24 + coachNotes.length * 32 + (coachNotes.length - 1) * 6 : 0;

    const rel = activeCoaching.release_action || null;
    const releaseRows = [];
    if (rel?.mastering_target) {
      releaseRows.push({
        label: isEn ? 'Mastering Target: ' : '마스터링 타겟: ',
        labelColor: '#4ade80',
        text: String(rel.mastering_target),
      });
    }
    if (rel?.shortform_cut_strategy) {
      releaseRows.push({
        label: isEn ? '15s Short-Form: ' : '15초 숏폼: ',
        labelColor: '#38bdf8',
        text: String(rel.shortform_cut_strategy),
      });
    }
    const releaseBoxH = releaseRows.length > 0 ? 20 + releaseRows.length * 24 : 0;

    const blocks = [];
    if (headlineBoxH > 0) blocks.push(headlineBoxH);
    if (rxCards.length > 0) {
      const rxTotalH = rxCards.reduce((acc, c) => acc + c.cardH, 0) + (rxCards.length - 1) * 8;
      blocks.push(rxTotalH);
    }
    if (notesBlockH > 0) blocks.push(notesBlockH);
    if (releaseBoxH > 0) blocks.push(releaseBoxH);

    const contentH =
      blocks.reduce((acc, h) => acc + h, 0) + Math.max(0, blocks.length - 1) * 12;
    coachH = 52 + contentH + 18;
    coachLayout = {
      dawBadgeText,
      headlineLines,
      headlineBoxH,
      rxCards,
      coachNotes,
      notesBlockH,
      releaseRows,
      releaseBoxH,
    };
  }

  const qrY = hasDeepCoach ? coachY + coachH + 18 : doctorY + doctorH + 18;
  const qrH = 148;
  const H = qrY + qrH + 44;

  canvas.height = H;

  // 1. Background gradient & subtle glow
  ctx.fillStyle = '#09090b';
  ctx.fillRect(0, 0, W, H);
  const g1 = ctx.createRadialGradient(160, 120, 20, 160, 120, 440);
  g1.addColorStop(0, 'rgba(30, 215, 96, 0.16)');
  g1.addColorStop(1, 'rgba(9, 9, 11, 0)');
  ctx.fillStyle = g1;
  ctx.fillRect(0, 0, W, H);
  const g2 = ctx.createRadialGradient(920, 360, 20, 920, 360, 420);
  g2.addColorStop(0, 'rgba(139, 92, 246, 0.14)');
  g2.addColorStop(1, 'rgba(9, 9, 11, 0)');
  ctx.fillStyle = g2;
  ctx.fillRect(0, 0, W, H);

  roundRect(
    24,
    24,
    W - 48,
    H - 48,
    28,
    'rgba(18, 18, 24, 0.72)',
    'rgba(255, 255, 255, 0.10)',
    2,
  );

  // 2. Header (mascot + title + genre badge)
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
    ctx.arc(92, 90, 30, 0, Math.PI * 2);
    ctx.clip();
    ctx.drawImage(mascot, 62, 60, 60, 60);
    ctx.restore();
  } catch {
    // ignore missing mascot icon
  }

  ctx.fillStyle = '#ffffff';
  ctx.font = `900 26px ${FONT}`;
  ctx.fillText('KKIRI AI SOUND PRODUCER', 136, 84);
  ctx.fillStyle = '#1ed760';
  ctx.font = `800 15.5px ${FONT}`;
  ctx.fillText('DUAL-BRAIN AI · RELEASE SCORE REPORT', 136, 110);

  const gBadgeText = `${detectedGenreStr} (${genreConf}%)`;
  ctx.font = `800 17.5px ${FONT}`;
  const gbW = Math.max(166, ctx.measureText(gBadgeText).width + 36);
  roundRect(W - 56 - gbW, 64, gbW, 44, 22, 'rgba(30, 215, 96, 0.16)', 'rgba(30, 215, 96, 0.5)');
  ctx.fillStyle = '#1ed760';
  ctx.textAlign = 'center';
  ctx.fillText(gBadgeText, W - 56 - gbW / 2, 92);
  ctx.textAlign = 'left';

  // 3. Track title & tier badge
  const trackTitle = (result.file_name || 'Untitled Track').replace(/\.[^/.]+$/, '');
  ctx.fillStyle = '#ffffff';
  ctx.font = `900 34px ${FONT}`;
  ctx.fillText(fitText(trackTitle, W - 120), 58, 174);

  ctx.fillStyle = tierTheme?.color || '#1ed760';
  ctx.font = `800 19px ${FONT}`;
  ctx.fillText(tierTheme?.badge || (isEn ? 'AI Analysis Complete' : 'AI 분석 완료'), 58, 206);

  // 4. Dual score cards
  const cardW = (W - 136) / 2;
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

  roundRect(56, scoreY, cardW, scoreH, 20, 'rgba(30, 215, 96, 0.10)', 'rgba(30, 215, 96, 0.45)', 2);
  ctx.fillStyle = '#a1a1aa';
  ctx.font = `700 16.5px ${FONT}`;
  ctx.fillText(
    isEn
      ? 'RELEASE SCORE (Sound 70% + Structure 30%)'
      : 'RELEASE SCORE (사운드 70% + 작곡·편곡 30%)',
    80,
    scoreY + 32,
  );
  ctx.fillStyle = '#1ed760';
  ctx.font = `900 54px ${FONT}`;
  ctx.fillText(isEn ? `${hitProbPercent} pts` : `${hitProbPercent}점`, 80, scoreY + 94);
  ctx.fillStyle = '#d4d4d8';
  ctx.font = `700 14.5px ${FONT}`;
  ctx.fillText(
    isEn ? `Composition Spec: ${leftML} pts` : `작곡·편곡 점수: ${leftML}점`,
    80,
    scoreY + 120,
  );

  const rxPos = 56 + cardW + 24;
  roundRect(
    rxPos,
    scoreY,
    cardW,
    scoreH,
    20,
    'rgba(139, 92, 246, 0.10)',
    'rgba(139, 92, 246, 0.45)',
    2,
  );
  ctx.fillStyle = '#a1a1aa';
  ctx.font = `700 16.5px ${FONT}`;
  ctx.fillText(
    isEn ? 'Sound Quality (Deep Audio Scan)' : '사운드 완성도 (청각 정밀 스캔)',
    rxPos + 24,
    scoreY + 32,
  );
  ctx.fillStyle = '#c084fc';
  ctx.font = `900 54px ${FONT}`;
  ctx.fillText(isEn ? `${rightDL} pts` : `${rightDL}점`, rxPos + 24, scoreY + 94);
  ctx.fillStyle = '#d8b4fe';
  ctx.font = `700 14.5px ${FONT}`;
  ctx.fillText(
    hasMeterSummary
      ? `${Number(intLufs).toFixed(1)} LUFS · TP ${Number(tpVal) > 0 ? '+' : ''}${Number(tpVal).toFixed(1)} dBTP`
      : isEn
        ? 'Audio Neural Fidelity Analysis'
        : '청각 딥러닝 정밀 분석',
    rxPos + 24,
    scoreY + 120,
  );

  // 5. Key audio specs 4-column grid
  const f = result.extracted_features || {};
  const boxW = (W - 152) / 4;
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
          '15s VIRAL HOOK',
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
    const bx = 56 + idx * (boxW + 13.3);
    roundRect(
      bx,
      specY,
      boxW,
      specH,
      14,
      'rgba(255, 255, 255, 0.04)',
      'rgba(255, 255, 255, 0.10)',
    );
    ctx.fillStyle = '#a1a1aa';
    ctx.font = `700 13.5px ${FONT}`;
    ctx.fillText(fitText(lbl, boxW - 28), bx + 14, specY + 25);
    ctx.fillStyle = idx === 3 ? '#1ed760' : '#ffffff';
    ctx.font = `900 19.5px ${FONT}`;
    ctx.fillText(fitText(val1, boxW - 28), bx + 14, specY + 54);
    ctx.fillStyle = '#d4d4d8';
    ctx.font = `600 13.5px ${FONT}`;
    ctx.fillText(fitText(val2, boxW - 28), bx + 14, specY + 78);
  });

  // 6. AI Sound Doctor summary box
  roundRect(
    56,
    doctorY,
    W - 112,
    doctorH,
    18,
    'rgba(255, 255, 255, 0.03)',
    'rgba(255, 255, 255, 0.10)',
  );
  ctx.fillStyle = '#1ed760';
  ctx.font = `900 17.5px ${FONT}`;
  ctx.fillText(
    isEn
      ? 'AI SOUND DOCTOR · KEY IMPROVEMENT SUMMARY'
      : 'AI SOUND DOCTOR · 핵심 개선 포인트 요약',
    78,
    doctorY + 34,
  );

  if (imps.length === 0) {
    roundRect(
      76,
      doctorY + 54,
      W - 152,
      74,
      12,
      'rgba(30, 215, 96, 0.08)',
      'rgba(30, 215, 96, 0.35)',
    );
    ctx.fillStyle = '#1ed760';
    ctx.font = `800 16.5px ${FONT}`;
    ctx.fillText(
      fitText(
        isEn
          ? 'No urgent sonic bottlenecks detected — release-ready balance.'
          : '뚜렷한 음향 결함이 감지되지 않았습니다 (상업 발매 가능 밸런스)',
        W - 196,
      ),
      98,
      doctorY + 97,
    );
  } else {
    let fy = doctorY + 54;
    imps.forEach((imp, idx) => {
      roundRect(76, fy, W - 152, itemH, 12, 'rgba(0, 0, 0, 0.38)', `${imp.badgeCol}55`);

      let gainW = 0;
      if (imp.gain) {
        ctx.fillStyle = '#1ed760';
        ctx.font = `800 14px ${FONT}`;
        gainW = ctx.measureText(String(imp.gain)).width + 18;
        ctx.textAlign = 'right';
        ctx.fillText(String(imp.gain), W - 94, fy + 31);
        ctx.textAlign = 'left';
      }

      ctx.fillStyle = imp.badgeCol;
      ctx.font = `800 15px ${FONT}`;
      const titleMaxW = W - 188 - gainW;
      ctx.fillText(fitText(`[${imp.badge}] ${idx + 1}. ${imp.line}`, titleMaxW), 94, fy + 31);

      if (imp.delta) {
        ctx.fillStyle = '#a1a1aa';
        ctx.font = `600 13.5px ${FONT}`;
        ctx.fillText(fitText(imp.delta, W - 188), 94, fy + 58);
      }
      fy += itemH + itemGap;
    });
  }

  if (!hasDeepCoach) {
    ctx.fillStyle = '#94a3b8';
    ctx.font = `700 13.5px ${FONT}`;
    ctx.fillText(
      fitText(
        isEn
          ? 'Timestamps & precision mix/master fixes available via KKIRI Deep Coach'
          : '초 단위 직접 청음 & 정밀 믹싱·마스터링 처방은 KKIRI Deep Coach에서 확인하세요',
        W - 156,
      ),
      78,
      doctorY + doctorH - 16,
    );
  }

  // 6.5. KKIRI Deep Coach report (only when completed)
  if (hasDeepCoach && coachLayout) {
    roundRect(
      56,
      coachY,
      W - 112,
      coachH,
      18,
      'rgba(139, 92, 246, 0.08)',
      'rgba(168, 85, 247, 0.45)',
      1.5,
    );

    ctx.fillStyle = '#c084fc';
    ctx.font = `900 17.5px ${FONT}`;
    ctx.fillText(
      isEn ? 'KKIRI DEEP COACH · AUDITION REPORT' : 'KKIRI DEEP COACH · 실전 청음 리포트',
      78,
      coachY + 34,
    );

    ctx.font = `800 13px ${FONT}`;
    const badgeLabel = fitText(coachLayout.dawBadgeText, 210);
    const badgeW = Math.max(88, ctx.measureText(badgeLabel).width + 24);
    roundRect(
      W - 76 - badgeW,
      coachY + 14,
      badgeW,
      26,
      13,
      'rgba(30, 215, 96, 0.14)',
      'rgba(30, 215, 96, 0.45)',
      1,
    );
    ctx.fillStyle = '#4ade80';
    ctx.textAlign = 'center';
    ctx.fillText(badgeLabel, W - 76 - badgeW / 2, coachY + 31);
    ctx.textAlign = 'left';

    let cy = coachY + 52;

    if (coachLayout.headlineBoxH > 0) {
      roundRect(76, cy, W - 152, coachLayout.headlineBoxH, 12, 'rgba(255, 255, 255, 0.05)', null);
      roundRect(76, cy + 4, 4, coachLayout.headlineBoxH - 8, 2, '#1ed760', null);
      ctx.fillStyle = '#ffffff';
      ctx.font = `800 16px ${FONT}`;
      coachLayout.headlineLines.forEach((line, lIdx) => {
        ctx.fillText(line, 96, cy + 28 + lIdx * 24);
      });
      cy += coachLayout.headlineBoxH + 12;
    }

    if (coachLayout.rxCards.length > 0) {
      coachLayout.rxCards.forEach((card) => {
        roundRect(
          76,
          cy,
          W - 152,
          card.cardH,
          12,
          'rgba(9, 9, 14, 0.58)',
          'rgba(168, 85, 247, 0.28)',
          1.2,
        );

        ctx.font = `800 12.5px ${FONT}`;
        const prioW = Math.max(54, ctx.measureText(card.prioLabel).width + 18);
        roundRect(
          92,
          cy + 12,
          prioW,
          22,
          7,
          'rgba(168, 85, 247, 0.24)',
          'rgba(168, 85, 247, 0.45)',
          1,
        );
        ctx.fillStyle = '#e9d5ff';
        ctx.textAlign = 'center';
        ctx.fillText(card.prioLabel, 92 + prioW / 2, cy + 27);
        ctx.textAlign = 'left';

        let factW = 0;
        if (card.fact) {
          ctx.font = `700 12.5px ${FONT}`;
          const factStr = fitText(card.fact, 260);
          factW = ctx.measureText(factStr).width + 16;
          ctx.fillStyle = '#93c5fd';
          ctx.textAlign = 'right';
          ctx.fillText(factStr, W - 94, cy + 27);
          ctx.textAlign = 'left';
        }

        const targetX = 92 + prioW + 10;
        const targetMaxW = Math.max(120, W - 94 - factW - targetX);
        ctx.fillStyle = '#ffffff';
        ctx.font = `800 14.5px ${FONT}`;
        ctx.fillText(fitText(card.target, targetMaxW), targetX, cy + 28);

        ctx.fillStyle = '#4ade80';
        ctx.font = `700 13.5px ${FONT}`;
        card.knobLines.forEach((kLine, kIdx) => {
          ctx.fillText(kLine, 94, cy + 51 + kIdx * 20);
        });

        cy += card.cardH + 8;
      });
      cy += 4;
    }

    if (coachLayout.coachNotes.length > 0) {
      ctx.fillStyle = '#a1a1aa';
      ctx.font = `800 13px ${FONT}`;
      ctx.fillText(isEn ? 'TIMECODE EAR NOTES' : '초 단위 청음 노트', 78, cy + 15);
      let ny = cy + 24;
      coachLayout.coachNotes.forEach((note) => {
        roundRect(
          76,
          ny,
          W - 152,
          32,
          9,
          'rgba(255, 255, 255, 0.035)',
          'rgba(255, 255, 255, 0.08)',
          1,
        );

        const tLabel = fitText(String(note?.time_label || '0:00'), 54);
        roundRect(
          84,
          ny + 5,
          62,
          22,
          6,
          'rgba(30, 215, 96, 0.14)',
          'rgba(30, 215, 96, 0.32)',
          1,
        );
        ctx.fillStyle = '#1ed760';
        ctx.font = `800 12.5px ${FONT}`;
        ctx.textAlign = 'center';
        ctx.fillText(tLabel, 84 + 31, ny + 20);
        ctx.textAlign = 'left';

        const rawTag = String(note?.tag || 'ARRANGEMENT_TIP').toUpperCase();
        const tagSpec =
          rawTag === 'KILLING_PART'
            ? {
                text: isEn ? 'KILLING' : '킬링파트',
                fill: 'rgba(30, 215, 96, 0.14)',
                stroke: 'rgba(30, 215, 96, 0.36)',
                col: '#86efac',
              }
            : rawTag === 'MIX_BOTTLENECK'
              ? {
                  text: isEn ? 'MIX FIX' : '믹스 체크',
                  fill: 'rgba(251, 113, 133, 0.14)',
                  stroke: 'rgba(251, 113, 133, 0.36)',
                  col: '#fda4af',
                }
              : {
                  text: isEn ? 'ARRANGE' : '편곡 팁',
                  fill: 'rgba(56, 189, 248, 0.14)',
                  stroke: 'rgba(56, 189, 248, 0.36)',
                  col: '#7dd3fc',
                };

        ctx.font = `800 11.5px ${FONT}`;
        const tagW = Math.max(58, ctx.measureText(tagSpec.text).width + 16);
        const tagX = 154;
        roundRect(tagX, ny + 5, tagW, 22, 6, tagSpec.fill, tagSpec.stroke, 1);
        ctx.fillStyle = tagSpec.col;
        ctx.textAlign = 'center';
        ctx.fillText(tagSpec.text, tagX + tagW / 2, ny + 20);
        ctx.textAlign = 'left';

        const commentX = tagX + tagW + 10;
        const commentMaxW = Math.max(120, W - 92 - commentX);
        ctx.fillStyle = '#e4e4e7';
        ctx.font = `600 13px ${FONT}`;
        ctx.fillText(fitText(String(note?.comment || ''), commentMaxW), commentX, ny + 21);

        ny += 38;
      });
      cy += coachLayout.notesBlockH + 12;
    }

    if (coachLayout.releaseBoxH > 0) {
      roundRect(
        76,
        cy,
        W - 152,
        coachLayout.releaseBoxH,
        11,
        'rgba(30, 215, 96, 0.07)',
        'rgba(30, 215, 96, 0.26)',
        1,
      );
      coachLayout.releaseRows.forEach((row, rIdx) => {
        const ry = cy + 25 + rIdx * 24;
        ctx.font = `800 13px ${FONT}`;
        const lblW = ctx.measureText(row.label).width;
        ctx.fillStyle = row.labelColor;
        ctx.fillText(row.label, 92, ry);
        ctx.fillStyle = '#e4e4e7';
        ctx.font = `600 13px ${FONT}`;
        ctx.fillText(fitText(row.text, Math.max(120, W - 188 - lblW)), 92 + lblW, ry);
      });
    }
  }

  // 7. Bottom QR banner
  roundRect(
    56,
    qrY,
    W - 112,
    qrH,
    18,
    'rgba(30, 215, 96, 0.08)',
    'rgba(30, 215, 96, 0.35)',
    1.5,
  );
  const qrCanvas = document.createElement('canvas');
  const { default: QRCode } = await import('qrcode');
  await QRCode.toCanvas(qrCanvas, 'https://www.kkiriplug.com', {
    width: 116,
    margin: 1,
    color: { dark: '#09090b', light: '#ffffff' },
  });
  roundRect(76, qrY + 16, 116, 116, 10, '#ffffff');
  ctx.drawImage(qrCanvas, 76, qrY + 16, 116, 116);

  ctx.fillStyle = '#ffffff';
  ctx.font = `900 21.5px ${FONT}`;
  ctx.fillText(
    fitText(
      isEn
        ? 'Scan QR for instant AI track analysis!'
        : '앱 없이 QR 스캔으로 내 곡도 10초 무료 AI 분석!',
      W - 290,
    ),
    214,
    qrY + 50,
  );
  ctx.fillStyle = '#1ed760';
  ctx.font = `800 17.5px ${FONT}`;
  ctx.fillText('https://www.kkiriplug.com', 214, qrY + 82);
  ctx.fillStyle = '#a1a1aa';
  ctx.font = `600 14px ${FONT}`;
  ctx.fillText(
    fitText(
      isEn
        ? '* Commercial fit measured purely via audio DNA & chart specs—zero hype bias'
        : '※ 외부 마케팅·팬덤 변수를 배제한 순수 오디오 스펙·딥러닝 기반 상업 시장 부합도',
      W - 290,
    ),
    214,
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
