import React from 'react';

/**
 * @param {{
 *   lang?: string;
 *   onGoBoard?: () => void;
 *   onGoMixing?: () => void;
 *   onGoSingle?: () => void;
 *   onGoMaster?: () => void;
 * }} props
 */
export default function AiMixingComingSoon({
  lang = 'ko',
  onGoBoard,
  onGoMixing,
  onGoSingle,
  onGoMaster,
}) {
  const isEn = lang === 'en';
  const handlePrimary = onGoBoard || onGoSingle;
  const handleSecondary = onGoMixing || onGoMaster;

  const milestones = isEn
    ? [
        { done: true, status: 'DONE', text: 'Single Track Scan · AI Mix+Polish · AI Mastering full studio pipeline live' },
        { done: true, status: 'DONE', text: 'Title Picker · Rhyme Checker · Album Cover · Release Automation live' },
        { done: false, status: 'IN PROGRESS', text: 'Designing the next secret feature musicians really want' },
      ]
    : [
        { done: true, status: '완료', text: '1곡 분석 · AI 믹스+보정 · AI 마스터링 풀 파이프라인 오픈' },
        { done: true, status: '완료', text: '타이틀 선정 · 라임 체커 · 앨범 커버 · 릴리즈 서류 자동화 구축' },
        { done: false, status: '진행 중', text: '뮤지션들이 진짜 원하는 다음 비밀 기능 설계' },
      ];

  const features = isEn
    ? [
        {
          num: '01',
          tag: '레퍼런스 매칭',
          title: 'Reference Track Tone & Sound Compare',
          desc: 'Compare loudness, tonal curve, and vocal depth side-by-side against a released song you admire.',
        },
        {
          num: '02',
          tag: '숏폼 프로모션',
          title: 'Auto 15s Reels · TikTok Teaser Clip',
          desc: 'Turn your AI-detected 15s killing part, album cover, and animated waveform into a ready-to-post vertical promo video.',
        },
        {
          num: '03',
          tag: 'AI 스템 분리',
          title: 'Clean Vocal / Beat Stem Split & Remix',
          desc: 'Separate vocals, drums, bass, and instruments from a bounced track so you can rebalance any mix from scratch.',
        },
      ]
    : [
        {
          num: '01',
          tag: '레퍼런스 매칭',
          title: '레퍼런스 곡 톤 & 사운드 비교',
          desc: '닮고 싶은 발매곡과 내 데모의 음압·주파수·보컬 위치를 나란히 비교해, 어디를 얼마나 다듬으면 좋을지 한눈에 짚어줍니다.',
        },
        {
          num: '02',
          tag: '숏폼 프로모션',
          title: '릴스·틱톡 15초 홍보 클립 자동 제작',
          desc: 'AI가 찾아낸 15초 킬링파트에 앨범 커버와 오디오 파형·가사 모션을 입혀, 발매 홍보용 세로 영상을 원클릭으로 만듭니다.',
        },
        {
          num: '03',
          tag: 'AI 스템 분리',
          title: '합본에서 보컬·반주 깔끔 분리 & 재믹스',
          desc: '이미 하나로 합쳐진 음원도 보컬·드럼·베이스·반주로 깔끔하게 나눠, 나만의 밸런스로 다시 믹싱할 수 있게 해줍니다.',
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
        .kkiri-coming-hero {
          display: grid;
          grid-template-columns: 230px minmax(0, 1fr);
          align-items: center;
          gap: 24px;
          margin-bottom: 26px;
        }
        @media (max-width: 720px) {
          .kkiri-coming-hero {
            grid-template-columns: 1fr;
            gap: 18px;
          }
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
          <div className="kkiri-coming-hero">
            {/* Left Mascot Stage */}
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                padding: '16px 12px',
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
                  alt={isEn ? 'KKIRI under construction mascot' : 'AI 믹스+보정 공사 중인 끼리'}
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
                <span>{isEn ? 'KKIRI Secret Lab · NEXT' : '끼리 비밀 작업실 · NEXT'}</span>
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
                    KKIRI is <span style={{ color: '#fbbf24' }}>hard at work building!</span>
                  </>
                ) : (
                  <>
                    끼리가 <span style={{ color: '#fbbf24' }}>열심히 공사하고 있어요!</span>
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
                  ? 'What new feature will drop next?? Tell us what tools you want KKIRI to build!'
                  : '이번엔 과연 어떤 기능이 새로 생길까요?? 여러분들은 어떤 기능을 원하세요?'}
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
                    {isEn ? 'Next Update Blueprint' : '다음 업데이트 구상 중'}
                  </span>
                  <span style={{ color: '#fbbf24', fontWeight: 800 }}>
                    {isEn ? '??% · Secret Blueprint in Progress' : '??% · 비밀 설계도 작성 중'}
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
                      width: '62%',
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
              {isEn
                ? 'What Features Do You Want? · Idea Preview'
                : '여러분들은 어떤 기능을 원하세요? · 다음 후보 미리 보기'}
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
                    {item.num}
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
                ? 'Got a feature idea you wish KKIRI had? Drop a light suggestion on the Community Board!'
                : '이런 기능이 있으면 진짜 좋겠다 싶은 아이디어가 있다면, 커뮤니티 게시판에 가볍게 추천해 주세요!'}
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
                onClick={() => handlePrimary?.()}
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
                {isEn ? 'Leave an Idea on Board →' : '게시판에 아이디어 남기기 →'}
              </button>
              <button
                type="button"
                onClick={() => handleSecondary?.()}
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
                {isEn ? 'Try New AI Mix+Polish →' : '방금 열린 AI 믹스+보정 써보기 →'}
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
