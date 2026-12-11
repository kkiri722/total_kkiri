export interface InspirationCard {
  id: string;
  genre: string;
  bpm: string;
  musicalKey: string;
  moodLine: string;
  tip: string;
  instruments: string;
}

export interface LoungePollOption {
  id: string;
  label: string;
  baseVotes: number;
}

export interface LoungePoll {
  id: string;
  tag: string;
  question: string;
  options: LoungePollOption[];
}

export const INSPIRATION_CARDS: InspirationCard[] = [
  {
    id: 'insp-01',
    genre: 'Dreamy R&B',
    bpm: '88 BPM',
    musicalKey: 'F minor',
    moodLine: '새벽 3시, 비 갠 뒤 젖은 아스팔트 위로 번지는 가로등 불빛',
    tip: 'EP(일렉트릭 피아노) 코드에 하이컷을 살짝 주고, 스네어 대신 림샷으로 여백을 남겨보세요.',
    instruments: 'Warm Rhodes · Sub Bass · Rimshot · Soft Pad',
  },
  {
    id: 'insp-02',
    genre: 'Boom-Bap Hip-Hop',
    bpm: '92 BPM',
    musicalKey: 'C minor',
    moodLine: '낡은 턴테이블 먼지를 털고 올린 첫 LP 트랙의 묵직한 끄덕임',
    tip: '하이햇 짝수 박자에 스윙(56%)을 걸어주면 딱딱했던 리듬에 바로 그루브가 살아납니다.',
    instruments: 'Chopped Soul Sample · Punchy Kick · Vinyl Crackle',
  },
  {
    id: 'insp-03',
    genre: 'K-POP Synthpop',
    bpm: '122 BPM',
    musicalKey: 'A major',
    moodLine: '여름밤 옥상 위에서 바람을 맞으며 뛰어나가고 싶은 청량한 에너지',
    tip: '프리코러스에서 킥을 2마디 정도 빼고 베이스 필터만 열었다가 후렴에서 한 번에 터뜨려 보세요.',
    instruments: 'Analog Pluck · Juno Pad · Crisp Clap · Funk Bass',
  },
  {
    id: 'insp-04',
    genre: 'Lo-Fi Chill',
    bpm: '76 BPM',
    musicalKey: 'D minor',
    moodLine: '혼자 남은 작업실, 식어가는 커피 한 잔과 창문 빗소리',
    tip: '완벽한 박자보다 멜로디 노트를 살짝 뒤로 미루고 앰비언스 소리를 얇게 깔면 정겨워집니다.',
    instruments: 'Felt Piano · Tape Wobble · Brush Snare · Rain Foley',
  },
  {
    id: 'insp-05',
    genre: 'Indie Acoustic',
    bpm: '104 BPM',
    musicalKey: 'G major',
    moodLine: '오후 네 시 해 질 녘, 아무 말 없이 걸었던 골목길의 기억',
    tip: '어쿠스틱 기타를 두 번 녹음해 좌우 60%씩 펼치면 중앙 보컬이 훨씬 포근하게 앉습니다.',
    instruments: 'Double Acoustic Guitar · Upright Bass · Shaker',
  },
  {
    id: 'insp-06',
    genre: 'UK Garage',
    bpm: '132 BPM',
    musicalKey: 'G minor',
    moodLine: '자정을 넘긴 지하철 막차 창밖으로 스쳐 가는 네온사인',
    tip: '스네어를 정박 2·4가 아닌 엇박에 섞어 찍고 짧은 보컬 찹(Chop)을 리듬 악기처럼 배치해 보세요.',
    instruments: 'Skippy Hi-Hat · Reese Bass · Stuttered Vocal Chop',
  },
  {
    id: 'insp-07',
    genre: 'Melodic Trap',
    bpm: '140 BPM',
    musicalKey: 'C# minor',
    moodLine: '말하지 못하고 삼킨 감정이 밤공기 속에서 선명해지는 순간',
    tip: '기타 루프나 피아노 아르페지오 하나로 뼈대를 먼저 잡은 뒤 808 슬라이드로 긴장감을 더해보세요.',
    instruments: 'Reverb Guitar · Crisp 808 · Rolling Hi-Hat',
  },
  {
    id: 'insp-08',
    genre: 'Neo-Soul',
    bpm: '84 BPM',
    musicalKey: 'Eb major',
    moodLine: '햇살이 커튼 틈으로 천천히 들어오는 일요일 정오의 나른함',
    tip: '메이저7·나인스(Maj9) 코드 보이싱에 베이스가 근음을 살짝 늦게 밟으면 특유의 쫀득함이 나옵니다.',
    instruments: 'Wurlitzer · Live Snare · Finger Bass · Backing Harmony',
  },
  {
    id: 'insp-09',
    genre: 'Alternative Rock',
    bpm: '126 BPM',
    musicalKey: 'E minor',
    moodLine: '참아왔던 답답함을 단숨에 토해내는 차고지 안의 드라이브 사운드',
    tip: '벌스는 베이스와 클린 톤 기타만 미니멀하게 가고, 후렴에서 디스토션 기타를 확 열어 대비를 주세요.',
    instruments: 'Overdriven Telecaster · Live Drum · P-Bass',
  },
  {
    id: 'insp-10',
    genre: 'City Pop',
    bpm: '112 BPM',
    musicalKey: 'Ab major',
    moodLine: '강변북로를 달리는 오픈카, 라디오에서 흐르는 80년대 말의 낭만',
    tip: '슬랩 베이스 라인과 글로켄슈필·브라스 숏 스탭을 섞으면 레트로 도시 감성이 살아납니다.',
    instruments: 'Slap Bass · DX7 Bell · Brass Stab · Chorus Guitar',
  },
  {
    id: 'insp-11',
    genre: 'Piano Ballad',
    bpm: '68 BPM',
    musicalKey: 'Bb major',
    moodLine: '다 전하지 못한 편지 마지막 줄에 남겨진 긴 여운',
    tip: '1절은 피아노와 보컬만 남기고, 2절 끝 브릿지에서 스트링 앙상블이 서서히 들어오게 해보세요.',
    instruments: 'Grand Piano · Cello Solo · Warm Strings',
  },
  {
    id: 'insp-12',
    genre: 'House / Dance Pop',
    bpm: '124 BPM',
    musicalKey: 'F# minor',
    moodLine: '조명이 꺼진 플로어 한가운데서 다시 뛰기 시작하는 심장 박동',
    tip: '피아노 하우스 코드에 킥 사이드체인을 시원하게 걸어 펌핑 그루브를 만들어 보세요.',
    instruments: 'M1 Organ Bass · House Piano · 909 Open Hat',
  },
  {
    id: 'insp-13',
    genre: 'Bedroom Pop',
    bpm: '98 BPM',
    musicalKey: 'C major',
    moodLine: '방 안 작은 책상 스탠드 아래서 혼자 흥얼거린 멜로디 조각',
    tip: '코러스 훅에서 속삭이듯 작게 부른 더블링 트랙을 뒤에 살짝 섞으면 친밀감이 배가됩니다.',
    instruments: 'Chorus Guitar · Tape Synth · Soft Drum Machine',
  },
  {
    id: 'insp-14',
    genre: 'Afrobeats / Dancehall',
    bpm: '102 BPM',
    musicalKey: 'D major',
    moodLine: '뜨거운 오후 모래사장을 스치는 선선한 바닷바람',
    tip: '3-3-2 당김음 리듬을 림샷과 마림바로 깔아두면 보컬이 올라가기만 해도 리듬이 완성됩니다.',
    instruments: 'Log Drum · Pluck Marimba · Nylon Guitar · Shaker',
  },
  {
    id: 'insp-15',
    genre: 'Synthwave',
    bpm: '116 BPM',
    musicalKey: 'A minor',
    moodLine: '비디오 테이프 속 멈춰 있던 밤의 고속도로 질주',
    tip: '스네어에 게이트 리버브(Gated Reverb)를 걸면 단숨에 80년대 레트로 질감이 잡힙니다.',
    instruments: 'Juno Arp · Fat Saw Bass · Gated Snare',
  },
  {
    id: 'insp-16',
    genre: 'Jazz Hiphop',
    bpm: '86 BPM',
    musicalKey: 'Bb minor',
    moodLine: '밤 산책 중 이어폰 너머로 들려오는 묵직하고 따뜻한 베이스 라인',
    tip: '화려한 멜로디 대신 재즈 피아노 4마디 루프 위에 담백한 독백 같은 랩/싱잉을 얹어보세요.',
    instruments: 'Walking Bass · Rhodes Chords · Dust Snare · Sax Riff',
  },
  {
    id: 'insp-17',
    genre: 'Hyperpop / Glitch',
    bpm: '152 BPM',
    musicalKey: 'E major',
    moodLine: '새벽 감성과 디지털 노이즈가 뒤섞여 반짝이는 혼돈의 1분',
    tip: '보컬 포먼트를 +3 정도 살짝 올리고 마디 끝에 0.5초 스톱 브레이크를 넣어 역동성을 주세요.',
    instruments: 'Distorted 808 · SuperSaw · Formant Vocal · Bitcrush',
  },
  {
    id: 'insp-18',
    genre: 'Acoustic R&B',
    bpm: '78 BPM',
    musicalKey: 'E major',
    moodLine: '따뜻한 차 한 잔 옆에서 천천히 꺼내 놓는 솔직한 고백',
    tip: '핑거스타일 나일론 기타와 핑거스냅(손가락 튕기기)만으로도 충분히 꽉 찬 인트로가 됩니다.',
    instruments: 'Nylon Guitar · Finger Snap · Subtle Sub Bass',
  },
  {
    id: 'insp-19',
    genre: 'Drill',
    bpm: '142 BPM',
    musicalKey: 'G minor',
    moodLine: '안개가 낮게 깔린 새벽 골목, 차갑지만 단단한 발걸음',
    tip: '3연음 하이햇 패턴 사이사이 빈 공간을 크게 남길수록 808 글라이드가 더 묵직하게 들립니다.',
    instruments: 'Dark Choir Pad · Sliding 808 · Counter Snare',
  },
  {
    id: 'insp-20',
    genre: 'Dream Pop',
    bpm: '110 BPM',
    musicalKey: 'D major',
    moodLine: '물안개 핀 호수 위를 천천히 떠가는 듯한 몽롱한 부유감',
    tip: '기타 딜레이 뒤에 긴 리버브를 물려 코드가 구름처럼 번지게 두고 보컬을 가까이에 두세요.',
    instruments: 'Shimmer Guitar · Tape Mellotron · Soft Tom',
  },
  {
    id: 'insp-21',
    genre: 'Funk / Nu-Disco',
    bpm: '118 BPM',
    musicalKey: 'F minor',
    moodLine: '미러볼 빛이 바닥에 흩어지는 금요일 밤의 경쾌한 스텝',
    tip: '클린 기타 컷팅(Mute Strum)과 신스 베이스의 옥타브 도약을 짝지으면 리듬감이 폭발합니다.',
    instruments: 'Mute Wah Guitar · Octave Synth Bass · Claps',
  },
  {
    id: 'insp-22',
    genre: 'K-Indie Band',
    bpm: '128 BPM',
    musicalKey: 'B major',
    moodLine: '페스티벌 잔디밭 위, 노을을 등지고 다 같이 소리 지르는 순간',
    tip: '코러스 뒷부분에 "워어어-" 같은 단순한 떼창 라인을 얹어 곡의 개방감을 키워보세요.',
    instruments: 'Crunch Guitar · Driving Snare · Bright Organ',
  },
  {
    id: 'insp-23',
    genre: 'Minimal Electronica',
    bpm: '120 BPM',
    musicalKey: 'C minor',
    moodLine: '시계 초침처럼 규칙적인 리듬 속에서 미세하게 피어나는 멜로디',
    tip: '한 마디마다 악기를 얹기보다, 필터 컷오프 오토메이션만으로 서사를 끌고 가보세요.',
    instruments: 'Plucked Modular · Deep Sine Kick · Whisper Vox',
  },
  {
    id: 'insp-24',
    genre: 'Bossa Nova Pop',
    bpm: '96 BPM',
    musicalKey: 'F major',
    moodLine: '햇볕 좋은 주말 낮, 창문을 활짝 열어두고 부르는 가벼운 콧노래',
    tip: '보사노바 클라베 리듬의 기타 아르페지오에 부드러운 플루트/신스 리드를 한 숟갈 얹어보세요.',
    instruments: 'Nylon Bossa Guitar · Rim Clave · Warm Electric Bass',
  },
  {
    id: 'insp-25',
    genre: 'Rage / High-Energy Trap',
    bpm: '148 BPM',
    musicalKey: 'F minor',
    moodLine: '멈춰 있던 엔진을 한계까지 밟아 올리는 거친 질주감',
    tip: '신스 리드 코드를 두텁게 디튠(Detune)시키고 짧은 어택의 펀치 808로 밀어붙여 보세요.',
    instruments: 'Detuned Lead Synth · Heavy 808 · Crispy Snare',
  },
  {
    id: 'insp-26',
    genre: 'Ambient Soul',
    bpm: '72 BPM',
    musicalKey: 'Ab major',
    moodLine: '눈을 감고 하루의 무게를 조용히 내려놓는 밤 12시',
    tip: '드럼을 30초 늦게 등장시키고 그 전까지는 패드와 보컬의 숨소리만으로 공간을 채워보세요.',
    instruments: 'Tape Pad · Soft Vocal Stack · Deep Sub',
  },
  {
    id: 'insp-27',
    genre: 'Pop Punk Revival',
    bpm: '160 BPM',
    musicalKey: 'A major',
    moodLine: '청춘의 무모함과 솔직함이 그대로 터져 나오는 질주형 훅',
    tip: '4마디 인트로에서 기타 리프 하나로 귀를 붙잡은 뒤 바로 풀 밴드 드롭으로 진입해 보세요.',
    instruments: 'Power Chord Guitar · Fast Snare · Bright Vocal',
  },
  {
    id: 'insp-28',
    genre: 'Pluggnb',
    bpm: '134 BPM',
    musicalKey: 'Eb major',
    moodLine: '유리구슬처럼 맑은 멜로디 위로 흐르는 가볍고 몽환적인 플로우',
    tip: '맑은 로즈 피아노와 스트링 숏 노트에 심플한 트랩 808만 얹어도 공간이 풍성해집니다.',
    instruments: 'Sparkling EP · Light Bell · Clean 808 · Crisp Clap',
  },
  {
    id: 'insp-29',
    genre: '2-Step / Chill Pop',
    bpm: '128 BPM',
    musicalKey: 'Bb major',
    moodLine: '바쁜 도심 한복판에서 나만의 리듬으로 걸음을 맞춰 걷는 오후',
    tip: '짧게 끊어지는 피치 업 보컬 샘플을 훅 앞뒤에 배치하면 중독성이 빠르게 올라갑니다.',
    instruments: 'Vocal Chop · Sub Bass · Syncopated Kick',
  },
  {
    id: 'insp-30',
    genre: 'Folk Singer-Songwriter',
    bpm: '82 BPM',
    musicalKey: 'C major',
    moodLine: '특별한 꾸밈없이 지금 내 마음 그대로를 건네는 한 소절',
    tip: '오늘은 복잡한 편곡 생각 대신, 가장 솔직한 문장 한 줄을 가사 첫 머리에 바로 써보세요.',
    instruments: 'Acoustic Guitar · Harmonica · Natural Room Mic',
  },
  {
    id: 'insp-31',
    genre: 'Deep House',
    bpm: '122 BPM',
    musicalKey: 'D minor',
    moodLine: '새벽 공기를 가르며 끝없이 이어지는 드라이브 도로',
    tip: '마이너7 코드를 스탭(Stab) 리듬으로 툭툭 찍고 딜레이 피드백을 천천히 열어보세요.',
    instruments: 'Deep Organ Bass · Filtered Stab · Crisp Hat',
  },
  {
    id: 'insp-32',
    genre: 'Retro Soul',
    bpm: '90 BPM',
    musicalKey: 'G minor',
    moodLine: '오래된 흑백 사진 속에서 따뜻하게 웃고 있는 지난 계절',
    tip: '드럼 전체를 모노 버스로 모으고 스프링 리버브를 살짝 걸면 빈티지 스튜디오 질감이 살아납니다.',
    instruments: 'Warm Drum Kit · Hammond Organ · Brass Fill',
  },
  {
    id: 'insp-33',
    genre: 'Chill Trap / R&B',
    bpm: '108 BPM',
    musicalKey: 'A minor',
    moodLine: '달빛 아래 조용히 주고받는 미소와 말줄임표의 거리감',
    tip: '하프타임(Half-time) 드럼 느낌으로 리듬을 쪼개면 보컬이 훨씬 여유롭게 흐릅니다.',
    instruments: 'Muted Synth Bell · Sub Glide · Snap & Rim',
  },
  {
    id: 'insp-34',
    genre: 'Electropop',
    bpm: '116 BPM',
    musicalKey: 'C minor',
    moodLine: '빗방울이 유리창을 두드리는 리듬에 맞춰 떠오른 후렴구',
    tip: '코러스에서 보컬과 똑같은 멜로디를 신스 리드로 작게 겹쳐 주면 귀에 훨씬 강하게 남습니다.',
    instruments: 'Synth Pluck · Punchy Kick · Vocal Doubler',
  },
  {
    id: 'insp-35',
    genre: 'Cinematic Hip-Hop',
    bpm: '88 BPM',
    musicalKey: 'E minor',
    moodLine: '영화 엔딩 크레딧이 올라가기 직전, 모든 장면이 스쳐 가는 웅장함',
    tip: '저음 첼로/브라스 스웰로 4마디를 끌어올린 뒤 묵직한 붐뱁 킥으로 착지시켜 보세요.',
    instruments: 'Brass Swell · Staccato Strings · Heavy Boom-Bap',
  },
  {
    id: 'insp-36',
    genre: 'Acoustic Lo-Fi Pop',
    bpm: '94 BPM',
    musicalKey: 'E major',
    moodLine: '완벽하지 않아도 괜찮다고 다정하게 건네는 오늘의 작은 위로',
    tip: '녹음 중 들어간 기타 줄 긁히는 소리나 짧은 숨소리를 지우지 말고 그대로 살려보세요.',
    instruments: 'Raw Acoustic · Soft Rhodes · Gentle Kick & Brush',
  },
];

export const LOUNGE_POLLS: LoungePoll[] = [
  {
    id: 'poll-lyric-moment',
    tag: '작업 습관',
    question: '멜로디나 가사 아이디어가 가장 잘 떠오르는 순간은?',
    options: [
      { id: 'dawn', label: '새벽 2시, 다들 잠든 작업실', baseVotes: 38 },
      { id: 'shower', label: '샤워할 때 / 멍때릴 때', baseVotes: 29 },
      { id: 'transit', label: '지하철 · 버스 창밖 볼 때', baseVotes: 24 },
      { id: 'deadline', label: '발매·마감 코앞에 닥쳤을 때', baseVotes: 15 },
    ],
  },
  {
    id: 'poll-mix-pain',
    tag: '믹싱 공감',
    question: '트랙 작업할 때 제일 오래 붙잡고 고민하게 되는 파트는?',
    options: [
      { id: 'vocal', label: '보컬 톤 · 반주에 자연스럽게 묻히기', baseVotes: 44 },
      { id: 'lowend', label: '킥 & 베이스 저역대 펀치감 정리', baseVotes: 36 },
      { id: 'arrangement', label: '곡 구성(벌스 → 코러스 연결)', baseVotes: 19 },
      { id: 'master', label: '최종 음압(LUFS) & 선명도', baseVotes: 22 },
    ],
  },
  {
    id: 'poll-ai-stance',
    tag: 'AI 작업',
    question: '내 음악 작업에서 AI 툴 활용, 어디까지 괜찮다고 보시나요?',
    options: [
      { id: 'mix-master', label: '믹스 분석 · 마스터링 · 라임 보조까지 OK', baseVotes: 47 },
      { id: 'idea', label: '데모 스케치 · 영감 얻기 용도로 활용', baseVotes: 33 },
      { id: 'cover-only', label: '앨범 커버 · 유통 메타 보조 위주', baseVotes: 18 },
      { id: 'human-only', label: '가급적 모든 과정을 직접 손으로', baseVotes: 12 },
    ],
  },
  {
    id: 'poll-release-format',
    tag: '발매 계획',
    question: '다음에 준비 중인 발매 형태는 어떤 쪽에 가장 가까우신가요?',
    options: [
      { id: 'single', label: '임팩트 있는 디지털 싱글 1~2곡', baseVotes: 52 },
      { id: 'ep', label: '분위기 있는 EP (4~6곡)', baseVotes: 27 },
      { id: 'lp', label: '꽉 채운 정규 앨범 (7곡 이상)', baseVotes: 11 },
      { id: 'demo', label: '아직 데모 다듬는 중 (발매 미정)', baseVotes: 29 },
    ],
  },
  {
    id: 'poll-monitor-env',
    tag: '작업 환경',
    question: '최종 사운드 체크할 때 가장 믿고 확인하는 환경은?',
    options: [
      { id: 'headphone', label: '모니터 헤드폰 + 작업실 스피커', baseVotes: 41 },
      { id: 'earphones', label: '평소 쓰는 무선 이어폰 (에어팟 등)', baseVotes: 37 },
      { id: 'car', label: '차 안 스피커 (카 오디오 체크)', baseVotes: 23 },
      { id: 'phone', label: '스마트폰 내장 스피커 (모노 감각)', baseVotes: 14 },
    ],
  },
  {
    id: 'poll-first-step',
    tag: '작곡 루틴',
    question: '새 곡을 시작할 때 보통 무엇부터 제일 먼저 만드시나요?',
    options: [
      { id: 'chords', label: '피아노 · 기타 코드 진행부터', baseVotes: 42 },
      { id: 'drums', label: '드럼 리듬 & 베이스 그루브부터', baseVotes: 31 },
      { id: 'hook', label: '후렴 보컬 멜로디 / 가사 한 줄부터', baseVotes: 28 },
      { id: 'sample', label: '맘에 드는 샘플 / 신스 사운드 찾기부터', baseVotes: 19 },
    ],
  },
  {
    id: 'poll-cover-vibe',
    tag: '커버 감성',
    question: '앨범 커버를 고를 때 가장 끌리는 분위기는?',
    options: [
      { id: 'photo', label: '필름 카메라 감성의 현실 스냅', baseVotes: 39 },
      { id: 'minimal', label: '타이포와 여백 중심의 미니멀 그래픽', baseVotes: 35 },
      { id: 'dreamy', label: '몽환적인 일러스트 · 추상 아트', baseVotes: 25 },
      { id: 'neon', label: '강렬한 대비와 3D · 네온 톤', baseVotes: 17 },
    ],
  },
  {
    id: 'poll-collab-style',
    tag: '협업 취향',
    question: '다른 뮤지션과 협업할 때 가장 선호하는 방식은?',
    options: [
      { id: 'beat-top', label: '프로듀서 비트 + 탑라이너/보컬 분업', baseVotes: 45 },
      { id: 'feat', label: '내 곡 피처링 1절 품앗이', baseVotes: 31 },
      { id: 'mix-swap', label: '서로 곡 크로스 피드백 & 믹스 도움', baseVotes: 28 },
      { id: 'studio-jam', label: '오프라인 만나서 즉흥 잼', baseVotes: 14 },
    ],
  },
];

function kstDayIndex(): number {
  const kstMs = Date.now() + 9 * 60 * 60 * 1000;
  return Math.floor(kstMs / (24 * 60 * 60 * 1000));
}

export function getDailyDefaultInspiration(): InspirationCard {
  const idx = Math.abs(kstDayIndex()) % INSPIRATION_CARDS.length;
  return INSPIRATION_CARDS[idx];
}

export function pickRandomInspiration(excludeId?: string): InspirationCard {
  const pool =
    excludeId && INSPIRATION_CARDS.length > 1
      ? INSPIRATION_CARDS.filter((c) => c.id !== excludeId)
      : INSPIRATION_CARDS;
  const idx = Math.floor(Math.random() * pool.length);
  return pool[idx] ?? INSPIRATION_CARDS[0];
}

export function getCurrentLoungePoll(): LoungePoll {
  const weekIdx = Math.floor(Math.abs(kstDayIndex()) / 7);
  return LOUNGE_POLLS[weekIdx % LOUNGE_POLLS.length];
}
