import React from 'react';

export default function AiMixingComingSoon({
  lang = 'ko',
  onGoSingle,
  onGoMaster,
}) {
  const isEn = lang === 'en';

  const features = isEn
    ? [
        {
          num: '01',
          title: 'Diagnosis-Linked Mix Recipe',
          desc: 'Converts low-mid mud, vocal presence, and sibilance findings straight from Single Track Analysis into safe mix moves.',
        },
        {
          num: '02',
          title: 'True Loudness-Matched A/B',
          desc: 'No volume tricks—compare Before and After at the exact same LUFS so you only trust real tonal clarity.',
        },
        {
          num: '03',
          title: 'One-Click Handoff to AI Mastering',
          desc: 'Send your cleaned-up mix straight into AI Mastering for final commercial loudness and -1.0 dBTP limiting.',
        },
      ]
    : [
        {
          num: '01',
          title: '1곡 분석 처방 자동 연동',
          desc: '방금 진단받은 핵심 개선 포인트(먹먹함 · 보컬 선명도 · 치찰음)를 그대로 믹싱 레시피로 변환합니다.',
        },
        {
          num: '02',
          title: '볼륨 착시 없는 동일 음압 A/B',
          desc: '소리만 키워 좋아 보이게 하지 않고, 같은 LUFS에서 진짜로 깔끔해진 사운드를 비교합니다.',
        },
        {
          num: '03',
          title: 'AI 마스터링 원클릭 연결',
          desc: '믹싱으로 다듬은 깨끗한 트랙을 바로 마스터링으로 넘겨 최종 음압과 무손실 WAV까지 마무리합니다.',
        },
      ];

  return (
    <div className="app-stage-container">
      <div
        className="glass-panel"
        style={{
          padding: '28px 22px',
          borderRadius: '18px',
          border: '1px solid rgba(30, 215, 96, 0.25)',
          background:
            'radial-gradient(circle at top center, rgba(30, 215, 96, 0.08), transparent 55%), rgba(18, 18, 22, 0.92)',
          textAlign: 'center',
        }}
      >
        <div
          style={{
            position: 'relative',
            width: '128px',
            height: '128px',
            margin: '0 auto 14px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <div
            aria-hidden="true"
            style={{
              position: 'absolute',
              inset: '10px',
              borderRadius: '999px',
              background:
                'radial-gradient(circle, rgba(30, 215, 96, 0.24) 0%, rgba(245, 158, 11, 0.14) 55%, transparent 75%)',
              filter: 'blur(12px)',
            }}
          />
          <img
            src="/assets/kkiri-think.webp"
            alt="공사 중인 끼리"
            style={{
              position: 'relative',
              width: '116px',
              height: '116px',
              objectFit: 'contain',
              filter: 'drop-shadow(0 10px 20px rgba(0,0,0,0.45))',
            }}
          />
        </div>

        <div
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
            padding: '4px 12px',
            borderRadius: '999px',
            border: '1px solid rgba(251, 191, 36, 0.42)',
            background: 'rgba(245, 158, 11, 0.12)',
            color: '#fcd34d',
            fontSize: '11px',
            fontWeight: 800,
            letterSpacing: '0.4px',
            marginBottom: '12px',
          }}
        >
          <span
            style={{
              width: '6px',
              height: '6px',
              borderRadius: '999px',
              background: '#fbbf24',
            }}
          />
          <span>{isEn ? 'COMING SOON · UNDER CONSTRUCTION' : 'COMING SOON · 끼리 공사 중'}</span>
        </div>

        <h2
          style={{
            margin: '0 0 10px',
            fontSize: '21px',
            fontWeight: 900,
            color: '#ffffff',
            lineHeight: 1.35,
            wordBreak: 'keep-all',
          }}
        >
          {isEn ? 'KKIRI is hard at work building AI Mixing!' : '아직 끼리가 열심히 공사하고 있어요!'}
        </h2>

        <p
          style={{
            margin: '0 auto 22px',
            maxWidth: '560px',
            fontSize: '13.5px',
            lineHeight: 1.65,
            color: '#d4d4d8',
            wordBreak: 'keep-all',
          }}
        >
          {isEn
            ? 'We are building Diagnosis-Linked AI Mixing so you can apply low-mid cleanup, vocal pocket clarity, and sibilance smoothing in one click and audition at matched loudness.'
            : '1곡 분석에서 찾아낸 중저역 먹먹함·보컬 선명도·치찰음 처방을 버튼 한 번으로 적용하고, 전·후 동일 볼륨으로 바로 비교하는 진단 연동형 AI 믹싱 스튜디오를 준비 중입니다.'}
        </p>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
            gap: '10px',
            textAlign: 'left',
            marginBottom: '22px',
          }}
        >
          {features.map((item) => (
            <div
              key={item.num}
              style={{
                borderRadius: '13px',
                border: '1px solid rgba(255, 255, 255, 0.08)',
                background: '#18181b',
                padding: '14px',
              }}
            >
              <div
                style={{
                  fontSize: '11.5px',
                  fontWeight: 800,
                  color: '#4ade80',
                  marginBottom: '6px',
                }}
              >
                {item.num} · {item.title}
              </div>
              <div
                style={{
                  fontSize: '12px',
                  lineHeight: 1.55,
                  color: '#a1a1aa',
                  wordBreak: 'keep-all',
                }}
              >
                {item.desc}
              </div>
            </div>
          ))}
        </div>

        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            justifyContent: 'center',
            gap: '10px',
          }}
        >
          <button
            type="button"
            onClick={() => onGoSingle?.()}
            style={{
              padding: '11px 18px',
              borderRadius: '11px',
              border: 'none',
              background: '#1ed760',
              color: '#09090b',
              fontSize: '13px',
              fontWeight: 800,
              cursor: 'pointer',
              boxShadow: '0 6px 20px rgba(30, 215, 96, 0.22)',
            }}
          >
            {isEn ? 'Start with Single Track →' : '1곡 분석 먼저 해보기 →'}
          </button>
          <button
            type="button"
            onClick={() => onGoMaster?.()}
            style={{
              padding: '11px 18px',
              borderRadius: '11px',
              border: '1px solid rgba(255, 255, 255, 0.14)',
              background: '#18181b',
              color: '#e4e4e7',
              fontSize: '13px',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            {isEn ? 'Go to AI Mastering →' : 'AI 마스터링 바로 가기 →'}
          </button>
        </div>
      </div>
    </div>
  );
}
