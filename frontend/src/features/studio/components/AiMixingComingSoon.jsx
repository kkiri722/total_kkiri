import React from 'react';

export default function AiMixingComingSoon({
  lang = 'ko',
  onGoSingle,
  onGoMaster,
}) {
  const isEn = lang === 'en';

  const milestones = isEn
    ? [
        { done: true, status: 'DONE', text: '7-stage M/S dynamic mixing DSP engine built' },
        { done: true, status: 'DONE', text: 'Diagnosis recipe & AI Mastering serial handoff wired' },
        { done: false, status: 'IN PROGRESS', text: 'Genre-by-genre blind listening & final tuning' },
      ]
    : [
        { done: true, status: '완료', text: '7단계 M/S 다이나믹 믹싱 엔진 구축' },
        { done: true, status: '완료', text: '1곡 분석 처방 · AI 마스터링 직렬 연동' },
        { done: false, status: '진행 중', text: '장르별 실전 음원 청감 튜닝 & 최종 검수' },
      ];

  const features = isEn
    ? [
        {
          num: '01',
          tag: 'Tone Preserved',
          title: 'One-Click Diagnosis Recipe',
          desc: 'From 250Hz mud cleanup to vocal pocket clarity and de-essing—fixes only what your Single Track scan flagged.',
        },
        {
          num: '02',
          tag: 'LUFS-Matched',
          title: 'Honest True-Loudness A/B',
          desc: 'No volume tricks. Audition Before and After at the exact same LUFS so you only trust real tonal separation.',
        },
        {
          num: '03',
          tag: '24-bit WAV',
          title: 'Straight Into AI Mastering',
          desc: 'Hand off your cleaned mix in one click with zero double-compression straight to commercial release loudness.',
        },
      ]
    : [
        {
          num: '01',
          tag: '원곡 톤 보존',
          title: '진단 처방 그대로 원클릭 믹싱',
          desc: '250Hz 먹먹함 정리부터 보컬 포켓 확보·치찰음 억제까지. 1곡 분석이 짚어준 문제만 골라 깔끔하게 다듬습니다.',
        },
        {
          num: '02',
          tag: '동일 LUFS 검증',
          title: '볼륨 속임수 없는 진짜 A/B',
          desc: '소리만 키워 좋아 보이게 하지 않아요. 전·후 같은 음압에서 보컬이 얼마나 또렷해졌는지 귀로 바로 비교합니다.',
        },
        {
          num: '03',
          tag: '24-bit WAV',
          title: 'AI 마스터링까지 한 번에 완성',
          desc: '믹싱된 트랙을 원클릭으로 마스터링에 넘기면 중복 압축 없이 발매용 음압과 무손실 WAV까지 마무리됩니다.',
        },
      ];

  const cautionTapeStyle = {
    backgroundImage:
      'repeating-linear-gradient(-45deg, #f59e0b 0px, #f59e0b 12px, #141418 12px, #141418 24px)',
  };

  return (
    <div className="app-stage-container">
      <style>{`
        @keyframes kkiriBuildPulse {
          0%, 100% { opacity: 1; transform: scale(1); }
          50% { opacity: 0.45; transform: scale(1.22); }
        }
        @keyframes kkiriBuildFloat {
          0%, 100% { transform: translateY(0px); }
          50% { transform: translateY(-5px); }
        }
      `}</style>

      <div
        className="glass-panel"
        style={{
          overflow: 'hidden',
          padding: 0,
          borderRadius: '20px',
          border: '1px solid rgba(251, 191, 36, 0.34)',
          backgroundImage: [
            'radial-gradient(circle at 22% 18%, rgba(245, 158, 11, 0.14), transparent 46%)',
            'radial-gradient(circle at 82% 8%, rgba(30, 215, 96, 0.08), transparent 42%)',
            'linear-gradient(rgba(255, 255, 255, 0.03) 1px, transparent 1px)',
            'linear-gradient(90deg, rgba(255, 255, 255, 0.03) 1px, transparent 1px)',
          ].join(', '),
          backgroundSize: '100% 100%, 100% 100%, 28px 28px, 28px 28px',
          backgroundColor: 'rgba(14, 15, 19, 0.96)',
          boxShadow: '0 22px 60px rgba(0, 0, 0, 0.48)',
        }}
      >
        {/* Top caution tape */}
        <div
          aria-hidden="true"
          style={{
            ...cautionTapeStyle,
            height: '10px',
            boxShadow: '0 4px 14px rgba(0, 0, 0, 0.45)',
          }}
        />

        <div style={{ padding: '28px 26px 24px' }}>
          {/* Hero Construction Spotlight */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
              alignItems: 'center',
              gap: '24px',
              marginBottom: '26px',
            }}
          >
            {/* Left Mascot Stage */}
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                padding: '14px 12px',
                borderRadius: '18px',
                border: '1px dashed rgba(251, 191, 36, 0.28)',
                background:
                  'radial-gradient(circle at 50% 42%, rgba(245, 158, 11, 0.16), rgba(18, 19, 24, 0.72) 72%)',
              }}
            >
              <div
                style={{
                  position: 'relative',
                  width: '196px',
                  height: '196px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  marginBottom: '8px',
                }}
              >
                <div
                  aria-hidden="true"
                  style={{
                    position: 'absolute',
                    inset: '16px',
                    borderRadius: '999px',
                    background:
                      'radial-gradient(circle, rgba(251, 191, 36, 0.30) 0%, rgba(245, 158, 11, 0.10) 56%, transparent 76%)',
                    filter: 'blur(16px)',
                  }}
                />
                <div
                  aria-hidden="true"
                  style={{
                    position: 'absolute',
                    bottom: '8px',
                    width: '128px',
                    height: '20px',
                    borderRadius: '999px',
                    background: 'rgba(0, 0, 0, 0.58)',
                    filter: 'blur(6px)',
                  }}
                />
                <img
                  src="/assets/gongsakkiri.webp"
                  alt={isEn ? 'KKIRI under construction mascot' : 'AI 믹싱 공사 중인 끼리'}
                  style={{
                    position: 'relative',
                    width: '188px',
                    height: '188px',
                    maxWidth: '100%',
                    objectFit: 'contain',
                    filter: 'drop-shadow(0 12px 24px rgba(0, 0, 0, 0.52))',
                    animation: 'kkiriBuildFloat 3.6s ease-in-out infinite',
                  }}
                />
              </div>

              <div
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '7px',
                  padding: '5px 12px',
                  borderRadius: '999px',
                  border: '1px solid rgba(251, 191, 36, 0.35)',
                  background: 'rgba(20, 20, 24, 0.92)',
                  color: '#fde68a',
                  fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
                  fontSize: '11px',
                  fontWeight: 700,
                  letterSpacing: '0.6px',
                }}
              >
                <span>KKIRI MIXING LAB · ZONE 02</span>
              </div>
            </div>

            {/* Right Headline & Progress Board */}
            <div style={{ textAlign: 'left' }}>
              <div
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '7px',
                  padding: '4px 12px',
                  borderRadius: '999px',
                  border: '1px solid rgba(251, 191, 36, 0.45)',
                  background: 'rgba(245, 158, 11, 0.14)',
                  color: '#fcd34d',
                  fontSize: '11px',
                  fontWeight: 800,
                  letterSpacing: '0.45px',
                  marginBottom: '12px',
                }}
              >
                <span
                  style={{
                    width: '7px',
                    height: '7px',
                    borderRadius: '999px',
                    background: '#fbbf24',
                    boxShadow: '0 0 8px rgba(251, 191, 36, 0.85)',
                    animation: 'kkiriBuildPulse 1.8s ease-in-out infinite',
                  }}
                />
                <span>{isEn ? 'UNDER CONSTRUCTION · MIXING LAB' : 'UNDER CONSTRUCTION · 끼리 믹싱실 공사 중'}</span>
              </div>

              <h2
                style={{
                  margin: '0 0 10px',
                  fontSize: '24px',
                  fontWeight: 900,
                  color: '#ffffff',
                  lineHeight: 1.32,
                  wordBreak: 'keep-all',
                }}
              >
                {isEn ? (
                  <>
                    KKIRI is <span style={{ color: '#fbbf24' }}>hard at work building it!</span>
                  </>
                ) : (
                  <>
                    아직 끼리가 <span style={{ color: '#fbbf24' }}>열심히 공사하고 있어요!</span>
                  </>
                )}
              </h2>

              <p
                style={{
                  margin: '0 0 16px',
                  fontSize: '13.5px',
                  lineHeight: 1.65,
                  color: '#d4d4d8',
                  wordBreak: 'keep-all',
                }}
              >
                {isEn
                  ? 'Diagnosis-Linked AI Mixing is opening soon—fixing mud, buried vocals, and sibilance from your Single Track scan in one click.'
                  : '1곡 분석이 찾아낸 먹먹함·보컬 묻힘·치찰음을 버튼 한 번으로 해결하는 진단 연동형 AI 믹싱 스튜디오가 곧 문을 엽니다.'}
              </p>

              {/* Build Progress Card */}
              <div
                style={{
                  borderRadius: '14px',
                  border: '1px solid rgba(251, 191, 36, 0.24)',
                  background: 'rgba(17, 18, 22, 0.9)',
                  padding: '14px 15px',
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: '8px',
                    marginBottom: '8px',
                    fontSize: '12px',
                  }}
                >
                  <span style={{ color: '#a1a1aa', fontWeight: 700 }}>
                    {isEn ? 'Build Progress' : '현재 공정률'}
                  </span>
                  <span style={{ color: '#fbbf24', fontWeight: 800 }}>
                    {isEn ? '85% · Final Sound Tuning' : '85% · 최종 사운드 튜닝 중'}
                  </span>
                </div>

                <div
                  style={{
                    height: '8px',
                    borderRadius: '999px',
                    background: 'rgba(255, 255, 255, 0.08)',
                    overflow: 'hidden',
                    marginBottom: '12px',
                  }}
                >
                  <div
                    style={{
                      width: '85%',
                      height: '100%',
                      borderRadius: '999px',
                      backgroundImage:
                        'repeating-linear-gradient(-45deg, #fbbf24 0px, #fbbf24 8px, #d97706 8px, #d97706 16px)',
                      boxShadow: '0 0 12px rgba(245, 158, 11, 0.45)',
                    }}
                  />
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '7px' }}>
                  {milestones.map((m) => (
                    <div
                      key={m.text}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '8px',
                        fontSize: '12px',
                        color: m.done ? '#e4e4e7' : '#fde68a',
                      }}
                    >
                      <span
                        style={{
                          flexShrink: 0,
                          padding: '2px 7px',
                          borderRadius: '999px',
                          fontSize: '10px',
                          fontWeight: 800,
                          border: m.done
                            ? '1px solid rgba(74, 222, 128, 0.35)'
                            : '1px solid rgba(251, 191, 36, 0.42)',
                          background: m.done
                            ? 'rgba(30, 215, 96, 0.14)'
                            : 'rgba(245, 158, 11, 0.16)',
                          color: m.done ? '#4ade80' : '#fbbf24',
                        }}
                      >
                        {m.done ? `✓ ${m.status}` : m.status}
                      </span>
                      <span style={{ lineHeight: 1.4, wordBreak: 'keep-all' }}>{m.text}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* Anticipation Section Divider */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '12px',
              marginBottom: '14px',
            }}
          >
            <span
              style={{
                fontSize: '11px',
                fontWeight: 800,
                letterSpacing: '0.6px',
                color: '#a1a1aa',
                textTransform: 'uppercase',
                whiteSpace: 'nowrap',
              }}
            >
              {isEn ? "OPENING SOON · WHAT'S COMING" : 'OPENING SOON · 미리 보기'}
            </span>
            <div style={{ flex: 1, height: '1px', background: 'rgba(255, 255, 255, 0.08)' }} />
          </div>

          {/* 3 Preview Cards */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
              gap: '12px',
              textAlign: 'left',
              marginBottom: '22px',
            }}
          >
            {features.map((item) => (
              <div
                key={item.num}
                style={{
                  position: 'relative',
                  overflow: 'hidden',
                  borderRadius: '14px',
                  border: '1px solid rgba(255, 255, 255, 0.09)',
                  background: 'rgba(24, 24, 29, 0.88)',
                  padding: '15px 15px 16px',
                }}
              >
                <div
                  aria-hidden="true"
                  style={{
                    position: 'absolute',
                    top: 0,
                    left: 0,
                    right: 0,
                    height: '2px',
                    background: 'linear-gradient(90deg, rgba(251, 191, 36, 0.65), rgba(30, 215, 96, 0.55))',
                  }}
                />
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '8px',
                    marginBottom: '8px',
                  }}
                >
                  <span
                    style={{
                      fontSize: '11px',
                      fontWeight: 800,
                      color: '#fbbf24',
                      letterSpacing: '0.4px',
                    }}
                  >
                    STEP {item.num}
                  </span>
                  <span
                    style={{
                      padding: '2px 8px',
                      borderRadius: '999px',
                      border: '1px solid rgba(74, 222, 128, 0.25)',
                      background: 'rgba(30, 215, 96, 0.09)',
                      color: '#86efac',
                      fontSize: '10.5px',
                      fontWeight: 700,
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {item.tag}
                  </span>
                </div>

                <div
                  style={{
                    fontSize: '13.5px',
                    fontWeight: 800,
                    color: '#fafafa',
                    marginBottom: '6px',
                    lineHeight: 1.35,
                    wordBreak: 'keep-all',
                  }}
                >
                  {item.title}
                </div>

                <div
                  style={{
                    fontSize: '12px',
                    lineHeight: 1.58,
                    color: '#a1a1aa',
                    wordBreak: 'keep-all',
                  }}
                >
                  {item.desc}
                </div>
              </div>
            ))}
          </div>

          {/* Bottom CTA Bar */}
          <div
            style={{
              paddingTop: '18px',
              borderTop: '1px solid rgba(255, 255, 255, 0.08)',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: '12px',
              textAlign: 'center',
            }}
          >
            <p
              style={{
                margin: 0,
                fontSize: '12.5px',
                color: '#a1a1aa',
                lineHeight: 1.5,
                wordBreak: 'keep-all',
              }}
            >
              {isEn
                ? 'While we finish tuning, run a Single Track Analysis first to see what your demo needs.'
                : '공사 끝날 때까지 지금 먼저 1곡 분석으로 내 데모의 처방을 확인해 두세요.'}
            </p>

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
                  padding: '11px 20px',
                  borderRadius: '11px',
                  border: 'none',
                  background: '#1ed760',
                  color: '#09090b',
                  fontSize: '13px',
                  fontWeight: 800,
                  cursor: 'pointer',
                  boxShadow: '0 6px 20px rgba(30, 215, 96, 0.24)',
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

        {/* Bottom caution tape */}
        <div
          aria-hidden="true"
          style={{
            ...cautionTapeStyle,
            height: '6px',
            opacity: 0.9,
          }}
        />
      </div>
    </div>
  );
}
