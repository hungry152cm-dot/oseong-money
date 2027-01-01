(() => {
  'use strict';

  // ================= 상수 =================
  const APP_VERSION = '20270101154707'; // scripts/bump-version.sh 가 배포 때마다 바꿈
  const CFG = window.APP_CONFIG || {};
  const REMOTE = !!(CFG.SUPABASE_URL && CFG.SUPABASE_ANON_KEY);

  const OWNERS = {
    mom: { label: '엄마', color: 'var(--mom)' },
    dad: { label: '아빠', color: 'var(--dad)' },
    jiwon: { label: '지원', color: 'var(--jiwon)' },
    common: { label: '공통', color: 'var(--common)' }, // 수입에는 없음
  };
  // 중요도 색. 번호는 저장되는 값이라 바꾸지 말 것 (3번 주황은 없앰 → 중요로 표시)
  const LEVELS = {
    7: { label: '절대', color: 'var(--lv7)' }, // 검정
    6: { label: '선물', color: 'var(--lv6)' }, // 파랑
    4: { label: '중요', color: 'var(--lv4)' }, // 빨강
    2: { label: '보통', color: 'var(--lv2)' }, // 노랑
    1: { label: '생활', color: 'var(--lv1)' }, // 초록
    5: { label: '사치', color: 'var(--lv5)' }, // 보라
    0: { label: '없음', color: 'var(--lv0)' }, // 회색
  };
  const LEVEL_ORDER = [7, 6, 4, 2, 1, 5, 0]; // 화면에 보이는 순서
  const lvOf = (l) => { const n = Number(l) || 0; return n === 3 ? 4 : LEVELS[n] ? n : 0; };
  // 정렬용 중요도 순서. 저금은 중요도를 안 쓰므로 모두 같게 (저장된 값은 그대로 둠)
  const lvRank = (o) => (o.e.kind === 'saving' ? 0 : LEVEL_ORDER.indexOf(lvOf(o.level)));
  const DEFAULT_PIN = '0313';
  // 카테고리: key → 이름 (key는 저장되는 값이라 바꾸지 말 것)
  const CATS = {
    expense: {
      food: '식비', house: '주거·관리비', transport: '교통·차량', insurance: '보험·통신', subscribe: '구독', /* 통신(phone)은 보험과 합침: 아래 CAT_MERGE */
      edu: '교육·육아', health: '쇼핑', living: '생활·의료', /* 키(health·living)는 저장값이라 그대로, 이름·그림만 바꿈 */ event: '경조사·선물', leisure: '여가·외식', etc: '기타',
    },
    saving: { deposit: '적금', housing: '청약', savings: '예금', invest: '투자', emergency: '비상금', etc: '기타' }, // housing = 청약통장 (그림: 정원 있는 집)
    income: { salary: '월급', side: '부수입', etc: '기타' },
  };
  // 카테고리 그림: Fluent Emoji Flat(마이크로소프트, MIT) 납작한 그림. 파일은 emoji/<카테고리 키>.svg
  // 그림마다 가장 많이 쓰인 선명한 색(그림에서 자동 추출). 이 색을 --tint 만큼 옅게 깔아 칸 바탕으로 씀
  const CAT_MAIN = {"deposit": "#f9c23c", "edu": "#321b41", "emergency": "#8d65c5", "etc": "#fac87c", "event": "#fcd53f", "fixed": "#f8312f", "food": "#c9c0d4", "health": "#00a6ed", "house": "#f3c07b", "housing": "#00d26a", "insurance": "#00a6ed", "invest": "#319fe7", "leisure": "#7d4533", "living": "#fcd53f", "normal": "#00a6ed", "phone": "#321b41", "salary": "#f3c07b", "savings": "#321b41", "side": "#aeddff", "subscribe": "#83cbff", "transport": "#f8312f"};
  const CAT_SOFT = new Set(['fixed']); // 바탕이 너무 진해 보이는 그림은 한 단계 옅게 (--tint-soft)
  const catIcon = (key) => `<div class="cat-ic${CAT_SOFT.has(key) ? ' soft' : ''}" style="--c:${CAT_MAIN[key] || 'var(--text-3)'}"><img src="emoji/${key}.svg?v=${APP_VERSION}" alt="" width="20" height="20" decoding="sync" /></div>`; // 미리 받아 둔 그림이라 바로 그림 (async면 다시 그릴 때 한 순간 빈칸)
  // 카테고리 그림을 로그인하자마자 미리 받아 둠 → 처음 줄을 펼칠 때 그림이 늦게 뜨지 않음
  const iconCache = [];
  const preloadIcons = () => {
    if (iconCache.length) return;
    Object.keys(CAT_MAIN).forEach((k) => { const im = new Image(); im.src = `emoji/${k}.svg?v=${APP_VERSION}`; im.decode?.().catch(() => {}); iconCache.push(im); });
  };

  // 내역 종류 3가지: 지출 / 저금 / 수입
  const KINDS = {
    expense: { label: '지출', sign: '-', cls: '', firstCat: 'food', placeholder: '예) 관리비, 장보기, 보험료' },
    saving: { label: '저금', sign: '', cls: 'saving', firstCat: 'deposit', placeholder: '예) 청약, 적금, 아이 통장' },
    income: { label: '수입', sign: '+', cls: 'income', firstCat: 'salary', placeholder: '예) 월급, 부수입' },
  };
  const KIND_ORDER = ['expense', 'saving', 'income'];
  // 합친 카테고리: 예전 키로 저장된 내역도 합친 카테고리로 보임 (고쳐서 저장하면 새 키로 바뀜)
  const CAT_MERGE = { expense: { phone: 'insurance' } };
  const catOf = (e) => { const c = CAT_MERGE[e.kind]?.[e.category] || e.category; return (CATS[e.kind] || {})[c] ? c : 'etc'; };
  // 고정지출 = 반복(매주·매월·매년) 지출. 예전 '구분(일반/고정)' 항목은 없앰
  const isFixed = (e) => e.cycle && e.cycle !== 'once';
  // 반복 기준일: 매월은 monthDay(1~31, 없는 달은 말일), 매주·매년은 시작 날짜의 요일·월일
  const monthDayOf = (e) => Number(e.monthDay) || Number(e.date.slice(8, 10));
  const addDays = (ds, n) => { const [y, m, d] = ds.split('-').map(Number); const t = new Date(y, m - 1, d + n); return `${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())}`; };
  const cycleText = (e) => {
    if (e.cycle === 'weekly') return `매주 ${WD[weekday(e.date)]}요일`;
    if (e.cycle === 'monthly') return `매월 ${monthDayOf(e)}일`;
    if (e.cycle === 'yearly') return `매년 ${Number(e.date.slice(5, 7))}월 ${Number(e.date.slice(8, 10))}일`;
    return '한 번';
  };
  // 지출 결제 수단 (선택 안 해도 됨)
  const PAYS = { card: '카드', cash: '현금' };
  const CYCLES = { once: '한 번', weekly: '매주', monthly: '매월', yearly: '매년' };

  // ================= 유틸 =================
  const $ = (s, el = document) => el.querySelector(s);
  const pad = (n) => String(n).padStart(2, '0');
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = (n) => Math.round(Number(n) || 0).toLocaleString('ko-KR');
  const won = (n) => `${num(n)}원`;
  const todayStr = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
  const daysIn = (ym) => { const [y, m] = ym.split('-').map(Number); return new Date(y, m, 0).getDate(); };
  // 반복 항목에서 ds 날짜가 몇 번째인지 (0부터). 반복 횟수(times) 계산에 씀
  const occIndex = (e, ds) => {
    const [y1, m1] = e.date.split('-').map(Number), [y2, m2] = ds.split('-').map(Number);
    if (e.cycle === 'weekly') return Math.round((Date.UTC(y2, m2 - 1, Number(ds.slice(8))) - Date.UTC(y1, m1 - 1, Number(e.date.slice(8)))) / 6048e5);
    if (e.cycle === 'yearly') return y2 - y1;
    return (y2 - y1) * 12 + (m2 - m1);
  };
  // 가계부 시작 달: 이보다 앞 달은 볼 수도, 입력할 수도 없음
  const START_YM = '2026-12';
  const clampYM = (ym) => (ym < START_YM ? START_YM : ym);
  const yearMode = () => state.view === 'stats' && state.statsMode === 'year'; // 통계 연도별 보기
  const addMonth = (ym, n) => { const [y, m] = ym.split('-').map(Number); const d = new Date(y, m - 1 + n, 1); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; };
  const weekday = (ds) => { const [y, m, d] = ds.split('-').map(Number); return new Date(y, m - 1, d).getDay(); };
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const WD = ['일', '월', '화', '수', '목', '금', '토'];

  // 선 아이콘 (24px, currentColor)
  const CLOSE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';
  const IC_HOME = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z"/></svg>';
  const IC_STATS = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></svg>';
  const IC_ASSET = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 7V5a1 1 0 0 0-1-1H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v4M3 6v12a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1v-4"/><path d="M21 12h-4a2 2 0 0 0 0 4h4z"/></svg>'; // 지갑
  const IC_GEAR = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1.08-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1.08 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>'; // 톱니바퀴
  const IC_LIST = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01"/></svg>';
  const REFRESH = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 12a8 8 0 1 1-2.34-5.66"/><path d="M20 4v4.5h-4.5"/></svg>';
  const MENU = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16"/></svg>';
  const CHEV_L = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 18l-6-6 6-6"/></svg>';
  const CHEV_R = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 18l6-6-6-6"/></svg>';
  const CHEV_D = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>';

  async function sha256(s) {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('oseong:' + s));
    return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
  }
  const ls = {
    get(k, d = null) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
    del(k) { try { localStorage.removeItem(k); } catch {} },
  };

  // ================= 저장소 =================
  // 결과 형태: { ok: true, ... } | { ok: false, error: 'pin' | 'locked' | 'network' }
  const RemoteStore = {
    async rpc(fn, body) {
      try {
        const res = await fetch(`${CFG.SUPABASE_URL.replace(/\/$/, '')}/rest/v1/rpc/${fn}`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            apikey: CFG.SUPABASE_ANON_KEY,
            // 예전 anon 키(JWT)일 때만 Authorization도 보냄. 새 publishable 키는 apikey만
            ...(CFG.SUPABASE_ANON_KEY.startsWith('eyJ') ? { Authorization: `Bearer ${CFG.SUPABASE_ANON_KEY}` } : {}),
          },
          body: JSON.stringify(body),
        });
        if (!res.ok) return { ok: false, error: 'network', detail: await res.text() };
        return await res.json();
      } catch (e) {
        return { ok: false, error: 'network', detail: String(e) };
      }
    },
    check: (pin) => RemoteStore.rpc('ledger_check', { p_pin: pin }),
    list: (pin) => RemoteStore.rpc('ledger_list', { p_pin: pin }),
    save: (pin, upserts = [], deletes = []) => RemoteStore.rpc('ledger_save', { p_pin: pin, p_upserts: upserts, p_deletes: deletes }),
    changePin: (pin, next) => RemoteStore.rpc('ledger_change_pin', { p_pin: pin, p_new: next }),
  };

  const LocalStore = {
    // 처음 PIN은 DEFAULT_PIN. 메뉴(☰) › 비밀번호 변경으로 바꾸면 그 값으로 저장됨
    async check(pin) {
      const hash = ls.get('om.pinhash') || (await sha256(DEFAULT_PIN));
      return (await sha256(pin)) === hash ? { ok: true } : { ok: false, error: 'pin' };
    },
    async list(pin) {
      const c = await LocalStore.check(pin); if (!c.ok) return c;
      return { ok: true, entries: Object.values(ls.get('om.entries', {})) };
    },
    async save(pin, upserts = [], deletes = []) {
      const c = await LocalStore.check(pin); if (!c.ok) return c;
      const all = ls.get('om.entries', {});
      upserts.forEach((e) => { all[e.id] = e; });
      deletes.forEach((id) => { delete all[id]; });
      ls.set('om.entries', all);
      return { ok: true };
    },
    async changePin(pin, next) {
      const c = await LocalStore.check(pin); if (!c.ok) return c;
      ls.set('om.pinhash', await sha256(next)); return { ok: true };
    },
  };
  const Store = REMOTE ? RemoteStore : LocalStore;

  // ================= 상태 =================
  const state = {
    pin: null,
    entries: [],
    month: clampYM(todayStr().slice(0, 7)),
    statsMode: 'year', // 통계: 연도별(기본) | 월별. 앱을 열 때마다 연도별로 시작
    owner: 'all',    // 탭: all | fixed | mom | dad | jiwon
    open: new Set(), // 홈에서 펼친 줄 (kind[-part]:category)
    withLocked: ls.get('om.withLocked', true) !== false, // 자산에 묶인 자산(보증금 등) 포함 (이 기기에 기억)
    fixedWithJiwon: ls.get('om.fixedWithJiwon', true) !== false, // 고정 탭에 지원 내역 포함 (이 기기에 기억)
    loading: false,  // 처음 목록을 불러오는 중
    skeleton: false, // 불러오기가 길어져서 스켈레톤을 보여주는 중
    refreshing: false,
    view: 'home',    // 아래 탭: home | stats | history
    tabbar: ls.get('om.tabbar', true) !== false, // 아래 탭 켜고 끄기 (메뉴에서 스위치 하나, 이 기기에 기억)
  };
  const sheetOpen = () => !!$('#sheet-root').innerHTML;

  // ================= 반복 내역 펼치기 =================
  // 반복(매주/매월/매년) 항목은 한 번만 저장하고, 각 달에 자동으로 나타나게 계산합니다.
  // overrides[YYYY-MM] = { amount, title, level, memo, skip } 로 특정 달만 수정/제외.
  function occurrences(e, M) {
    const startM = e.date.slice(0, 7);
    if (M < startM) return [];
    if (e.cycle !== 'once' && e.endMonth && M > e.endMonth) return [];
    const ov = (e.overrides || {})[M] || {};
    if (ov.skip) return [];
    const dim = daysIn(M);
    const day = Number(e.date.slice(8, 10));
    const mday = monthDayOf(e);
    const mk = (d) => ({
      e, key: `${e.id}@${M}-${pad(d)}`, date: `${M}-${pad(d)}`, n: e.times ? occIndex(e, `${M}-${pad(d)}`) + 1 : 0,
      amount: ov.amount ?? e.amount, title: ov.title ?? e.title, level: ov.level ?? e.level, memo: ov.memo ?? e.memo, pay: ov.pay ?? e.pay,
      overridden: Object.keys(ov).length > 0,
    });
    if (e.cycle === 'once') return startM === M ? [mk(day)] : [];
    return repeatOccs(e, M, mk, dim, day, mday).filter((o) => !e.times || o.n <= e.times); // 반복 횟수를 채우면 끝
  }
  function repeatOccs(e, M, mk, dim, day, mday) {
    const startM = e.date.slice(0, 7);
    switch (e.cycle) {
      case 'monthly': return [mk(Math.min(mday, dim))];
      case 'yearly': return M.slice(5) === startM.slice(5) ? [mk(Math.min(day, dim))] : [];
      case 'weekly': {
        const wd = weekday(e.date), out = [];
        for (let d = 1; d <= dim; d++) {
          const ds = `${M}-${pad(d)}`;
          if (ds >= e.date && weekday(ds) === wd) out.push(mk(d));
        }
        return out;
      }
      default: return [];
    }
  }
  const monthOccs = (M) => state.entries.flatMap((e) => occurrences(e, M));

  // ================= 자산 승인 =================
  // 달마다 모은 돈(저금)은 승인해야 자산에 들어감. 승인 기록은 내역 목록에 특별한 줄 하나로 저장
  // (날짜를 먼 미래로 둬서 어느 달 목록에도 안 나옴. 예전 버전 앱에서도 안전)
  // approved[YYYY-MM]['사람:카테고리'] = 그 달에 자산으로 넣은 금액
  const ASSET_ID = '_assets';
  const assetRec = () => state.entries.find((e) => e.id === ASSET_ID);
  const approvedOf = (ym) => (assetRec()?.approved || {})[ym] || {};
  // seen[YYYY-MM] = 그 달 저금 중 이미 물어보고 정리한 금액 (승인하거나 고쳐서 넣은 것). 없으면 예전 방식(approved − manual)
  const blankAssetRec = () => ({ id: ASSET_ID, kind: 'meta', date: '9999-12-01', cycle: 'once', amount: 0, title: '자산 승인 기록', owner: 'common', category: 'etc' });
  const savingsNow = (ym) => { const now = {}; monthOccs(ym).filter((o) => o.e.kind === 'saving').forEach((o) => { const k = `${o.e.owner}:${catOf(o.e)}`; now[k] = (now[k] || 0) + Number(o.amount || 0); }); return now; };
  function seenOf(ym) {
    const rec = assetRec() || {};
    if (rec.seen?.[ym]) return rec.seen[ym];
    const man = (rec.manual || {})[ym] || {};
    return Object.fromEntries(Object.entries(approvedOf(ym)).map(([k, v]) => [k, v - (man[k] || 0)]));
  }
  // 그 달 아직 안 물어본 저금 (사람:카테고리 → 금액). 승인 뒤에 더 넣은 저금도 차이만큼 다시 물어봄
  function pendingOf(ym) {
    const seen = seenOf(ym), out = {};
    Object.entries(savingsNow(ym)).forEach(([k, v]) => { const d = v - (seen[k] || 0); if (d > 0) out[k] = d; });
    return out;
  }
  // 물어볼 줄: 처음 묻는 달은 저금 내역 하나하나, 이미 정리한 달에 더 넣었으면 사람·종류별 늘어난 만큼
  function pendingRows(ym) {
    const p = pendingOf(ym), fresh = !Object.keys(seenOf(ym)).length, ord = Object.keys(OWNERS);
    if (fresh) return monthOccs(ym).filter((o) => o.e.kind === 'saving' && Number(o.amount) > 0)
      .sort((x, z) => ord.indexOf(x.e.owner) - ord.indexOf(z.e.owner) || z.amount - x.amount)
      .map((o) => { const t = catOf(o.e) === 'housing' ? housingName(o.e.owner) : cleanName(o.title); return { owner: o.e.owner, cat: catOf(o.e), key: `${o.e.owner}:${catOf(o.e)}${t ? `:${t}` : ''}`, name: o.title || CATS.saving[catOf(o.e)], amount: Number(o.amount) }; });
    return Object.entries(p).map(([k, v]) => { const [owner, cat] = k.split(':'); return { owner, cat, key: k, name: `${(OWNERS[owner] || OWNERS.common).label} ${CATS.saving[cat] || '저금'} (더 넣은 것)`, amount: v }; })
      .sort((x, z) => ord.indexOf(x.owner) - ord.indexOf(z.owner) || z.amount - x.amount);
  }
  // 자산 기록 고치기: 먼저 그 달의 seen을 적어 둬서(예전 방식 달도) 고친 뒤 다시 묻지 않게
  const editAssetRec = (ym, fn) => {
    const rec = assetRec() || blankAssetRec();
    const approved = { ...(rec.approved || {}) }, seen = { ...(rec.seen || {}) };
    if (ym !== 'base' && !seen[ym]) seen[ym] = seenOf(ym);
    fn(approved, seen);
    return { ...rec, approved, seen };
  };
  // 물어볼 달: 시작 달부터 이번 달까지 중 아직 안 넣은 저금이 있는 가장 이른 달
  const monthsUpTo = (M) => { const out = []; for (let ym = START_YM; ym <= M && out.length < 600; ym = addMonth(ym, 1)) out.push(ym); return out; };
  const pendingMonth = () => monthsUpTo(todayStr().slice(0, 7)).find((ym) => Object.keys(pendingOf(ym)).length);
  // 자산 직접 추가: 언제 · 금액 · 종류 → 그 달 자산에 더함 (내역·통계에는 안 들어감)
  // 언제: "기존 자산"(가계부 시작 전부터 있던 돈, 키 'base' → 모든 달에 포함) 또는 시작 달 ~ 이번 달
  // 자산 종류 이름·그림: 정해진 종류(적금·예금…) 또는 직접 입력한 이름('c_이름', 그림은 기타)
  const assetCatName = (c) => CATS.saving[c] || (c.startsWith('c_') ? c.slice(2) : '기타');
  const assetCatIcon = (c) => catIcon(CATS.saving[c] ? c : 'etc');
  // 자산 키: '사람:종류' 또는 '사람:종류:이름'(내역의 통장 이름처럼. 예: mom:deposit:하나 청년도약)
  // rest = 사람 뒤 부분('종류' 또는 '종류:이름'). 이름이 있으면 이름으로, 없으면 종류 이름으로 보여줌
  const akRest = (k) => k.slice(k.indexOf(':') + 1);
  const akCat = (rest) => rest.split(':')[0];
  const akName = (rest) => rest.split(':').slice(1).join(':') || assetCatName(akCat(rest));
  // 청약은 엄마 청약 · 아빠 청약 두 개뿐: 이름을 사람으로 정함 (내역 이름과 상관없이)
  const HOUSING_OWNERS = ['mom', 'dad'];
  const housingName = (ow) => `${(OWNERS[ow] || OWNERS.common).label} 청약`;
  const cleanName = (t) => String(t || '').replace(/:/g, ' ').trim().slice(0, 30);
  // 이름 고르기 목록: 그 종류로 저장된 저금 내역 이름 + 이미 자산에 넣은 이름 (입력칸에서 검색됨)
  function assetNames(cat) {
    const set = new Set();
    state.entries.forEach((e) => { if (e.kind === 'saving' && catOf(e) === cat && e.title) set.add(cleanName(e.title)); });
    Object.values(assetRec()?.approved || {}).forEach((m) => Object.keys(m).forEach((k) => { const r = akRest(k); if (r.includes(':') && akCat(r) === cat) set.add(akName(r)); }));
    Object.entries(accMeta()).forEach(([n, v]) => { if (!v.hidden && metaCat(v) === cat) set.add(n); }); // 설정에서 추가한 통장
    return [...set].filter(Boolean).sort((a, b) => a.localeCompare(b, 'ko'));
  }
  const ymLabel = (ym) => (ym === 'base' ? '기존 자산' : `${ym.slice(0, 4)}년 ${Number(ym.slice(5))}월`);
  function openAssetForm() {
    const last = [todayStr().slice(0, 7), state.month].sort()[1];
    const f = { ym: state.month < START_YM ? START_YM : state.month, owner: 'common', category: 'deposit', amount: '' }; // 자산은 언제나 공통 (사람 고르지 않음)
    const yms = ['base', ...monthsUpTo(last)];
    const draw = () => `
      <h2>자산 추가</h2>
      <div class="field"><span class="label">언제</span>
        <div class="field-stack">
          <div class="seg" role="group" aria-label="언제">${[['base', '기존 자산'], ['month', '월 지정']].map(([k, label]) => `<button type="button" data-when="${k}" class="${(f.ym === 'base') === (k === 'base') ? 'active' : ''}">${label}</button>`).join('')}</div>
          ${f.ym === 'base' ? '<p class="field-hint">가계부 쓰기 전부터 있던 돈이에요. 모든 달 자산에 들어가요</p>'
            : `<label class="select"><select id="a-ym" class="text-input" aria-label="달">${yms.filter((v) => v !== 'base').map((v) => `<option value="${v}" ${v === f.ym ? 'selected' : ''}>${ymLabel(v)}</option>`).join('')}</select>${CHEV_D}</label>`}
        </div></div>
      <div class="field"><label class="label" for="a-amount">금액</label>
        <div class="amount-input"><input id="a-amount" inputmode="numeric" autocomplete="off" placeholder="0" value="${f.amount ? num(f.amount) : ''}" /><span>원</span></div></div>
      <div class="field"><span class="label">종류</span><div class="cat-pick" role="group" aria-label="종류">${Object.entries(CATS.saving).map(([k, name]) => `<button type="button" data-cat-k="${k}" class="${f.category === k ? 'active' : ''}">${name}</button>`).join('')}<button type="button" data-cat-k="_custom" class="${f.category === '_custom' ? 'active' : ''}">직접 입력</button></div>
        ${f.category === '_custom' ? `<input id="a-cat-name" class="text-input cat-custom" placeholder="예) 연금, 전세보증금, 금" value="${esc(f.customName || '')}" maxlength="20" />` : ''}</div>
      ${ACC_CATS.includes(f.category) ? (() => {
        // 적금·비상금: 관리 목록에서 고르는 드롭다운, 맨 아래 "+ 새 ○○ 추가" → 이름 입력칸
        const accs = savingAccounts(f.category);
        if (f.acc == null || (f.acc !== '__new' && !accs.some((x) => x.name === f.acc))) f.acc = accs[0]?.name || '__new';
        return `<div class="field"><label class="label" for="a-acc">${CATS.saving[f.category]}</label>
          <div class="field-stack">
            <label class="select"><select id="a-acc" class="text-input">${accs.map((x) => `<option value="${esc(x.name)}" ${x.name === f.acc ? 'selected' : ''}>${esc(x.name)} (${(OWNERS[x.owner] || OWNERS.common).label})</option>`).join('')}<option value="__new" ${f.acc === '__new' ? 'selected' : ''}>＋ 새 ${CATS.saving[f.category]} 추가</option></select>${CHEV_D}</label>
            ${f.acc === '__new' ? `<input id="a-name" class="text-input" placeholder="새 ${CATS.saving[f.category]} 이름" value="${esc(f.name || '')}" maxlength="30" />` : ''}
          </div></div>`; })()
      : f.category === 'housing' ? `<div class="field"><span class="label">누구 청약</span><div class="seg" role="group" aria-label="누구 청약">${HOUSING_OWNERS.map((ow) => `<button type="button" data-housing="${ow}" class="${(f.housing || 'mom') === ow ? 'active' : ''}">${housingName(ow)}</button>`).join('')}</div></div>`
      : f.category === '_custom' ? '' : `<div class="field"><label class="label" for="a-name">이름</label>
        <input id="a-name" class="text-input" list="a-names" autocomplete="off" placeholder="예) 통장 이름 (비워도 돼요)" value="${esc(f.name || '')}" maxlength="30" />
        <datalist id="a-names">${assetNames(f.category).map((t) => `<option value="${esc(t)}"></option>`).join('')}</datalist></div>`}
      <button class="btn" data-act="save-asset">자산에 추가하기</button>`;
    openSheet(draw(), (el) => {
      const sync = () => { f.amount = Number(($('#a-amount', el).value || '').replace(/[^0-9]/g, '')) || ''; const sel = $('#a-ym', el); if (sel) { f.ym = sel.value; f.lastYm = sel.value; } const cn = $('#a-cat-name', el); if (cn) f.customName = cn.value; const nm = $('#a-name', el); if (nm) f.name = nm.value; const ac = $('#a-acc', el); if (ac) f.acc = ac.value; };
      el.addEventListener('change', (ev) => { if (ev.target.id !== 'a-acc') return; sync(); el.innerHTML = draw(); if (f.acc === '__new') $('#a-name', el).focus(); });
      el.addEventListener('input', (ev) => { if (ev.target.id !== 'a-amount') return; const n = ev.target.value.replace(/[^0-9]/g, '').slice(0, 12); ev.target.value = n ? num(n) : ''; });
      el.addEventListener('click', async (ev) => {
        const b = ev.target.closest('button'); if (!b) return;
        if (b.dataset.catK) { sync(); f.category = b.dataset.catK; f.acc = null; el.innerHTML = draw(); if (f.category === '_custom') $('#a-cat-name', el).focus(); return; }
        if (b.dataset.housing) { sync(); f.housing = b.dataset.housing; el.innerHTML = draw(); return; }
        if (b.dataset.when) { sync(); f.ym = b.dataset.when === 'base' ? 'base' : (f.lastYm || (state.month < START_YM ? START_YM : state.month)); el.innerHTML = draw(); return; }
        if (b.dataset.act === 'save-asset') {
          sync(); if (!f.amount) { toast('금액을 입력해 주세요'); return $('#a-amount', el).focus(); }
          // 직접 입력한 종류는 'c_이름'으로 저장 (':'는 구분 글자라 뺌)
          const custom = (f.customName || '').replace(/:/g, ' ').trim();
          if (f.category === '_custom' && !custom) { toast('종류 이름을 입력해 주세요'); return $('#a-cat-name', el).focus(); }
          const isAcc = ACC_CATS.includes(f.category), isNewAcc = isAcc && f.acc === '__new';
          const nm = f.category === '_custom' ? '' : f.category === 'housing' ? housingName(f.housing || 'mom') : isAcc && !isNewAcc ? cleanName(f.acc) : cleanName(f.name);
          if (isAcc && !nm) { toast(`${CATS.saving[f.category]} 이름을 입력해 주세요`); return $('#a-name', el).focus(); } // 적금은 내역처럼 통장 이름으로
          closeSheet();
          const ym = f.ym, k = `${f.owner}:${f.category === '_custom' ? `c_${custom}` : f.category}${nm ? `:${nm}` : ''}`;
          // 그 달 seen을 먼저 적어 두므로 직접 넣은 돈이 저금 승인 계산에 섞이지 않음
          await reload(true); // 자산 기록은 한 줄을 통째로 저장하니, 다른 폰에서 바꾼 최신 내용을 먼저 받아서 덮어쓰지 않게
          const rec = editAssetRec(ym, (approved) => { const m = { ...(approved[ym] || {}) }; m[k] = (m[k] || 0) + f.amount; approved[ym] = m; });
          if (isNewAcc) rec.accounts = { ...(rec.accounts || {}), [nm]: { owner: 'common', ...((rec.accounts || {})[nm] || {}), cat: f.category, hidden: undefined } }; // 새 적금은 적금 관리 목록에도 (누구 적금은 설정에서)
          if (await persist([rec])) toast(`${ymLabel(ym)}에 추가했어요`);
        }
      });
    });
  }
  // 승인: amounts(사람:종류 → 금액)를 그 달 자산에 더함. 안 주면 물어본 그대로. 그 달 저금은 모두 정리한 것으로 적어 둠
  // 기본: 물어본 줄 그대로 (처음 묻는 달은 통장 이름까지 따로따로)
  const defaultAmounts = (ym) => { const a = {}; pendingRows(ym).forEach((r) => { a[r.key] = (a[r.key] || 0) + r.amount; }); return a; };
  async function approveAssets(ym, amounts = defaultAmounts(ym)) {
    await reload(true); // 자산 기록은 한 줄을 통째로 저장하니, 다른 폰에서 바꾼 최신 내용을 먼저 받아서 덮어쓰지 않게
    const rec = editAssetRec(ym, (approved, seen) => {
      const m = { ...(approved[ym] || {}) };
      Object.entries(amounts).forEach(([k, v]) => { if (v > 0) m[k] = (m[k] || 0) + v; });
      approved[ym] = m; seen[ym] = savingsNow(ym);
    });
    const added = Object.values(amounts).some((v) => v > 0);
    if (await persist([rec])) toast(added ? `${Number(ym.slice(5))}월 모은 돈을 자산에 추가했어요` : `${Number(ym.slice(5))}월 모은 돈은 자산에 넣지 않았어요`);
  }
  // 추가 안 함: 그 달 저금은 물어본 것으로만 적어 두고 자산에는 안 넣음 (나중에 "자산 추가하기"로 직접 넣을 수 있음)
  const skipAssets = (ym) => approveAssets(ym, {});
  // 수정해서 추가: 줄마다 금액을 고칠 수 있는 시트 (0원이면 빼고 넣음)
  // 자세히 보기: 홈·내역과 같은 줄(.item: 사람 배지 · 금액 · 이름 · 오른쪽 종류)로 사람별 묶어 보여줌.
  // 줄을 누르면 그 줄 금액만 고치는 화면 → 저장하면 목록으로 (고친 줄엔 "수정" 태그, 0원은 "안 넣음")
  function openApproveEdit(ym) {
    const rows = pendingRows(ym).map((r) => ({ ...r, value: r.amount }));
    const total = () => rows.reduce((s2, r) => s2 + r.value, 0);
    const listView = () => {
      const by = new Map(); rows.forEach((r, i) => { if (!by.has(r.owner)) by.set(r.owner, []); by.get(r.owner).push([r, i]); });
      return `<h2>${ymLabel(ym)} 모은 돈</h2>
        <p class="desc">줄을 누르면 금액을 고칠 수 있어요</p>
        <section class="list history sheet-list">${[...by].map(([ow, items]) => `
          <div class="group-h">${(OWNERS[ow] || OWNERS.common).label} · ${won(items.reduce((s2, [r]) => s2 + r.value, 0))}</div>
          ${items.map(([r, i]) => { const o = OWNERS[r.owner] || OWNERS.common; return `<button class="item" data-i="${i}">
            <div class="owner-ic" style="--c:${o.color}">${o.label}</div>
            <div class="item-main">
              <div class="item-amt saving">${won(r.value)}${r.value !== r.amount ? `<em class="tag">${r.value ? '수정' : '안 넣음'}</em>` : ''}</div>
              <div class="item-title"><span>${esc(r.name)}</span></div>
            </div>
            <div class="item-sub">${esc(CATS.saving[r.cat] || '기타')}</div>
          </button>`; }).join('')}`).join('')}</section>
        <button class="btn sheet-main" data-act="ap-save">${won(total())} 자산에 추가하기</button>
        <div class="btn-row"><button class="btn text" data-act="ap-skip">추가 안 함</button></div>`;
    };
    const editView = (i) => { const r = rows[i], o = OWNERS[r.owner] || OWNERS.common; return `<h2>${esc(r.name)}</h2>
      <p class="desc">${o.label} · ${esc(CATS.saving[r.cat] || '기타')} · 원래 ${won(r.amount)}. 빼려면 0원</p>
      <div class="field"><label class="label" for="ap-amount">자산에 넣을 금액</label>
        <div class="amount-input"><input id="ap-amount" inputmode="numeric" autocomplete="off" placeholder="0" value="${num(r.value)}" /><span>원</span></div></div>
      <button class="btn" data-act="ap-row-save" data-i="${i}">저장</button>
      <div class="btn-row"><button class="btn text" data-act="ap-back">돌아가기</button></div>`; };
    openSheet(listView(), (el) => {
      const show = (html) => { el.innerHTML = html; el.scrollTop = 0; };
      el.addEventListener('input', (ev) => { const t = ev.target; if (t.id !== 'ap-amount') return; const n = t.value.replace(/[^0-9]/g, '').slice(0, 12); t.value = n ? num(n) : ''; });
      el.addEventListener('click', (ev) => {
        const b = ev.target.closest('button'); if (!b) return;
        if (b.dataset.act === 'ap-skip') { closeSheet(); return skipAssets(ym); }
        if (b.dataset.act === 'ap-back') return show(listView());
        if (b.dataset.act === 'ap-row-save') { rows[b.dataset.i].value = Number(($('#ap-amount', el).value || '').replace(/[^0-9]/g, '')) || 0; return show(listView()); }
        if (b.dataset.act === 'ap-save') {
          const amounts = {}; rows.forEach((r) => { amounts[r.key] = (amounts[r.key] || 0) + r.value; });
          closeSheet(); return approveAssets(ym, amounts);
        }
        if (b.dataset.i !== undefined) { show(editView(Number(b.dataset.i))); $('#ap-amount', el)?.focus(); }
      });
    });
  }
  // 넣은 자산 고치기: 그 달(또는 기존 자산)의 한 종류 금액을 바꾸거나 지움
  function openAssetEdit(ym, rest) {
    const cur = Object.entries(approvedOf(ym)).filter(([k]) => akRest(k) === rest).reduce((s2, [, v]) => s2 + v, 0);
    openSheet(`<h2>${esc(akName(rest))} 수정</h2>
      <p class="desc">${ymLabel(ym)} · ${esc(assetCatName(akCat(rest)))}</p>
      <div class="field"><label class="label" for="ae-amount">금액</label>
        <div class="amount-input"><input id="ae-amount" inputmode="numeric" autocomplete="off" placeholder="0" value="${num(cur)}" /><span>원</span></div></div>
      <div class="field"><div class="menu-item locked-row"><span>묶인 자산 <small>보증금처럼 마음대로 못 빼는 돈</small></span><button type="button" class="switch" role="switch" aria-checked="${isLocked(rest)}" aria-label="묶인 자산" data-lock><i></i></button></div></div>
      <button class="btn" data-act="ae-save">저장</button>
      <div class="btn-row"><button class="btn danger" data-act="ae-del">삭제</button></div>`, (el) => {
      const inp = $('#ae-amount', el);
      el.addEventListener('click', (ev) => { const sw = ev.target.closest('[data-lock]'); if (sw) sw.setAttribute('aria-checked', String(sw.getAttribute('aria-checked') !== 'true')); });
      inp.addEventListener('input', () => { const n = inp.value.replace(/[^0-9]/g, '').slice(0, 12); inp.value = n ? num(n) : ''; });
      el.addEventListener('click', async (ev) => {
        const b = ev.target.closest('[data-act]'); if (!b) return;
        const v = b.dataset.act === 'ae-del' ? 0 : Number(inp.value.replace(/[^0-9]/g, '')) || 0;
        const lockOn = $('[data-lock]', el).getAttribute('aria-checked') === 'true';
        closeSheet();
        await reload(true); // 자산 기록은 한 줄을 통째로 저장하니, 다른 폰에서 바꾼 최신 내용을 먼저 받아서 덮어쓰지 않게
        const rec = editAssetRec(ym, (approved) => {
          const m = Object.fromEntries(Object.entries(approved[ym] || {}).filter(([k]) => akRest(k) !== rest));
          if (v > 0) m[`common:${rest}`] = v; // 자산은 공통이라 한 칸으로 합침
          approved[ym] = m;
        });
        rec.locked = { ...(rec.locked || {}), [rest]: lockOn }; // 같은 이름은 모든 달에서 같이 묶임
        if (await persist([rec])) toast(v > 0 ? '자산을 고쳤어요' : '자산에서 지웠어요');
      });
    });
  }

  // ================= 적금 관리 (설정 탭) =================
  // 적금 목록 = 내역의 적금 이름 + 자산의 적금 이름 + 직접 추가한 적금(accounts). 이름이 같으면 같은 적금
  // accounts[이름] = { end: 만기 YYYY-MM, memo, hidden: 목록에서 숨김 }
  const accMeta = () => assetRec()?.accounts || {};
  // 묶인 자산: 마음대로 못 빼는 돈 (집 보증금 등). locked[종류 또는 종류:이름] = true/false
  // 따로 정하지 않았으면 청약, 이름에 '보증금'이 들어간 것은 묶인 자산으로 봄
  const isLocked = (rest) => { const v = (assetRec()?.locked || {})[rest]; return v != null ? v : akCat(rest) === 'housing' || akName(rest).includes('보증금'); };
  // 누구 적금인지 이름 옆 칩 (사람 색 태그)
  const ownerChip = (ow) => { const o = OWNERS[ow] || OWNERS.common; return `<em class="tag owner-chip" style="--c:${o.color}">${o.label}</em>`; };
  // 통장처럼 이름으로 관리하는 종류: 적금 · 비상금 (accounts[이름].cat, 없으면 적금)
  const ACC_CATS = ['deposit', 'emergency'];
  const metaCat = (v) => (ACC_CATS.includes(v?.cat) ? v.cat : 'deposit');
  function savingAccounts(cat = 'deposit') {
    const map = new Map(), add = (n) => { n = cleanName(n); if (n && !map.has(n)) map.set(n, { name: n, cat, monthly: 0, asset: 0 }); return map.get(n); };
    const thisYM = todayStr().slice(0, 7), meta = accMeta();
    state.entries.forEach((e) => { if (e.kind === 'saving' && catOf(e) === cat && e.title) add(e.title); });
    monthOccs(thisYM).forEach((o) => { if (o.e.kind === 'saving' && catOf(o.e) === cat && o.title) { const a = add(o.title); if (a) a.monthly += Number(o.amount || 0); } });
    Object.values(assetRec()?.approved || {}).forEach((m) => Object.entries(m).forEach(([k, v]) => { const r = akRest(k); if (akCat(r) === cat && r.includes(':')) add(akName(r)).asset += v; }));
    Object.entries(meta).forEach(([n, v]) => { if (metaCat(v) === cat) add(n); });
    // 누구 것: 직접 정한 것 > 내역에 가장 많이 적힌 사람 > 자산 기록의 사람 > 공통
    const votes = new Map(), vote = (n, ow) => { n = cleanName(n); if (!n || !OWNERS[ow]) return; if (!votes.has(n)) votes.set(n, {}); const v = votes.get(n); v[ow] = (v[ow] || 0) + 1; };
    state.entries.forEach((e) => { if (e.kind === 'saving' && catOf(e) === cat) vote(e.title, e.owner); });
    Object.values(assetRec()?.approved || {}).forEach((m) => Object.keys(m).forEach((k) => { const r = akRest(k), ow = k.split(':')[0]; if (akCat(r) === cat && r.includes(':') && ow !== 'common') vote(akName(r), ow); }));
    const ownerOf = (n) => meta[n]?.owner || Object.entries(votes.get(n) || {}).sort((x, z) => z[1] - x[1])[0]?.[0] || 'common';
    return [...map.values()].filter((a) => !meta[a.name]?.hidden).map((a) => ({ ...a, ...(meta[a.name] || {}), cat, owner: ownerOf(a.name) })).sort((x, z) => z.asset - x.asset || x.name.localeCompare(z.name, 'ko'));
  }
  const allAccOwners = () => Object.fromEntries(ACC_CATS.flatMap((c) => savingAccounts(c)).map((x) => [x.name, x.owner]));
  // 적금·비상금 추가·수정: 종류 · 이름 · 누구 · 만기 · 메모. 이름을 바꾸면 내역의 같은 이름과 자산 기록도 같이 바뀜
  function openAccount(name, cat0 = 'deposit') {
    const a = name ? (savingAccounts(cat0).find((x) => x.name === name) || { name, cat: cat0, owner: 'common' }) : { name: '', cat: cat0, owner: 'common' };
    const last = addMonth(todayStr().slice(0, 7), 12 * 10), yms = monthsUpTo(last);
    const label = () => CATS.saving[a.cat];
    const draw = () => `
      <h2>${name ? `${label()} 수정` : '통장 추가'}</h2>
      ${name ? `<p class="desc">자산에 쌓인 금액 ${won(a.asset || 0)}${a.monthly ? ` · 이번 달 ${won(a.monthly)}` : ''}</p>` : `<div class="field"><span class="label">종류</span><div class="seg" role="group" aria-label="종류">${ACC_CATS.map((c) => `<button type="button" data-acc-cat="${c}" class="${a.cat === c ? 'active' : ''}">${CATS.saving[c]}</button>`).join('')}</div></div>`}
      <div class="field"><label class="label" for="acc-name">이름</label><input id="acc-name" class="text-input" placeholder="${a.cat === 'emergency' ? '예) 반지마법공학' : '예) 하나 청년도약'}" value="${esc(a.name)}" maxlength="30" /></div>
      <div class="field"><span class="label">누구 ${label()}</span><div class="seg" role="group" aria-label="누구">${Object.entries(OWNERS).map(([k, o]) => `<button type="button" data-acc-owner="${k}" class="${a.owner === k ? 'active' : ''}">${o.label}</button>`).join('')}</div></div>
      ${a.cat === 'deposit' ? `<div class="field"><label class="label" for="acc-end">만기</label>
        <label class="select"><select id="acc-end" class="text-input"><option value="">정하지 않음</option>${yms.map((v) => `<option value="${v}" ${v === a.end ? 'selected' : ''}>${ymLabel(v)}</option>`).join('')}</select>${CHEV_D}</label></div>` : ''}
      <div class="field"><label class="label" for="acc-memo">메모</label><input id="acc-memo" class="text-input" placeholder="예) 금리 4.5%, 자동이체 25일" value="${esc(a.memo || '')}" maxlength="60" /></div>
      <button class="btn" data-act="acc-save">저장</button>
      ${name ? '<div class="btn-row"><button class="btn danger" data-act="acc-hide">목록에서 빼기</button></div>' : ''}`;
    openSheet(draw(), (el) => {
      el.addEventListener('click', async (ev) => {
        const ob = ev.target.closest('[data-acc-owner]');
        const cb = ev.target.closest('[data-acc-cat]');
        if (ob || cb) { a.name = $('#acc-name', el).value; a.end = $('#acc-end', el)?.value; a.memo = $('#acc-memo', el).value; if (ob) a.owner = ob.dataset.accOwner; if (cb) a.cat = cb.dataset.accCat; el.innerHTML = draw(); return; }
        const b = ev.target.closest('[data-act]'); if (!b) return;
        await reload(true); // 자산 기록은 한 줄을 통째로 저장하니, 다른 폰에서 바꾼 최신 내용을 먼저 받아서 덮어쓰지 않게
        const rec = assetRec() || blankAssetRec(), accounts = { ...(rec.accounts || {}) };
        if (b.dataset.act === 'acc-hide') {
          accounts[name] = { ...(accounts[name] || {}), hidden: true }; closeSheet();
          if (await persist([{ ...rec, accounts }])) toast('목록에서 뺐어요 (내역·자산 기록은 그대로예요)');
          return;
        }
        const nn = cleanName($('#acc-name', el).value);
        if (!nn) { toast('이름을 입력해 주세요'); return $('#acc-name', el).focus(); }
        const info = { cat: a.cat, owner: a.owner, end: $('#acc-end', el)?.value || undefined, memo: $('#acc-memo', el).value.trim() || undefined };
        const ups = [];
        let approved = rec.approved;
        if (name && nn !== name) {
          // 이름 바꾸기: 자산 기록 키 + 내역의 같은 이름 적금 (모든 달 기록 그대로, 이름만)
          approved = Object.fromEntries(Object.entries(rec.approved || {}).map(([ym, m]) => [ym, Object.fromEntries(Object.entries(m).map(([k, v]) => {
            const r = akRest(k); return [r.includes(':') && akCat(r) === a.cat && akName(r) === name ? `${k.split(':')[0]}:${a.cat}:${nn}` : k, v];
          }))]));
          state.entries.forEach((e) => { if (e.kind === 'saving' && catOf(e) === a.cat && cleanName(e.title) === name) ups.push({ ...e, title: nn }); });
          delete accounts[name];
        }
        accounts[nn] = { ...(accounts[nn] || {}), ...info, hidden: undefined };
        closeSheet();
        if (await persist([{ ...rec, approved, accounts }, ...ups])) toast(name ? `${label()}을 고쳤어요` : `${label()}을 추가했어요`);
      });
    });
  }

  // ================= 잠금 화면 =================
  const lock = {
    buf: '', busy: false,
    show() {
      $('#app').hidden = true; $('#add-bar').hidden = true; $('#tabbar').hidden = true; $('#lock').hidden = false;
      this.buf = '';
      this.msg('비밀번호를 입력하세요', '');
      this.draw();
    },
    msg(title, sub, err) {
      $('#lock-title').textContent = title;
      const s = $('#lock-sub'); s.textContent = sub || ''; s.classList.toggle('err', !!err);
    },
    draw() { [...$('#pin-dots').children].forEach((d, i) => { d.classList.toggle('on', i < this.buf.length); }); },
    shake() { const d = $('#pin-dots'); d.classList.remove('shake'); void d.offsetWidth; d.classList.add('shake'); },
    async press(k) {
      if (this.busy) return;
      if (k === 'del') { this.buf = this.buf.slice(0, -1); return this.draw(); }
      if (this.buf.length >= 4) return;
      this.buf += k; this.draw();
      if (this.buf.length < 4) return;
      const pin = this.buf;
      this.busy = true;
      await new Promise((r) => setTimeout(r, 120));
      try {
        const r = await Store.check(pin);
        if (r.ok) return unlock(pin);
        this.buf = ''; this.shake(); this.draw();
        this.msg('비밀번호를 입력하세요',
          r.error === 'locked' ? '여러 번 틀려서 5분간 잠겼어요' : r.error === 'network' ? '서버에 연결하지 못했어요' : '비밀번호가 맞지 않아요', true);
      } finally { this.busy = false; }
    },
  };
  $('#keypad').addEventListener('click', (ev) => { const b = ev.target.closest('button'); if (b) lock.press(b.dataset.k); });
  document.addEventListener('keydown', (ev) => {
    if ($('#lock').hidden) return;
    if (/^[0-9]$/.test(ev.key)) lock.press(ev.key);
    else if (ev.key === 'Backspace') lock.press('del');
  });

  // 처음 불러오는 동안: 0.3초 안에 끝나면 아무것도 안 보여주고, 더 걸리면 스켈레톤을 보여줌
  const SKELETON_DELAY = 300;
  async function unlock(pin) {
    state.pin = pin; ls.set('om.pin', pin); // 한 번 맞게 입력하면 이 브라우저가 기억 (메뉴 › 잠그기 하면 지움)
    $('#lock').hidden = true; $('#app').hidden = false;
    state.loading = true; state.skeleton = false;
    render(); preloadIcons();
    const t = setTimeout(() => { if (state.loading) { state.skeleton = true; render(); } }, SKELETON_DELAY);
    await reload();
    clearTimeout(t);
  }
  function doLock() {
    state.pin = null; state.entries = []; ls.del('om.pin'); // 잠그기·비밀번호 틀림: 기억한 PIN도 지움
    closeSheet(); lock.show();
  }

  // 목록 다시 불러오기. silent면 실패해도 알림 없음 (자동 새로고침)
  // 저장이 진행되는 동안 도착한 예전 목록이 화면을 덮어쓰지 않도록 버전 번호로 막음
  let rev = 0, saving = 0;
  async function reload(silent) {
    if (!state.pin) return;
    const myRev = rev;
    const r = await Store.list(state.pin);
    if (myRev !== rev || saving) return; // 그 사이에 새로 저장함 → 이 결과는 버림
    const wasLoading = state.loading;
    state.loading = false; state.skeleton = false;
    if (!r.ok) {
      if (r.error === 'pin' || r.error === 'locked') return doLock();
      if (!silent) toast('불러오지 못했어요. 인터넷 연결을 확인해 주세요');
      return render();
    }
    const entries = (r.entries || []).filter(Boolean), json = JSON.stringify(entries);
    // 30초마다 자동으로 불러올 때 바뀐 게 없으면 화면을 다시 그리지 않음 (펼치는 중 움직임이 끊기지 않게)
    if (!wasLoading && json === JSON.stringify(state.entries)) return;
    state.entries = entries;
    render();
  }

  // 새 버전이 올라왔으면 앱을 새 버전으로 다시 불러옴 (주소를 바꿔서 휴대폰 캐시를 건너뜀)
  async function checkUpdate() {
    try {
      const res = await fetch(`version.json?t=${Date.now()}`, { cache: 'no-store' });
      if (!res.ok) return false;
      const { v } = await res.json();
      if (v && v !== APP_VERSION && APP_VERSION !== '0') {
        // 같은 버전으로는 한 번만 시도 (서버 쪽이 아직 덜 바뀌었을 때 무한 새로고침 방지)
        try { if (sessionStorage.getItem('om.upd') === v) return false; sessionStorage.setItem('om.upd', v); } catch {}
        // 새 버전으로 바뀌는 순간에만 PIN을 한 번 넘겨줌 (다시 입력하지 않게)
        if (state.pin) { try { sessionStorage.setItem('om.pin.once', state.pin); } catch {} }
        location.replace(`${location.pathname}?v=${v}`); return true;
      }
    } catch {}
    return false;
  }

  // 새로고침 (메뉴): 앱 새 버전 확인 + 가족이 입력한 최신 내용 불러오기. 불러오는 중에 또 누르면 무시
  async function refresh(quiet) {
    if (state.refreshing) return;
    if (!quiet) toast('불러오는 중이에요'); // 당겨서 새로고침은 동그라미가 대신 알려줌
    if (await checkUpdate()) return;
    state.refreshing = true;
    await reload();
    state.refreshing = false;
    toast('최신 내용으로 바꿨어요');
  }

  async function persist(upserts = [], deletes = []) {
    rev++; saving++;
    // 화면 먼저 반영
    const map = new Map(state.entries.map((e) => [e.id, e]));
    upserts.forEach((e) => map.set(e.id, e));
    deletes.forEach((id) => map.delete(id));
    state.entries = [...map.values()];
    render();
    const r = await Store.save(state.pin, upserts, deletes).finally(() => { saving--; });
    if (!r.ok) { toast('저장하지 못했어요. 다시 시도해 주세요'); await reload(true); return false; }
    return true;
  }

  // 위쪽 사람 탭 (엄마·아빠 탭은 뺌. 엄마·아빠 내역은 전체에서 봄)
  const TAB_ORDER = ['all', 'fixed', 'mom', 'dad', 'jiwon'];
  const TAB_LABELS = { all: '전체', fixed: '고정', mom: '엄마', dad: '아빠', jiwon: '지원' };

  const catInner = new Map(); // 카테고리 줄 id → 펼쳤을 때 안쪽 HTML 만드는 함수 (마지막 render 기준)

  // ================= 메인 렌더 =================
  function render() {
    if (!state.pin) return;
    // 밀어서 탭 바꿀 때 붙인 미끄러짐 효과는 한 번만. 다른 이유로 다시 그릴 때(펼치기 등)는 떼어냄
    $('#app').classList.remove('slide-from-left', 'slide-from-right');
    const M = state.month;
    const occs = monthOccs(M);
    const sum = (arr) => arr.reduce((s, o) => s + Number(o.amount || 0), 0);
    const [y, m] = M.split('-');

    // 탭: 전체(공통 포함) / 고정(반복 내역만, 지원 포함은 스위치) / 지원
    const allTab = state.owner === 'all', fixedTab = state.owner === 'fixed';
    const pick = (o) => (allTab ? true
      : fixedTab ? isFixed(o.e) && (state.fixedWithJiwon || o.e.owner !== 'jiwon')
      : o.e.owner === state.owner);
    const list = occs.filter(pick);
    const totals = Object.fromEntries(KIND_ORDER.map((k) => [k, sum(list.filter((o) => o.e.kind === k))]));
    totals.net = totals.income - totals.expense - totals.saving;
    totals.given = totals.expense + totals.saving; // 지원 탭: 지원에게 들어간 돈 (지출 + 저금)

    // 카테고리별 묶음 (금액 큰 순). 지출은 고정지출 / 일반지출로 나눠서 묶음
    const groupBy = (kind, pick = () => true, part = '') => {
      const map = new Map();
      list.filter((o) => o.e.kind === kind && pick(o)).forEach((o) => {
        const c = catOf(o.e);
        if (!map.has(c)) map.set(c, { kind, part, cat: c, items: [], total: 0 });
        const g = map.get(c); g.items.push(o); g.total += Number(o.amount || 0);
      });
      return [...map.values()].sort((x, y) => y.total - x.total);
    };
    // 고정 / 일반 줄 (지출·저금·수입 모두 같은 모양): 열면 내역 대신 카테고리별 합계 줄이 나옴
    const splitRow = (kind, key, name, pick) => {
      const items = list.filter((o) => o.e.kind === kind && pick(o));
      return items.length ? { kind, cat: key, name, items, total: sum(items), cats: groupBy(kind, pick, key) } : null;
    };
    const splitRows = (kind) => [splitRow(kind, 'fixed', `고정${KINDS[kind].label}`, (o) => isFixed(o.e)), splitRow(kind, 'normal', `일반${KINDS[kind].label}`, (o) => !isFixed(o.e))].filter(Boolean);
    const sections = fixedTab
      ? [['고정지출', groupBy('expense')], ['고정저금', groupBy('saving')], ['고정수입', groupBy('income')]]
      : [
        // 지출·저금·수입 모두 카테고리 대신 '고정○○' / '일반○○' 줄 (있는 것만). 열면 카테고리별 합계
        [KINDS.expense.label, splitRows('expense')],
        [KINDS.saving.label, splitRows('saving')],
        [KINDS.income.label, splitRows('income')],
      ];
    const groups = sections.filter(([, g]) => g.length);
    catInner.clear();

    // 내역 한 줄: [사람] [금액 / 이름] ······ [날짜(매월·매년은 생략) · 주기 · 결제 수단 · 메모] (오른쪽 끝)
    const itemHTML = (o, noDate) => {
      const e = o.e, ow = OWNERS[e.owner] || OWNERS.common;
      // 내역 탭(noDate): 사람 칸 대신 카테고리 그림, 누구인지는 오른쪽 설명 맨 앞에
      const sub = [noDate ? ow.label : null, noDate || e.cycle === 'monthly' || e.cycle === 'yearly' ? null : `${Number(o.date.slice(8))}일`, e.cycle !== 'once' ? cycleText(e) + (o.n ? ` (${o.n}/${e.times}번)` : '') : null, o.memo].filter(Boolean).join(' · ');
      return `<button class="item" data-key="${esc(o.key)}">
        ${noDate ? catIcon(catOf(e)) : `<div class="owner-ic" style="--c:${ow.color}">${ow.label}</div>`}
        <div class="item-main">
          <div class="item-amt ${KINDS[e.kind].cls}">${KINDS[e.kind].sign}${won(o.amount)}${e.kind === 'expense' && PAYS[o.pay] ? `<em class="tag">${PAYS[o.pay]}</em>` : ''}</div>
          <div class="item-title">${e.kind === 'saving' ? '' : `<i class="dot" style="--c:${LEVELS[lvOf(o.level)].color}"></i>`}<span>${esc(o.title || '(이름 없음)')}</span>${o.overridden ? '<em class="tag">이번 달 수정</em>' : ''}</div>
        </div>
        ${sub ? `<div class="item-sub">${esc(sub)}</div>` : ''}
      </button>`;
    };

    // 카테고리 줄. 전체 탭: 고정지출·일반지출 안의 카테고리 줄은 끝(펼치지 않음). 나머지는 눌러서 안을 펼침
    const groupHTML = (g) => {
      const name = g.name || CATS[g.kind][g.cat];
      if (allTab && !g.cats && g.part) {
        // 오른쪽 "추가": 이 카테고리(고정지출 안이면 매월)로 골라진 채 내역 추가
        return `<div class="cat-row static has-add">${catIcon(g.cat)}<div class="item-main"><div class="item-amt ${KINDS[g.kind].cls}">${won(g.total)}</div><div class="item-title"><span>${name}</span></div></div><button class="mini-btn" data-add="${g.kind}:${g.cat}:${g.part}" aria-label="${name} 내역 추가">추가</button></div>`;
      }
      const id = `${g.kind}${g.part ? '-' + g.part : ''}:${g.cat}`, open = state.open.has(id);
      // 고정(반복) 내역은 날짜 빠른 순(1일이 위), 나머지는 최근 날짜가 위. 같은 날이면 중요도 순
      const fixedList = fixedTab || g.part === 'fixed';
      const byLevel = (x, y) => lvRank(x) - lvRank(y);
      const items = g.items.slice().sort((x, y) => (fixedList ? x.date.localeCompare(y.date) : y.date.localeCompare(x.date)) || byLevel(x, y));
      const inner = () => (g.cats ? g.cats.map(groupHTML).join('') : items.map((o) => itemHTML(o)).join(''));
      catInner.set(id, inner); // 펼칠 때 화면 전체를 다시 그리지 않고 이 안쪽만 끼워 넣기 위해
      return `<button class="cat-row ${open ? 'open' : ''}" data-cat="${id}" aria-expanded="${open}">
          ${catIcon(g.cat)}
          <div class="item-main"><div class="item-amt ${KINDS[g.kind].cls}">${won(g.total)}</div><div class="item-title"><span>${name}</span></div></div>
          <span class="cat-chev">${CHEV_R}</span>
        </button>
        ${open ? `<div class="cat-items">${inner()}</div>` : ''}`;
    };

    // 스켈레톤: 진짜 요소와 같은 클래스(같은 자리·줄 높이) 안에 회색 막대만 넣음
    // 홈 금액: 전체 탭은 금액 하나만(수입 − 지출 − 저금), 지원 탭도 하나만(지원받은 총 금액 = 지출 + 저금). 검정, 왼쪽 정렬
    // 고정 탭은 두 칸: 첫 칸 지출·저금, 둘째 칸 수입. skel이면 같은 틀에 회색 막대만
    // (두 칸 스켈레톤은 한 단계 작은 글자: 수입이 백만 원대면 진짜 화면도 보통 이 크기로 줄어듦)
    const single = allTab ? 'net' : state.owner === 'jiwon' ? 'given' : null; // 고정·엄마·아빠 탭은 두 칸(지출·저금 / 수입)
    const heroCols = single ? [[single]] : [['expense', 'saving'], ['income']];
    // 회색 막대 + 보이지 않는 글자 하나: 진짜 글자가 있을 때와 줄 높이가 똑같아지게
    const sk = (cls) => `<span class="skel-line"><b class="skel-strut">0원</b><i class="skel ${cls}"></i></span>`;
    const heroHTML = (skel) => `
      <section class="hero${single ? ' net' : skel ? ' size-m' : ''}"${skel ? ' aria-busy="true" aria-label="불러오는 중"' : ''}>
        ${heroCols.map((col) => `<div class="hero-col">${col.map((k) => (k === single ? '' : `<p class="hero-label">${skel ? sk('skel-label') : KINDS[k].label}</p>`)
          + `<p class="hero-amount ${KINDS[k]?.cls || ''}">${skel ? sk('skel-amount') : `<span data-count="${k}">${num(totals[k])}</span><small>원</small>`}</p>`).join('')}</div>`).join('')}
      </section>`;
    // 홈: 진짜처럼 카드 세 장(지출 2줄 · 저금 1줄 · 수입 1줄). 내역: 날짜 제목 + 줄 3개
    const skRow = `<div class="cat-row static"><i class="skel skel-avatar"></i><div class="item-main"><div class="item-amt">${sk('skel-amt')}</div><div class="item-title">${sk('skel-title')}</div></div></div>`;
    const skeletonHTML = () => (state.view === 'history'
      ? `<section class="list history" aria-hidden="true"><div class="group-h">${sk('skel-group')}</div>${skRow.repeat(3)}</section>`
      : `${heroHTML(true)}${[2, 1, 1].map((n) => `<section class="list" aria-hidden="true">${skRow.repeat(n)}</section>`).join('')}`);

    const EMPTY = `<p class="empty">이번 달 내역이 없어요.<br/>아래 추가하기 버튼으로 넣어보세요</p>`;

    // ---- 내역 탭: 날짜별로 (최근 날짜가 위) ----
    const historyHTML = () => {
      if (!list.length) return EMPTY;
      const days = new Map();
      list.slice().sort((x, y) => y.date.localeCompare(x.date) || lvRank(x) - lvRank(y))
        .forEach((o) => { if (!days.has(o.date)) days.set(o.date, []); days.get(o.date).push(o); });
      return `<section class="list history">${[...days].map(([d, items]) => `
        <div class="group-h">${Number(d.slice(8))}일 ${WD[weekday(d)]}요일</div>
        ${items.map((o) => itemHTML(o, true)).join('')}`).join('')}</section>`;
    };

    // ---- 통계 탭: 막대 하나짜리 목록들 + 최근 6개월 지출 ----
    // 막대 색은 한 가지(--primary): 크기만 보여줌. 누구·무엇인지는 홈과 같은 그림·사람 배지·중요도 점과 글자가 알려줌
    const barRows = (rows, total) => rows.map((r) => {
      const pct = total ? Math.round((r.value / total) * 100) : 0;
      return `<div class="bar-row" title="${esc(r.name)} ${won(r.value)} (${pct}%)">
        ${r.icon}<span class="bar-name">${esc(r.name)}${r.chip || ''}</span><span class="bar-val">${won(r.value)}<small>${pct}%</small></span>
        <div class="bar" role="presentation"><i style="width:${total ? (r.value / total) * 100 : 0}%"></i></div>
      </div>`;
    }).join('');
    const statsHTML = () => {
      // 월별: 보는 달 / 연도별: 보는 해 (시작 달부터, 올해는 이번 달까지 = 지금까지 쓴 것)
      const yr = yearMode(), thisYM = todayStr().slice(0, 7);
      const yearMonths = Array.from({ length: 12 }, (_, i) => `${y}-${pad(i + 1)}`)
        .filter((ym) => ym >= START_YM && (y !== thisYM.slice(0, 4) || ym <= thisYM));
      const scope = yr ? yearMonths.flatMap((ym) => monthOccs(ym).filter(pick)) : list;
      const exp = scope.filter((o) => o.e.kind === 'expense');
      const totalExp = sum(exp);
      const by = (keyOf) => { const mp = new Map(); exp.forEach((o) => { const k = keyOf(o); mp.set(k, (mp.get(k) || 0) + Number(o.amount || 0)); }); return mp; };
      const cats = [...by((o) => catOf(o.e))].sort((a, b) => b[1] - a[1])
        .map(([k, v]) => ({ name: CATS.expense[k], value: v, icon: catIcon(k) }));
      const people = [...by((o) => o.e.owner)].sort((a, b) => b[1] - a[1])
        .map(([k, v]) => { const ow = OWNERS[k] || OWNERS.common; return { name: ow.label, value: v, icon: `<div class="owner-ic" style="--c:${ow.color}">${ow.label}</div>` }; }); // 홈과 같은 사람 배지
      const lvMap = by((o) => lvOf(o.level));
      const levels = LEVEL_ORDER.filter((l) => lvMap.get(l)).map((l) => ({ name: LEVELS[l].label, value: lvMap.get(l), icon: `<i class="dot" style="--c:${LEVELS[l].color}"></i>` }));
      // 막대 그래프: 월별은 최근 6개월(보는 달까지), 연도별은 그 해의 달들. 시작 달 앞은 없음. 막대를 누르면 그 달 월별 보기로
      const chartMonths = yr ? yearMonths : Array.from({ length: 6 }, (_, i) => addMonth(M, i - 5)).filter((ym) => ym >= START_YM);
      const months = chartMonths.map((ym) => ({ ym, v: sum(monthOccs(ym).filter((o) => o.e.kind === 'expense' && pick(o))) }));
      const max = Math.max(...months.map((x) => x.v), 1);
      const card = (title, body) => `<section class="stat-card"><h3 class="stat-title">${title}</h3>${body}</section>`;
      return `
        ${card(`${yr ? `${y}년 ` : ''}지출 <b>${won(totalExp)}</b>`, totalExp ? `<div class="bar-list">${barRows(cats, totalExp)}</div>` : `<p class="stat-empty">${yr ? '이 해' : '이번 달'} 지출이 없어요</p>`)}
        ${totalExp && people.length > 1 ? card('사람별 지출', `<div class="bar-list">${barRows(people, totalExp)}</div>`) : ''}
        ${totalExp ? card('중요도별 지출', `<div class="bar-list">${barRows(levels, totalExp)}</div>`) : ''}
        ${months.length ? card(yr ? `${y}년 달별 지출` : '최근 6개월 지출', `<div class="month-chart" style="--cols:${yr ? 12 : 6}">${months.map((x, i) => `
          <button style="grid-column:${yr ? Number(x.ym.slice(5)) : 6 - months.length + i + 1}" class="mc-col${!yr && x.ym === M ? ' on' : ''}" ${yr ? `data-tip="${Number(x.ym.slice(5))}월 ${won(x.v)}"` : `data-ym="${x.ym}"`} title="${Number(x.ym.slice(5))}월 ${won(x.v)}" aria-label="${Number(x.ym.slice(5))}월 ${won(x.v)}">
            <span class="mc-val">${!yr && x.ym === M ? num(x.v) : ''}</span>
            <span class="mc-bar"><i style="height:${(x.v / max) * 100}%"></i></span>
            <span class="mc-label">${Number(x.ym.slice(5))}${yr ? '' : '월'}</span>
          </button>`).join('')}<div class="chart-tip" role="status" hidden></div></div>`) : ''}`; // 연도별 막대는 누르면 말풍선만 (달로 넘어가지 않음)
    };

    // ---- 자산 탭: 승인한 모은 돈만 쌓임 (시작 달부터 보는 달까지) ----
    // 통계와 같은 카드·막대 목록·막대 그래프. 자산은 언제나 가족 공통: 사람 탭·사람별 없이 종류별만
    const assetsHTML = () => {
      const keep = (k) => state.withLocked || !isLocked(akRest(k)); // 스위치를 끄면 묶인 자산은 빼고 (합계·종류별·그래프 모두)
      const upto = ['base', ...monthsUpTo(M)]; // 기존 자산은 맨 앞에 한 번 (모든 달 누적에 포함)
      const rows = (ym) => Object.entries(approvedOf(ym)).filter(([k]) => keep(k));
      const all = upto.flatMap(rows), total = all.reduce((s, [, v]) => s + v, 0);
      const lockedSum = upto.flatMap((ym) => Object.entries(approvedOf(ym))).filter(([k]) => isLocked(akRest(k))).reduce((s2, [, v]) => s2 + v, 0);
      const byKey = (part) => { const mp = new Map(); all.forEach(([k, v]) => { const key = k.split(':')[part]; mp.set(key, (mp.get(key) || 0) + v); }); return [...mp].sort((x, z) => z[1] - x[1]); };
      const cats = byKey(1).map(([k, v]) => ({ name: assetCatName(k), value: v, icon: assetCatIcon(k) }));
      // 이름별(통장별): 내역의 저금 이름과 같은 단위로. 이름 없는 건 종류 이름으로
      const named = (() => { const mp = new Map(); all.forEach(([k, v]) => { const r = akRest(k); mp.set(r, (mp.get(r) || 0) + v); }); return [...mp].filter(([, v]) => v > 0).sort((x, z) => z[1] - x[1]); })();
      const hasNames = named.some(([r]) => r.includes(':'));
      const accOwner = allAccOwners();
      const ownerIc = (k) => { const ow = OWNERS[k] || OWNERS.common; return `<div class="owner-ic" style="--c:${ow.color}">${ow.label}</div>`; };
      // 쌓인 금액 추이: 최근 6개월(보는 달까지), 달마다 그 달까지의 누적. 막대를 누르면 그 달로
      let run = 0; const cum = new Map(upto.map((ym) => [ym, (run += rows(ym).reduce((s, [, v]) => s + v, 0))]));
      const months = Array.from({ length: 6 }, (_, i) => addMonth(M, i - 5)).filter((ym) => ym >= START_YM).map((ym) => ({ ym, v: cum.get(ym) || 0 }));
      const max = Math.max(...months.map((x) => x.v), 1);
      const thisMonth = rows(M).reduce((s, [, v]) => s + v, 0);
      const card = (title, body, cls = '') => `<section class="stat-card${cls}"><h3 class="stat-title">${title}</h3>${body}</section>`;
      // 승인 묻기: 아직 안 넣은 달이 있으면 맨 위에 (사람 탭과 상관없이 가족 전체)
      const pm = pendingMonth(), pend = pm ? pendingOf(pm) : {};
      const pendBy = new Map(); Object.entries(pend).forEach(([k, v]) => { const ow = k.split(':')[0]; pendBy.set(ow, (pendBy.get(ow) || 0) + v); });
      const again = pm && Object.keys(seenOf(pm)).length; // 이미 정리한 달에 저금을 더 넣은 경우
      // 접힌 카드(홈 카테고리 줄과 같은 모양): 제목 + 합계 › 누르면 펼쳐서 사람별 요약 + 버튼
      const askOpen = state.askOpen === pm;
      const cnt = new Map(); if (pm) pendingRows(pm).forEach((r) => cnt.set(r.owner, (cnt.get(r.owner) || 0) + 1));
      const ask = pm ? `<section class="list ask-card">
        <button class="cat-row ${askOpen ? 'open' : ''}" data-act="ask-toggle" aria-expanded="${askOpen}">
          <div class="item-main"><div class="item-amt saving">${won([...pendBy].reduce((s2, [, v]) => s2 + v, 0))}</div><div class="item-title"><span>${pm.slice(0, 4) !== todayStr().slice(0, 4) ? `${pm.slice(0, 4)}년 ` : ''}${Number(pm.slice(5))}월 ${again ? '더 ' : ''}모은 돈을 자산에 추가할까요?</span></div></div>
          <span class="cat-chev">${CHEV_R}</span>
        </button>
        ${askOpen ? `<div class="cat-items">${[...pendBy].sort((x, z) => z[1] - x[1]).map(([k, v]) => `<div class="cat-row static">${ownerIc(k)}<div class="item-main"><div class="item-amt saving">${won(v)}</div><div class="item-title"><span>${(OWNERS[k] || OWNERS.common).label} 저금 · ${cnt.get(k) || 0}건</span></div></div></div>`).join('')}
          <div class="ask-actions"><div class="btn-row"><button class="btn ghost" data-approve-edit="${pm}">자세히 보기</button><button class="btn" data-approve="${pm}">추가하기</button></div>
          <button class="btn text skip-btn" data-approve-skip="${pm}">추가 안 함</button></div></div>` : ''}
      </section>` : '';
      // 넣은 자산 기록: 기존 자산 + 보는 달. 줄을 누르면 고치거나 지움
      const recCard = (ym) => {
        const mp = new Map(); Object.entries(approvedOf(ym)).forEach(([k, v]) => { const c = akRest(k); mp.set(c, (mp.get(c) || 0) + v); });
        const rows2 = [...mp].filter(([, v]) => v > 0).sort((x, z) => z[1] - x[1]);
        // 홈과 같은 카드·줄 모양 (그림 · 금액 · 이름 / 오른쪽 종류)
        return rows2.length ? `<section class="list"><div class="group-h">${ym === 'base' ? '기존 자산' : `${Number(ym.slice(5))}월에 넣은 자산`}</div>${rows2.map(([c, v]) => `<button class="item" data-asset-edit="${ym}:${esc(c)}">${assetCatIcon(akCat(c))}
          <div class="item-main"><div class="item-amt saving">${won(v)}${isLocked(c) ? '<em class="tag">묶임</em>' : ''}</div><div class="item-title"><span>${esc(akName(c))}</span>${ACC_CATS.includes(akCat(c)) && c.includes(':') ? ownerChip(accOwner[akName(c)] || 'common') : ''}</div></div>
          <div class="item-sub">${c.includes(':') ? esc(assetCatName(akCat(c))) : ''}</div></button>`).join('')}</section>` : '';
      };
      return `${ask}
        ${card(`${Number(m)}월까지 자산 <b>${won(total)}</b>${thisMonth ? `<span class="stat-sub">이번 달 +${won(thisMonth)}</span>` : ''}${lockedSum ? `<span class="stat-note">${state.withLocked ? `이 중 묶인 자산 ${won(lockedSum)}` : `묶인 자산 ${won(lockedSum)} 빼고`}</span>` : ''}`, total ? `<div class="bar-list">${barRows(cats, total)}</div>` : `<p class="stat-empty">아직 자산에 넣은 돈이 없어요<br/>모은 돈(저금)을 승인하면 여기에 쌓여요</p>`)}
        ${total && hasNames ? card('통장별', `<div class="bar-list">${barRows(named.map(([r, v]) => ({ name: akName(r), value: v, icon: assetCatIcon(akCat(r)), chip: ACC_CATS.includes(akCat(r)) && r.includes(':') ? ownerChip(accOwner[akName(r)] || 'common') : '' })), total)}</div>`) : ''}
        ${total ? card('쌓인 금액', `<div class="month-chart" style="--cols:6">${months.map((x, i) => `
          <button style="grid-column:${6 - months.length + i + 1}" class="mc-col${x.ym === M ? ' on' : ''}" data-ym="${x.ym}" title="${Number(x.ym.slice(5))}월 ${won(x.v)}" aria-label="${Number(x.ym.slice(5))}월까지 ${won(x.v)}">
            <span class="mc-val">${x.ym === M ? num(x.v) : ''}</span>
            <span class="mc-bar saving"><i style="height:${(x.v / max) * 100}%"></i></span>
            <span class="mc-label">${Number(x.ym.slice(5))}월</span>
          </button>`).join('')}</div>`) : ''}
        ${recCard(M)}${recCard('base')}`;
    };

    // ---- 설정 탭: 적금 관리 + 앱 설정 (서랍 메뉴의 설정과 같은 동작) ----
    const settingsHTML = () => {
      // 홈과 같은 흰 카드(.list) + 묶음 제목(.group-h) + 줄(.item: 그림 · 금액 · 이름 / 오른쪽 설명)
      const row = (act, title, sub) => `<button class="cat-row" ${act}><div class="item-main"><div class="item-amt">${title}</div>${sub ? `<div class="item-title"><span>${sub}</span></div>` : ''}</div><span class="cat-chev">${CHEV_R}</span></button>`;
      const accSection = (cat) => { const accs = savingAccounts(cat); return `<section class="list"><div class="group-h">${CATS.saving[cat]} 관리 · 자산에 쌓인 금액</div>
          ${accs.length ? accs.map((a) => `<button class="item" data-acc="${cat}:${esc(a.name)}">${catIcon(cat)}
            <div class="item-main"><div class="item-amt saving">${won(a.asset)}</div><div class="item-title"><span>${esc(a.name)}</span>${ownerChip(a.owner)}</div></div>
            <div class="item-sub">${esc([a.monthly ? `매달 ${won(a.monthly)}` : '', a.end ? `만기 ${ymLabel(a.end)}` : ''].filter(Boolean).join(' · '))}</div></button>`).join('') : `<p class="empty">아직 ${CATS.saving[cat]}이 없어요<br/>아래 통장 추가하기로 넣어보세요</p>`}
        </section>`; };
      return `
        ${ACC_CATS.map(accSection).join('')}
        <section class="list"><div class="group-h">앱</div>
          ${row('data-set="pin"', '비밀번호 변경', '숫자 4자리')}
          ${row('data-set="export"', '백업 파일 받기', 'JSON 파일로 저장')}
          ${row('data-set="lock"', '잠그기', '비밀번호 다시 입력')}
        </section>`;
    };

    const tab = (k, label) => `<button class="${state.owner === k ? 'active' : ''}" data-owner="${k}" aria-pressed="${state.owner === k}">${label}</button>`;

    $('#app').innerHTML = `
      <header class="topbar">
        <div class="topbar-side">
          ${REMOTE ? '' : '<span class="tag">이 기기 저장</span>'}
          ${state.view === 'stats' ? '<span class="tag primary">베타</span>' : ''}
          ${state.view === 'assets' ? `<label class="switch-row"><span>묶인 자산 포함</span><button type="button" class="switch" role="switch" aria-checked="${state.withLocked}" aria-label="자산에 묶인 자산 포함" data-act="toggle-locked"><i></i></button></label>` : ''}
          ${fixedTab && state.view !== 'assets' ? `<label class="switch-row"><span>지원 포함</span><button type="button" class="switch" role="switch" aria-checked="${state.fixedWithJiwon}" aria-label="고정 탭에 지원 내역 포함" data-act="toggle-jiwon"><i></i></button></label>` : ''}
        </div>
        <div class="topbar-side end">
          <button class="icon-btn" data-act="nav" aria-label="메뉴" title="메뉴">${MENU}</button>
        </div>
      </header>

      <div class="month-nav"${state.view === 'settings' ? ' hidden' : ''}>
        <button class="icon-btn" data-act="prev" aria-label="${yearMode() ? '이전 해' : '이전 달'}" title="${yearMode() ? '이전 해' : '이전 달'}"${(yearMode() ? y <= START_YM.slice(0, 4) : M <= START_YM) ? ' disabled' : ''}>${CHEV_L}</button>
        <button class="month-title" data-act="pick-month" aria-label="년·월 고르기">${yearMode() ? `${y}년` : `${y !== todayStr().slice(0, 4) || state.view === 'history' ? `${y}년 ` : ''}${Number(m)}월`}</button>
        <button class="icon-btn" data-act="next" aria-label="${yearMode() ? '다음 해' : '다음 달'}" title="${yearMode() ? '다음 해' : '다음 달'}">${CHEV_R}</button>
      </div>

      <nav class="owner-tabs" style="--n:${TAB_ORDER.length}"${state.view === 'assets' || state.view === 'settings' ? ' hidden' : ''}><i class="tab-thumb" style="--i:${state._tabAt ?? TAB_ORDER.indexOf(state.owner)}"></i>${TAB_ORDER.map((k) => tab(k, TAB_LABELS[k])).join('')}</nav>

      ${state.loading ? (state.skeleton ? skeletonHTML() : '') : state.view === 'stats' ? statsHTML() : state.view === 'assets' ? assetsHTML() : state.view === 'settings' ? settingsHTML() : state.view === 'history' ? historyHTML() : `
      ${heroHTML(false)}

      ${groups.length ? groups.map(([title, g]) => `<section class="list" data-list="${title}">${g.map(groupHTML).join('')}</section>`).join('') : EMPTY}`}
    `;
    renderTabbar();
    state._occs = occs; state._totals = totals;
    // 탭 바탕(흰 칸)은 지난번 자리에서 그려 두고, 지금 탭 자리로 미끄러지게
    const thumb = $('#app .tab-thumb'), at = TAB_ORDER.indexOf(state.owner);
    if (thumb && state._tabAt !== at) { void thumb.offsetWidth; thumb.style.setProperty('--i', at); }
    state._tabAt = at;
    fitHero();
  }

  // ================= 아래 탭 (홈 · 통계 · 자산 · 내역) =================
  // 메뉴 스위치 하나로 아래 탭 전체를 켜고 끔. 끄면 홈만 보임
  const VIEWS = [['home', '홈', IC_HOME], ['stats', '통계', IC_STATS], ['assets', '자산', IC_ASSET], ['history', '내역', IC_LIST], ['settings', '설정', IC_GEAR]];
  function renderTabbar() {
    const shown = state.tabbar ? VIEWS : VIEWS.slice(0, 1);
    if (!shown.some(([k]) => k === state.view)) state.view = 'home';
    const bar = $('#tabbar'), on = shown.length > 1;
    bar.hidden = !on;
    document.body.classList.toggle('has-tabbar', on);
    // 내역 탭은 흰 바탕 (카드 없이). 폰 위쪽 상태바 색도 맞춤
    document.body.classList.toggle('view-history', state.view === 'history');
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', getComputedStyle(document.documentElement).getPropertyValue(state.view === 'history' ? '--surface' : '--bg').trim()); // 색은 토큰에서
    $('#add-bar').hidden = state.view === 'stats'; // 통계에서는 추가하기 버튼 숨김
    $('#add-btn').textContent = state.view === 'assets' ? '자산 추가하기' : state.view === 'settings' ? '통장 추가하기' : '추가하기'; // 자산 화면: 자산을 직접 넣는 버튼
    const dot = !state.loading && pendingMonth(); // 자산에 넣을지 물어볼 달이 있으면 자산 탭에 빨간 점
    bar.innerHTML = shown.map(([k, label, ic]) => `<button class="${state.view === k ? 'active' : ''}" data-view="${k}" aria-pressed="${state.view === k}">${ic}<span>${label}</span>${k === 'assets' && dot ? '<i class="badge" aria-label="승인할 돈 있음"></i>' : ''}${k === 'stats' ? '<i class="tag primary tab-tag">베타</i>' : ''}</button>`).join('');
  }
  $('#tabbar').addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-view]'); if (!b || b.dataset.view === state.view) return;
    state.view = b.dataset.view; render(); window.scrollTo(0, 0);
  });

  // 세 금액은 항상 같은 크기. 한 줄에 안 들어가면 셋 다 한 단계씩 작은 글자 토큰으로 (실제로 재서 맞춤)
  const HERO_SIZES = ['', 'size-m', 'size-s', 'size-xs'];
  function fitHero() {
    const hero = document.querySelector('#app .hero:not([aria-busy])'); if (!hero) return;
    const amts = [...hero.querySelectorAll('.hero-amount')];
    for (const s of HERO_SIZES) {
      HERO_SIZES.forEach((c) => c && hero.classList.remove(c)); if (s) hero.classList.add(s);
      if (amts.every((a) => a.scrollWidth <= a.clientWidth)) break;
    }
  }
  // 지원 포함 켜고 끌 때만: 금액이 이전 값에서 새 값까지 굴러감 (--dur-count와 같게)
  const COUNT_MS = 500;
  const SWITCH_MS = 150; // 스위치 손잡이 움직임 (--dur-fast와 같게)
  const ROW_MS = 200;    // 줄이 접히고 펼쳐지는 시간 (--dur-base와 같게)
  const MOVE_MS = 250;   // 순서가 바뀐 줄이 새 자리로 옮겨 가는 시간 (--dur-slow와 같게)
  const reduceMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  // 지원 포함 켜고 끌 때: 스위치 손잡이가 미끄러지고, 없어질 줄은 접히며 사라지고,
  // 다시 그린 뒤 새 줄은 펼쳐지며 나타나고, 금액이 바뀐 줄은 숫자가 살짝 굴러옴
  // 움직이는 단위: 카드 · 카테고리 줄 · 펼친 안쪽 묶음(.cat-items) · 내역 줄
  const ROW_SEL = '.list[data-list], .cat-row[data-cat], .cat-row.has-add, .cat-items, .item[data-key]';
  const rowId = (el) => el.dataset.list ? 'l:' + el.dataset.list
    : el.classList.contains('cat-items') ? 'i:' + (el.previousElementSibling?.dataset.cat || '')
    : el.dataset.key || el.dataset.cat || el.querySelector('[data-add]')?.dataset.add;
  const snapRows = () => new Map([...document.querySelectorAll('#app ' + ROW_SEL)].map((el) => [rowId(el), el.querySelector(':scope > .item-main .item-amt, :scope > .item-amt')?.textContent || '']));
  const slideHeight = (el, from, to, ms) => {
    const mt = getComputedStyle(el).marginTop, pad = getComputedStyle(el).paddingBlock; // 카드 사이 간격·안쪽 여백도 같이 접힘
    el.style.overflow = 'hidden'; el.style.boxSizing = 'border-box'; el.style.height = from + 'px';
    if (!from) { el.style.marginTop = '0px'; el.style.paddingBlock = '0px'; }
    void el.offsetHeight;
    el.style.transition = `height ${ms}ms var(--ease-out), opacity ${ms}ms, margin ${ms}ms var(--ease-out), padding ${ms}ms var(--ease-out)`;
    el.style.height = to + 'px'; el.style.opacity = to ? '1' : '0';
    el.style.marginTop = to ? mt : '0px'; el.style.paddingBlock = to ? pad : '0px';
    const run = el._slide = {}; // 도중에 반대로 움직이기 시작하면 앞 움직임의 마무리는 건너뜀
    setTimeout(() => { if (to && el._slide === run) el.removeAttribute('style'); }, ms);
  };
  const rowTops = () => new Map([...document.querySelectorAll('#app ' + ROW_SEL)].map((el) => {
    const box = el.parentElement.closest(ROW_SEL); // 바로 바깥 단위 기준 자리
    return [rowId(el), { top: el.getBoundingClientRect().top, boxTop: box ? box.getBoundingClientRect().top : 0 }];
  }));
  const topOnly = (els) => els.filter((el) => !els.some((p) => p !== el && p.contains(el))); // 안에 든 줄은 바깥 줄이 같이 움직이므로 뺌
  function toggleWithMotion(prev) {
    const app = $('#app'), oldHTML = app.innerHTML, before = snapRows();
    render(); const after = snapRows(); // 바뀐 뒤 모습을 미리 그려서 무엇이 생기고 없어지는지 알아냄
    const gone = [...before.keys()].filter((k) => !after.has(k));
    app.innerHTML = oldHTML; fitHero(); // 지금 화면으로 되돌려서 움직임 시작
    const sw = $('[data-act="toggle-jiwon"]', app); void sw.offsetWidth; sw.dataset.busy = '1'; sw.setAttribute('aria-checked', String(state.fixedWithJiwon));
    const goneEls = topOnly([...app.querySelectorAll(ROW_SEL)].filter((el) => gone.includes(rowId(el))));
    goneEls.forEach((el) => slideHeight(el, el.offsetHeight, 0, ROW_MS));
    setTimeout(() => {
      const from = rowTops(); // 다시 그리기 직전 자리 (순서가 바뀐 줄을 옮겨 보이기 위해)
      render(); countFrom(prev);
      const rows = [...document.querySelectorAll('#app ' + ROW_SEL)];
      topOnly(rows.filter((el) => !before.has(rowId(el)))).forEach((el) => { const h = el.offsetHeight; el.style.opacity = '0'; slideHeight(el, 0, h, ROW_MS); });
      // 순서가 바뀌거나 밀린 줄: 예전 자리에서 새 자리로 미끄러짐. 각자 바로 바깥 단위(카드·안쪽 묶음) 기준으로 계산해 겹쳐 움직이지 않게
      const to = rowTops();
      rows.forEach((el) => {
        const a = from.get(rowId(el)), b = to.get(rowId(el)); if (!a || !b) return;
        const dy = (a.top - a.boxTop) - (b.top - b.boxTop);
        if (Math.abs(dy) > 1) el.animate([{ transform: `translateY(${dy}px)` }, { transform: 'none' }], { duration: MOVE_MS, easing: 'cubic-bezier(.2, .8, .2, 1)' });
      });
      // 합계가 바뀐 줄: 금액이 예전 값에서 새 값까지 굴러감 (위 큰 금액과 같은 속도)
      rows.filter((el) => before.has(rowId(el)) && before.get(rowId(el)) !== after.get(rowId(el))).forEach((el) => rollAmt(el.querySelector('.item-amt'), before.get(rowId(el))));
    }, Math.max(SWITCH_MS, goneEls.length ? ROW_MS : 0));
  }

  // 카테고리 줄 펼치기·접기: 안쪽 목록 높이가 부드럽게 늘고 줄며, 화살표도 돌아감
  // 화면 전체를 다시 그리지 않고 그 줄 아래 안쪽 묶음만 넣고 뺌 (그림·다른 줄은 그대로라 가벼움)
  function toggleCat(t) {
    const id = t.dataset.cat, opening = !state.open.has(id);
    opening ? state.open.add(id) : state.open.delete(id);
    t.classList.toggle('open', opening); t.setAttribute('aria-expanded', String(opening)); // 화살표는 CSS로 돌아감
    const old = t.nextElementSibling?.classList.contains('cat-items') ? t.nextElementSibling : null;
    if (opening) {
      const inner = catInner.get(id); if (!inner) return render();
      old?.remove();
      const box = document.createElement('div'); box.className = 'cat-items'; box.innerHTML = inner();
      t.after(box);
      if (!reduceMotion()) revealBox(box, true);
      return;
    }
    if (!old) return;
    if (reduceMotion()) return old.remove();
    old.dataset.closing = '1';
    revealBox(old, false, () => { if (old.dataset.closing && !state.open.has(id)) old.remove(); });
  }

  // 펼치기·접기 움직임: 높이를 매 순간 바꾸면 폰이 화면 배치를 계속 다시 계산해서 무거움.
  // 대신 안쪽 묶음은 위 줄 밑에서 미끄러져 나오고, 그 아래 줄·카드도 같이 통째로 미끄러지게(transform) → 가벼움
  const EASE = 'cubic-bezier(.2, .8, .2, 1)';
  function revealBox(box, opening, done) {
    // 앞 움직임이 아직 도는 중이면 정리하고 시작
    box._anims?.forEach((a) => a.cancel()); box._cleanup?.();
    const card = box.closest('.list');
    const below = []; // 이 묶음 아래에 있는 것들: 같은 카드 안 아래 줄들 + 아래 카드들
    for (let n = box; n && n.id !== 'app'; n = n.parentElement) for (let s = n.nextElementSibling; s; s = s.nextElementSibling) below.push(s);
    // 잘라 보이기(clip-path)는 폰에서 미끄러짐과 박자가 어긋나 튐 → 모두 '통째로 미끄러짐'과 '넘친 부분 가리기'로만:
    // 1) 안쪽 묶음: 내용을 속 칸에 옮겨 담고 바깥은 넘친 부분을 가림. 속 칸이 위 줄 밑으로 미끄러져 들어가고 나옴
    const cs = getComputedStyle(box), inner = document.createElement('div');
    inner.style.padding = cs.padding; inner.style.background = cs.backgroundColor;
    inner.append(...box.childNodes); box.append(inner);
    box.style.cssText = 'padding:0;background:none;overflow:hidden';
    const h = box.offsetHeight;
    // 2) 카드 흰 바탕: 묶음 위쪽 판은 그대로, 아래쪽 판(둥근 아래 끝)은 아래 줄과 같이 미끄러짐 → 카드 끝이 튀지 않음
    let plates = [];
    if (card) {
      const c = card.getBoundingClientRect(), b = box.getBoundingClientRect(), k = getComputedStyle(card);
      const r = k.borderBottomLeftRadius, bg = k.backgroundColor;
      const plate = (top, height, radius, shadow) => { const d = document.createElement('i'); d.style.cssText = `position:absolute;left:0;right:0;top:${top}px;height:${height}px;background:${bg};border-radius:${radius};box-shadow:${shadow};z-index:-1;pointer-events:none`; card.append(d); return d; };
      card.style.position = 'relative'; card.style.isolation = 'isolate'; card.style.background = 'none'; card.style.boxShadow = 'none';
      plates = [plate(0, b.top - c.top, `${r} ${r} 0 0`, 'none'), plate(b.bottom - c.top - 1, c.bottom - b.bottom + 1, `0 0 ${r} ${r}`, k.boxShadow)];
      below.push(plates[1]);
    }
    const cleanup = box._cleanup = () => {
      box._cleanup = null;
      if (inner.parentNode === box) { box.append(...inner.childNodes); inner.remove(); }
      box.removeAttribute('style'); plates.forEach((d) => d.remove());
      if (card) ['position', 'isolation', 'background', 'box-shadow'].forEach((p) => card.style.removeProperty(p));
    };
    const opt = { duration: ROW_MS, easing: EASE, fill: 'both' };
    const frames = (a, b) => (opening ? [a, b] : [b, a]);
    const anims = [
      inner.animate(frames({ transform: `translateY(${-h}px)`, opacity: 0 }, { transform: 'none', opacity: 1 }), opt),
      ...below.map((el) => el.animate(frames({ transform: `translateY(${-h}px)` }, { transform: 'none' }), opt)),
    ];
    box._anims = anims;
    // 3) 화면을 아래로 내린 채 접으면 끝에 화면이 툭 내려오지 않도록, 접는 동안 같이 부드럽게 스크롤
    const maxAfter = document.documentElement.scrollHeight - h - window.innerHeight, y0 = window.scrollY;
    if (!opening && y0 > maxAfter) {
      const dy = y0 - Math.max(0, maxAfter);
      // 줄 움직임과 똑같은 진행 정도(같은 빠르기 곡선)를 그대로 따라감 → 아래 카드가 출렁이지 않음
      const step = () => {
        if (box._anims !== anims) return;
        const k = anims[0].effect.getComputedTiming().progress ?? 1; // 0 → 1
        window.scrollTo(0, y0 - dy * k);
        if (anims[0].playState === 'running') requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    }
    anims[0].finished.then(() => { anims.forEach((a) => a.cancel()); cleanup(); box._anims = null; done?.(); }, () => {});
  }

  // 목록 줄 금액 굴리기: 금액 글자(맨 앞 글자 덩어리, "-850,000원")만 바꾸고 옆 칩은 그대로
  function rollAmt(el, oldText) {
    const node = el?.firstChild; if (!node || node.nodeType !== 3) return;
    const parse = (t) => { const m = /^([^\d]*)([\d,]+)원/.exec(t || ''); return m ? [m[1], Number(m[2].replace(/,/g, ''))] : null; };
    const a = parse(oldText), b = parse(node.nodeValue); if (!a || !b || a[1] === b[1]) return;
    const t0 = performance.now();
    const step = (now) => {
      const k = Math.min(1, (now - t0) / COUNT_MS), ease = 1 - Math.pow(1 - k, 3);
      node.nodeValue = `${b[0]}${num(Math.round(a[1] + (b[1] - a[1]) * ease))}원`;
      if (k < 1 && node.isConnected) requestAnimationFrame(step);
    };
    step(t0);
  }

  // 금액 칸 크기 맞추기를 하되, 글자 크기가 바뀌면 툭 바뀌지 않고 부드럽게 커지거나 작아짐
  function fitHeroSmooth() {
    const amts = [...document.querySelectorAll('#app .hero:not([aria-busy]) .hero-amount')];
    const was = amts.map((a) => getComputedStyle(a).fontSize);
    fitHero();
    amts.forEach((a, i) => { const now = getComputedStyle(a).fontSize; if (now !== was[i]) a.animate([{ fontSize: was[i] }, { fontSize: now }], { duration: ROW_MS, easing: 'cubic-bezier(.2, .8, .2, 1)' }); });
  }

  function countFrom(prev) {
    if (!prev || reduceMotion()) return;
    const els = [...document.querySelectorAll('#app [data-count]')];
    const runs = els.map((el) => ({ el, from: Number(prev[el.dataset.count]) || 0, to: Number(state._totals[el.dataset.count]) || 0 })).filter((r) => r.from !== r.to);
    if (!runs.length) return;
    // 굴러가는 중 더 긴 숫자도 들어가게, 큰 쪽 기준으로 크기 맞춤
    runs.forEach((r) => { r.el.textContent = num(Math.max(r.from, r.to)); });
    fitHero(); // 시작: 바로 전 화면과 같은 크기 (그려지기 전이라 바로 맞춤)
    const t0 = performance.now();
    const step = (now) => {
      const k = Math.min(1, (now - t0) / COUNT_MS), ease = 1 - Math.pow(1 - k, 3);
      runs.forEach((r) => { if (r.el.isConnected) r.el.textContent = num(r.from + (r.to - r.from) * ease); });
      if (k < 1) requestAnimationFrame(step); else fitHeroSmooth();
    };
    step(t0);
  }

  // 홈을 옆으로 밀면 옆 탭으로 (전체 ↔ 고정 ↔ 지원)
  let swipe = null;
  // 화면 어디서 밀어도 됨 (내용이 짧은 탭에서 아래 빈 곳을 밀어도). 시트·메뉴가 열려 있거나 잠금 화면이면 무시
  window.addEventListener('touchstart', (e) => {
    if (e.touches.length !== 1 || state.loading || $('#app').hidden || sheetOpen()) { swipe = null; return; }
    swipe = { x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now() };
  }, { passive: true });
  window.addEventListener('touchend', (e) => {
    if (!swipe) return;
    const dx = e.changedTouches[0].clientX - swipe.x, dy = e.changedTouches[0].clientY - swipe.y;
    const ms = Date.now() - swipe.t, ax = Math.abs(dx); swipe = null;
    // 가로로 40px 넘게, 또는 짧아도(24px) 빠르게 휙 밀면 옆 탭으로. 세로보다 가로로 더 많이 밀었을 때만 (위아래 스크롤과 헷갈리지 않게)
    const flick = ax >= 24 && ax / Math.max(ms, 1) > 0.25;
    if (ms > 1000 || (ax < 40 && !flick) || ax < Math.abs(dy) * 1.2) return;
    const i = TAB_ORDER.indexOf(state.owner), next = TAB_ORDER[i + (dx < 0 ? 1 : -1)];
    if (!next) return;
    state.owner = next; render();
    $('#app').classList.add(dx < 0 ? 'slide-from-right' : 'slide-from-left'); // render()가 새로 만든 금액·목록에만 한 번 적용
  }, { passive: true });

  // 당겨서 새로고침: 화면 맨 위에서 아래로 당기면 ☰ 줄 아래 내용이 따라 내려오고, 위 빈 공간에 새로고침 표시.
  // 충분히(64px) 당겼다 놓으면 놓은 높이에 그대로 멈춰 표시가 돌고, 다 불러오면 내용이 제자리로 올라감
  const PULL_GO = 64, PULL_MAX = 96;
  const root = document.documentElement;
  const ptr = document.createElement('div'); ptr.className = 'ptr'; ptr.setAttribute('aria-hidden', 'true'); ptr.innerHTML = REFRESH;
  document.body.append(ptr);
  const setPull = (px) => {
    root.style.setProperty('--pull', px + 'px');
    ptr.style.opacity = String(Math.min(1, Math.max(0, (px - 16) / (PULL_GO - 16))));
    if (!ptr.classList.contains('loading')) ptr.firstElementChild.style.transform = `rotate(${px * 4}deg)`;
  };
  let pull = null, pullOff = 0;
  const settlePull = () => { setPull(0); pullOff = setTimeout(() => document.body.classList.remove('ptr-on', 'ptr-settle'), ROW_MS); };
  window.addEventListener('touchstart', (e) => {
    pull = null;
    if (e.touches.length !== 1 || window.scrollY > 0 || $('#app').hidden || sheetOpen() || state.refreshing || state.loading) return;
    pull = { x: e.touches[0].clientX, y: e.touches[0].clientY, px: 0, on: false };
  }, { passive: true });
  window.addEventListener('touchmove', (e) => {
    if (!pull) return;
    const dx = e.touches[0].clientX - pull.x, dy = e.touches[0].clientY - pull.y;
    if (!pull.on) { if (Math.abs(dx) > Math.abs(dy) || dy < 8) { if (Math.abs(dx) > 8 || dy < -8) pull = null; return; } pull.on = true; clearTimeout(pullOff); document.body.classList.remove('ptr-settle'); document.body.classList.add('ptr-on'); }
    const d = Math.max(0, dy - 8);
    pull.px = d < PULL_GO ? d * 0.6 : Math.min(PULL_MAX, PULL_GO * 0.6 + (d - PULL_GO) * 0.3); // 많이 당길수록 덜 따라옴
    pull.go = d >= PULL_GO;
    setPull(pull.px); ptr.classList.toggle('ready', pull.go);
  }, { passive: true });
  const endPull = async () => {
    if (!pull?.on) { pull = null; return; }
    const go = pull.go, at = pull.px; pull = null;
    document.body.classList.add('ptr-settle');
    if (!go) return settlePull();
    ptr.classList.add('loading'); setPull(at); // 놓은 자리에 그대로 멈춰서 돎 (중간으로 끌려가지 않게)
    await refresh(true);
    ptr.classList.remove('loading', 'ready'); settlePull();
  };
  window.addEventListener('touchend', endPull); window.addEventListener('touchcancel', endPull);

  $('#app').addEventListener('click', (ev) => {
    const t = ev.target.closest('button'); if (!t) return;
    const step = yearMode() ? 12 : 1;
    if (t.dataset.act === 'prev') { state.month = clampYM(addMonth(state.month, -step)); return render(); }
    if (t.dataset.act === 'next') { state.month = addMonth(state.month, step); return render(); }
    if (t.dataset.act === 'pick-month') return openMonthPicker();
    if (t.dataset.act === 'nav') return openNav();
    if (t.dataset.owner) { state.owner = t.dataset.owner; return render(); }
    if (t.dataset.act === 'toggle-locked') { state.withLocked = !state.withLocked; ls.set('om.withLocked', state.withLocked); return render(); }
    if (t.dataset.act === 'toggle-jiwon') {
      if (t.dataset.busy) return;
      const prev = { ...state._totals };
      state.fixedWithJiwon = !state.fixedWithJiwon; ls.set('om.fixedWithJiwon', state.fixedWithJiwon);
      if (reduceMotion()) { render(); return; }
      return toggleWithMotion(prev);
    }
    if (t.dataset.tip !== undefined) return showChartTip(t);
    if (t.dataset.approve) return approveAssets(t.dataset.approve);
    if (t.dataset.acc !== undefined) { const [c, ...n] = t.dataset.acc.split(':'); return openAccount(n.join(':'), c); }
    if (t.dataset.set === 'pin') return openPinChange();
    if (t.dataset.set === 'export') return exportBackup();
    if (t.dataset.set === 'lock') return doLock();
    if (t.dataset.act === 'ask-toggle') { state.askOpen = state.askOpen ? null : t.closest('.ask-card') && pendingMonth(); return render(); }
    if (t.dataset.approveSkip) return skipAssets(t.dataset.approveSkip);
    if (t.dataset.approveEdit) return openApproveEdit(t.dataset.approveEdit);
    if (t.dataset.assetEdit) { const [ym, ...rest] = t.dataset.assetEdit.split(':'); const c = rest.join(':'); return openAssetEdit(ym, c); }
    if (t.dataset.ym) { state.month = t.dataset.ym; if (yearMode()) state.statsMode = 'month'; return render(); } // 통계 막대: 그 달로 (연도별이면 월별로 바꿔서)
    if (t.dataset.add) { const [kind, category, part] = t.dataset.add.split(':'); return openForm(null, { kind, category, cycle: part === 'fixed' ? 'monthly' : 'once' }); }
    if (t.dataset.cat) return toggleCat(t);
    if (t.dataset.key) { const o = state._occs.find((x) => x.key === t.dataset.key); if (o) openForm(o); }
  });
  $('#add-btn').addEventListener('click', () => (state.view === 'assets' ? openAssetForm() : state.view === 'settings' ? openAccount(null) : openForm(null)));

  // ================= 바텀시트 공통 =================
  let sheetResolve = null;
  function openSheet(html, onMount) {
    closeSheet(null, true); // 다른 시트로 바뀔 때는 바로 바꿈
    $('#sheet-root').innerHTML = `<div class="dim"></div><div class="sheet" role="dialog"><div class="sheet-handle" aria-hidden="true"></div><div class="sheet-body">${html}</div></div>`;
    $('#sheet-root .dim').addEventListener('click', () => closeSheet());
    enableDragClose($('#sheet-root .sheet'), $('#sheet-root .sheet-body'), $('#sheet-root .sheet-handle'), $('#sheet-root .dim'));
    onMount && onMount($('#sheet-root .sheet-body'));
  }
  // 아래로 끌어서 닫기: 손잡이는 언제나, 내용은 맨 위에서 더 내릴 때
  function enableDragClose(sheet, body, handle, dim) {
    let startY = null, dy = 0, dragging = false;
    const move = (y, ev) => {
      if (startY == null) return;
      dy = y - startY;
      if (dy > 0 && (dragging || body.scrollTop <= 0)) {
        dragging = true;
        if (ev.cancelable) ev.preventDefault();
        sheet.style.transition = 'none';
        sheet.style.transform = `translateY(${dy}px)`;
        dim.style.opacity = String(Math.max(0, 1 - dy / 400));
      } else if (!dragging) startY = null;
    };
    const end = () => {
      if (dragging) {
        sheet.style.transition = ''; dim.style.transition = '';
        if (dy > 96) {
          sheet.style.transform = 'translateY(100%)'; dim.style.opacity = '0';
          setTimeout(() => closeSheet(), 200);
        } else { sheet.style.transform = ''; dim.style.opacity = ''; }
      }
      startY = null; dragging = false; dy = 0;
    };
    body.addEventListener('touchstart', (e) => { startY = body.scrollTop <= 0 ? e.touches[0].clientY : null; }, { passive: true });
    body.addEventListener('touchmove', (e) => move(e.touches[0].clientY, e), { passive: false });
    body.addEventListener('touchend', end); body.addEventListener('touchcancel', end);
    handle.addEventListener('pointerdown', (e) => {
      startY = e.clientY; dragging = true; dy = 0; handle.setPointerCapture(e.pointerId);
    });
    handle.addEventListener('pointermove', (e) => { if (startY != null) move(e.clientY, e); });
    handle.addEventListener('pointerup', end); handle.addEventListener('pointercancel', end);
  }
  // 닫기: 시트는 아래로 내려가고 뒤의 막이 옅어짐 (열릴 때와 반대). 화면 상태는 바로 정리하고,
  // 내려가는 모습만 따로 떼어 놓은 복사본이 보여줌 → 닫자마자 다음 동작(다른 시트 열기 등)을 해도 꼬이지 않음
  function closeSheet(val = null, instant = false) {
    const root = $('#sheet-root'), sheet = $('.sheet', root);
    const dragged = sheet && sheet.style.transform.includes('100%'); // 끌어 내려서 이미 내려간 시트
    if (sheet && !instant && !dragged && !reduceMotion()) {
      const leaving = document.createElement('div'); leaving.className = 'sheet-leaving'; leaving.setAttribute('aria-hidden', 'true');
      leaving.append(...root.childNodes); document.body.append(leaving);
      $('.sheet', leaving).classList.add('closing'); $('.dim', leaving)?.classList.add('closing');
      $('.sheet', leaving).addEventListener('animationend', () => leaving.remove(), { once: true });
      setTimeout(() => leaving.remove(), 1000); // 혹시 끝 신호가 안 와도 치움
    }
    root.innerHTML = '';
    if (sheetResolve) { const r = sheetResolve; sheetResolve = null; r(val); }
  }
  // 선택지 시트: [{key, label, kind}] → 선택한 key (취소 시 null)
  function choose(title, desc, options) {
    return new Promise((resolve) => {
      openSheet(`<h2>${esc(title)}</h2><div class="actions">${desc ? `<p class="desc">${esc(desc)}</p>` : ''}
        ${options.map((o) => `<button class="btn ${o.kind || 'ghost'}" data-k="${o.key}">${esc(o.label)}</button>`).join('')}
        <button class="btn text" data-k="">취소</button></div>`, (el) => {
        el.addEventListener('click', (ev) => { const b = ev.target.closest('button[data-k]'); if (b) closeSheet(b.dataset.k || null); });
      });
      sheetResolve = resolve;
    });
  }

  // ================= 입력/수정 폼 =================
  // preset: 새 내역을 열 때 미리 골라둘 값 (카테고리 줄의 "추가" 버튼)
  function openForm(occ, preset) {
    const e = occ?.e;
    const f = e
      ? { kind: e.kind, category: catOf(e), owner: e.owner, title: occ.title, amount: occ.amount, date: occ.date, cycle: e.cycle, monthDay: monthDayOf(e), level: occ.level || 0, memo: occ.memo || '', pay: occ.pay || '', times: e.times ? e.times - occIndex(e, occ.date) : '' }
      : { ...newFormDefaults(), ...preset };

    const segBtns = (name, opts, cur, extra = '') => Object.entries(opts).map(([k, v]) =>
      `<button type="button" data-${name}="${k}" class="${String(cur) === k ? 'active ' + extra : ''}">${v}</button>`).join('');

    if (!f.monthDay) f.monthDay = Number(f.date.slice(8, 10));
    // 매주: 요일 / 매월: 날짜(1~31) / 매년: 월·일
    const repeatPicker = () => {
      if (f.cycle === 'weekly') {
        const cur = weekday(f.date);
        return `<div class="seg dense" role="group" aria-label="요일">${[1, 2, 3, 4, 5, 6, 0].map((w) =>
          `<button type="button" data-wd="${w}" class="${cur === w ? 'active' : ''}">${WD[w]}</button>`).join('')}</div>`;
      }
      if (f.cycle === 'monthly') {
        return `<div class="day-pick" role="group" aria-label="매월 날짜">${Array.from({ length: 31 }, (_, i) => i + 1).map((d) =>
          `<button type="button" data-md="${d}" class="${f.monthDay === d ? 'active' : ''}">${d}</button>`).join('')}</div>`;
      }
      if (f.cycle === 'yearly') {
        const cm = Number(f.date.slice(5, 7)), cd = Number(f.date.slice(8, 10));
        return `<div class="pick-row">
          <label class="select"><select id="f-ym" class="text-input" aria-label="월">${Array.from({ length: 12 }, (_, i) => i + 1).map((m) => `<option value="${m}" ${m === cm ? 'selected' : ''}>${m}월</option>`).join('')}</select>${CHEV_D}</label>
          <label class="select"><select id="f-yd" class="text-input" aria-label="일">${Array.from({ length: 31 }, (_, i) => i + 1).map((d) => `<option value="${d}" ${d === cd ? 'selected' : ''}>${d}일</option>`).join('')}</select>${CHEV_D}</label>
        </div>`;
      }
      return '';
    };
    // 반복 횟수를 채우는 마지막 날 (안내 글에 씀)
    const timesEnd = (x) => {
      const n = Number(x.times) - 1, [y, m] = x.date.split('-').map(Number);
      if (x.cycle === 'weekly') { const d = addDays(x.date, n * 7); return `${d.slice(0, 4)}년 ${Number(d.slice(5, 7))}월 ${Number(d.slice(8))}일`; }
      if (x.cycle === 'yearly') return `${y + n}년`;
      const ym = addMonth(`${y}-${pad(m)}`, n); return `${ym.slice(0, 4)}년 ${Number(ym.slice(5))}월`;
    };
    const draw = () => {
      const ownerOpts = Object.fromEntries(Object.entries(OWNERS).filter(([k]) => !(f.kind === 'income' && k === 'common')).map(([k, o]) => [k, o.label])); // 수입만 공통 없음
      if (f.kind === 'income' && f.owner === 'common') f.owner = 'mom';
      return `
        <h2>${e ? '내역 수정' : '내역 추가'}</h2>
        <div class="field"><label class="label" for="f-date">기본 정보</label>
          <div class="field-stack">
            <input id="f-date" type="date" class="text-input" min="${START_YM}-01" value="${f.date}" aria-label="${f.cycle === 'once' ? '날짜' : '시작일'}" />
            <div class="seg" role="group" aria-label="누구">${segBtns('owner', ownerOpts, f.owner)}</div>
            <div class="seg kind" role="group" aria-label="지출, 저금, 수입">${segBtns('kind', Object.fromEntries(KIND_ORDER.map((k) => [k, KINDS[k].label])), f.kind, f.kind)}</div>
          </div></div>
        ${f.kind === 'saving' ? '' : `<div class="field"><span class="label">중요도</span><div class="level-pick">${LEVEL_ORDER.map((i) =>
          `<button type="button" data-level="${i}" style="--c:${LEVELS[i].color}" class="${lvOf(f.level) === i ? 'active' : ''}"><i class="dot" style="--c:${LEVELS[i].color}"></i>${LEVELS[i].label}</button>`).join('')}</div></div>`}
        <div class="field">
          <label class="label" for="f-amount">금액</label>
          <div class="amount-input"><input id="f-amount" inputmode="numeric" autocomplete="off" placeholder="0" value="${f.amount ? num(f.amount) : ''}" /><span>원</span></div>
        </div>
        <div class="field"><label class="label" for="f-title">내용</label>
          <input id="f-title" class="text-input" placeholder="${KINDS[f.kind].placeholder}" value="${esc(f.title)}" maxlength="40" /></div>
        <div class="field"><span class="label">카테고리 · 주기</span>
          <div class="field-stack">
            <div class="cat-pick" role="group" aria-label="카테고리">${Object.entries(CATS[f.kind]).map(([k, name]) =>
              `<button type="button" data-category="${k}" class="${f.category === k ? 'active' : ''}">${name}</button>`).join('')}</div>
            <div class="seg" role="group" aria-label="주기">${segBtns('cycle', CYCLES, f.cycle)}</div>
            ${repeatPicker()}
            ${f.cycle !== 'once' ? `<label class="count-input"><span>반복 횟수</span><input id="f-times" class="text-input" inputmode="numeric" autocomplete="off" placeholder="비우면 계속" value="${f.times || ''}" maxlength="3" /><span>번</span></label>` : ''}
          </div>
          <p class="hint">${f.cycle === 'once' ? '이 날짜에 한 번만 기록돼요' : f.times ? `${cycleText(f)}마다 ${f.times}번 들어가고 ${timesEnd(f)}에 끝나요` : `${cycleText(f)}마다 자동으로 들어가요${f.cycle === 'monthly' && f.monthDay > 28 ? ' (그 날짜가 없는 달은 말일)' : ''}${f.kind === 'expense' ? '. 고정지출로 계산돼요' : ''}`}</p></div>
        ${f.kind === 'expense' ? `<div class="field"><span class="label">결제 수단 (선택)</span>
          <div class="seg" role="group" aria-label="결제 수단">${Object.entries(PAYS).map(([k, v]) =>
            `<button type="button" data-pay="${k}" class="${f.pay === k ? 'active' : ''}" aria-pressed="${f.pay === k}">${v}</button>`).join('')}</div>
          <p class="hint">고른 걸 한 번 더 누르면 선택이 풀려요</p></div>` : ''}
        <div class="field"><label class="label" for="f-memo">메모</label>
          <input id="f-memo" class="text-input" placeholder="선택" value="${esc(f.memo)}" maxlength="60" /></div>
        <button class="btn" data-act="save">${e ? '저장' : '추가하기'}</button>
        ${e ? `<div class="btn-row"><button class="btn danger" data-act="delete">삭제</button></div>` : ''}
      `;
    };

    openSheet(draw(), (el) => {
      const sync = () => {
        f.amount = Number(($('#f-amount', el).value || '').replace(/[^0-9]/g, '')) || '';
        f.title = $('#f-title', el).value.trim();
        const prev = f.date;
        f.date = $('#f-date', el).value || f.date;
        if (f.date !== prev) f.monthDay = Number(f.date.slice(8, 10));
        f.memo = $('#f-memo', el).value.trim();
        const t = $('#f-times', el); if (t) f.times = Number(t.value.replace(/[^0-9]/g, '')) || '';
      };
      const redraw = () => { sync(); const st = el.scrollTop; el.innerHTML = draw(); el.scrollTop = st; bindAmount(); };
      const bindAmount = () => {
        const a = $('#f-amount', el);
        a.addEventListener('input', () => {
          const n = a.value.replace(/[^0-9]/g, '').slice(0, 12);
          a.value = n ? num(n) : ''; // 칠 때마다 움직이지 않게 (예전의 튀어오름 없앰)
        });
      };
      bindAmount();
      el.addEventListener('input', (ev) => { if (ev.target.id === 'f-times') ev.target.value = ev.target.value.replace(/[^0-9]/g, '').slice(0, 3); });

      el.addEventListener('change', (ev) => {
        if (ev.target.id === 'f-date' || ev.target.id === 'f-times') return redraw();
        if (ev.target.id === 'f-ym' || ev.target.id === 'f-yd') {
          sync();
          const m = Number($('#f-ym', el).value), dd = Number($('#f-yd', el).value);
          const make = (y) => `${y}-${pad(m)}-${pad(Math.min(dd, daysIn(`${y}-${pad(m)}`)))}`;
          // 고른 월·일이 오늘보다 지났으면 내년부터 (수정 중이면 원래 해 유지)
          let ds = make(Number(f.date.slice(0, 4)));
          if (!e && ds < todayStr()) ds = make(Number(todayStr().slice(0, 4)) + 1);
          f.date = ds; $('#f-date', el).value = ds; redraw();
        }
      });
      el.addEventListener('click', async (ev) => {
        const b = ev.target.closest('button'); if (!b) return;
        const d = b.dataset;
        if (d.kind) { f.kind = d.kind; if (!CATS[f.kind][f.category]) f.category = KINDS[f.kind].firstCat; if (d.kind === 'income' && f.owner === 'common') f.owner = 'mom'; return redraw(); }
        if (d.owner) { f.owner = d.owner; return redraw(); }
        if (d.category) { f.category = d.category; return redraw(); }
        if (d.pay) { f.pay = f.pay === d.pay ? '' : d.pay; return redraw(); } // 다시 누르면 선택 해제
        if (d.cycle) { f.cycle = d.cycle; return redraw(); }
        // 요일·날짜를 고르면 시작 날짜도 그에 맞게 옮김
        const setDate = (ds) => { sync(); f.date = ds; $('#f-date', el).value = ds; };
        if (d.wd) { const mon = addDays(f.date, -((weekday(f.date) + 6) % 7)); setDate(addDays(mon, (Number(d.wd) + 6) % 7)); return redraw(); }
        if (d.md) { const md = Number(d.md), ym = f.date.slice(0, 7); setDate(`${ym}-${pad(Math.min(md, daysIn(ym)))}`); f.monthDay = md; return redraw(); }
        if (d.level) { f.level = lvOf(d.level); return redraw(); }
        if (d.act === 'save') { sync(); return saveForm(occ, f); }
        if (d.act === 'delete') return deleteOcc(occ);
      });
    });
  }

  // 새 내역: 지금 보는 탭(사람·고정)에 맞춰 시작하고, 나머지는 지난번에 고른 기본 정보(날짜·누구·지출/저금/수입)와 중요도를 그대로 골라둠 (이 기기에만 기억)
  // 날짜는 같은 날 이어서 입력할 때만 기억하고, 다음 날이 되면 다시 오늘 날짜로
  function newFormDefaults() {
    const last = ls.get('om.lastForm', {}) || {};
    const kind = KINDS[last.kind] ? last.kind : 'expense';
    // 엄마·아빠·지원 탭을 보고 있으면 그 사람으로 시작. 전체·고정 탭이면 지난번에 고른 사람
    let owner = OWNERS[state.owner] ? state.owner : OWNERS[last.owner] ? last.owner : 'common';
    if (kind === 'income' && owner === 'common') owner = 'mom';
    const fallbackDate = state.month === todayStr().slice(0, 7) ? todayStr() : `${state.month}-01`;
    const date = last.savedOn === todayStr() && last.date ? last.date : fallbackDate;
    return { kind, category: KINDS[kind].firstCat, owner, title: '', amount: '', date, cycle: state.owner === 'fixed' ? 'monthly' : 'once', monthDay: 0, level: LEVELS[last.level] ? Number(last.level) : 0, memo: '', pay: '' };
  }
  const rememberForm = (f) => ls.set('om.lastForm', { kind: f.kind, owner: f.owner, level: f.level, date: f.date, savedOn: todayStr() });

  async function saveForm(occ, f) {
    if (!f.title) return toast('내용을 입력해 주세요'); // 금액은 비워도 됨 (0원으로 저장)
    if (f.date < `${START_YM}-01`) return toast(`${Number(START_YM.slice(0, 4))}년 ${Number(START_YM.slice(5))}월부터 입력할 수 있어요`); // 가계부 시작 달 앞은 입력 안 됨
    const base = { kind: f.kind, category: f.category, owner: f.owner, title: f.title, amount: Number(f.amount) || 0, date: f.date, cycle: f.cycle, monthDay: f.cycle === 'monthly' ? f.monthDay : undefined, level: f.level, memo: f.memo, pay: f.kind === 'expense' && PAYS[f.pay] ? f.pay : undefined, times: f.cycle !== 'once' && Number(f.times) > 0 ? Number(f.times) : undefined };

    if (!occ) {
      const ent = { id: uid(), ...base, overrides: {}, createdAt: new Date().toISOString() };
      rememberForm(f);
      closeSheet();
      if (await persist([ent])) toast(ent.cycle === 'once' ? '추가했어요' : `추가했어요. ${CYCLES[ent.cycle]} 자동으로 들어가요`);
      if (!occurrences(ent, state.month).length) { state.month = ent.date.slice(0, 7); render(); }
      return;
    }

    const e = occ.e;
    if (e.cycle === 'once') {
      closeSheet();
      await persist([{ ...e, ...base, updatedAt: new Date().toISOString() }]);
      return toast('저장했어요');
    }

    // 반복 항목 수정: 이번 달만 vs 이번 달부터 계속
    const M = occ.date.slice(0, 7);
    const structural = ['kind', 'owner', 'cycle'].some((k) => e[k] !== base[k]) || catOf(e) !== base.category || base.date !== occ.date || (e.cycle === 'monthly' && monthDayOf(e) !== base.monthDay)
      || (e.times ? e.times - occIndex(e, occ.date) : 0) !== (base.times || 0); // 반복 횟수는 이번만 바꿀 수 없음
    let scope = 'forward';
    if (!structural) {
      scope = await choose('어떻게 바꿀까요?', '매번 반복되는 내역이에요.', [
        { key: 'month', label: '이번만 바꾸기' },
        { key: 'forward', label: '앞으로 모두 바꾸기', kind: '' },
      ]);
      if (!scope) return;
    }
    closeSheet();
    const now = new Date().toISOString();

    if (scope === 'month') {
      const ov = { ...(e.overrides || {}) };
      ov[M] = { ...(ov[M] || {}), amount: base.amount, title: base.title, level: base.level, memo: base.memo, pay: base.pay };
      await persist([{ ...e, overrides: ov, updatedAt: now }]);
      return toast('이번만 바꿨어요');
    }

    // 이번 달부터: 시작 달이면 통째로 수정, 아니면 지난달까지 끊고 새로 이어감 (과거 기록 보존)
    if (e.date.slice(0, 7) >= M) {
      await persist([{ ...e, ...base, updatedAt: now }]);
    } else {
      const keepOv = Object.fromEntries(Object.entries(e.overrides || {}).filter(([k]) => k < M));
      const old = { ...e, endMonth: addMonth(M, -1), overrides: keepOv, updatedAt: now };
      const next = { ...e, ...base, id: uid(), endMonth: e.endMonth && e.endMonth >= M ? e.endMonth : null, overrides: {}, createdAt: now, prevId: e.id };
      await persist([old, next]);
    }
    toast('앞으로도 바뀐 내용으로 들어가요');
  }

  async function deleteOcc(occ) {
    const e = occ.e, M = occ.date.slice(0, 7), mm = Number(M.slice(5));
    if (e.cycle === 'once') {
      const ok = await choose('이 내역을 삭제할까요?', `${e.title} ${won(e.amount)}`, [{ key: 'del', label: '삭제', kind: 'danger' }]);
      if (!ok) return;
      await persist([], [e.id]);
      return toast('삭제했어요');
    }
    const k = await choose('반복 내역 삭제', `${e.title} · ${cycleText(e)}`, [
      { key: 'skip', label: '이번만 빼기' },
      { key: 'stop', label: '앞으로 모두 그만하기 (지난 기록은 남아요)' },
      { key: 'all', label: '처음부터 전부 삭제', kind: 'danger' },
    ]);
    if (!k) return;
    const now = new Date().toISOString();
    if (k === 'skip') {
      const ov = { ...(e.overrides || {}) }; ov[M] = { ...(ov[M] || {}), skip: true };
      await persist([{ ...e, overrides: ov, updatedAt: now }]);
      toast('이번만 뺐어요');
    } else if (k === 'stop' && e.date.slice(0, 7) < M) {
      await persist([{ ...e, endMonth: addMonth(M, -1), updatedAt: now }]);
      toast('앞으로는 더 이상 들어가지 않아요');
    } else {
      await persist([], [e.id]);
      toast('삭제했어요');
    }
  }

  // ================= 시트: 년·월 고르기 · 메뉴(서랍) · PIN 변경 =================
  // 년·월 고르기: 위에 년도 이동, 아래 12달 격자
  // 월(또는 년도) 글씨를 누르면 나오는 고르기 시트.
  // 통계 화면에서는 맨 위 토글로 월별 / 연도별을 고름: 월별이면 해 › 12달, 연도별이면 해 목록
  function openMonthPicker() {
    let year = Number(state.month.slice(0, 4));
    let mode = state.view === 'stats' ? state.statsMode : 'month', modeAt = mode === 'year' ? 1 : 0;
    const now = todayStr().slice(0, 7), startY = Number(START_YM.slice(0, 4));
    const toggle = () => state.view !== 'stats' ? '' : `<nav class="owner-tabs picker-mode" style="--n:2" aria-label="통계 기간"><i class="tab-thumb" style="--i:${modeAt}"></i>${[['month', '월별'], ['year', '연도별']].map(([k, label]) =>
      `<button class="${mode === k ? 'active' : ''}" data-mode="${k}" aria-pressed="${mode === k}">${label}</button>`).join('')}</nav>`;
    const months = () => `<div class="month-nav year-nav">
        <button class="icon-btn" data-y="-1" aria-label="이전 해" title="이전 해"${year <= startY ? ' disabled' : ''}>${CHEV_L}</button>
        <span>${year}년</span>
        <button class="icon-btn" data-y="1" aria-label="다음 해" title="다음 해">${CHEV_R}</button>
      </div>
      <div class="cat-pick month-pick">${Array.from({ length: 12 }, (_, i) => {
        const ym = `${year}-${pad(i + 1)}`;
        return `<button class="${ym === state.month && !yearMode() ? 'active' : ''}${ym === now ? ' now' : ''}" data-ym="${ym}"${ym < START_YM ? ' disabled' : ''}>${i + 1}월</button>`; // 시작 달 앞은 못 고름
      }).join('')}</div>
      ${state.month !== now || yearMode() ? '<button class="btn ghost" data-ym="' + now + '">이번 달로 가기</button>' : ''}`;
    // 해 목록: 시작한 해부터 (보는 해·올해 중 늦은 해 + 3년)까지
    const years = () => {
      const last = Math.max(Number(now.slice(0, 4)), Number(state.month.slice(0, 4))) + 3;
      return `<div class="cat-pick month-pick">${Array.from({ length: last - startY + 1 }, (_, i) => startY + i).map((yy) =>
        `<button class="${yearMode() && yy === Number(state.month.slice(0, 4)) ? 'active' : ''}${yy === Number(now.slice(0, 4)) ? ' now' : ''}" data-yy="${yy}">${yy}년</button>`).join('')}</div>
      ${!yearMode() || state.month.slice(0, 4) !== now.slice(0, 4) ? `<button class="btn ghost" data-yy="${now.slice(0, 4)}">올해로 가기</button>` : ''}`; // 월별의 "이번 달로 가기"와 같은 자리
    };
    const html = () => toggle() + (mode === 'year' ? years() : months());
    const setMode = (m) => { state.statsMode = m; };
    openSheet(html(), (el) => el.addEventListener('click', (ev) => {
      const b = ev.target.closest('button'); if (!b || b.disabled) return;
      if (b.dataset.mode) { // 토글: 흰 칸이 미끄러지고 아래 내용이 바뀜
        if (b.dataset.mode === mode) return;
        mode = b.dataset.mode; el.innerHTML = html();
        const th = $('.tab-thumb', el); void th.offsetWidth; modeAt = mode === 'year' ? 1 : 0; th.style.setProperty('--i', modeAt);
        return;
      }
      if (b.dataset.y) { year += Number(b.dataset.y); el.innerHTML = html(); return; }
      if (b.dataset.ym) { if (state.view === 'stats') setMode('month'); state.month = b.dataset.ym; closeSheet(); render(); }
      if (b.dataset.yy) { setMode('year'); state.month = clampYM(`${b.dataset.yy}-${state.month.slice(5)}`); closeSheet(); render(); }
    }));
  }

  // 통계 막대 말풍선: 누른 막대 위에 "12월 1,019,630원". 같은 막대를 다시 누르거나 다른 곳을 누르면 사라짐
  function showChartTip(col) {
    const chart = col.closest('.month-chart'), tip = $('.chart-tip', chart);
    const same = !tip.hidden && tip.dataset.for === col.dataset.tip;
    chart.querySelectorAll('.mc-col.on').forEach((c) => c.classList.remove('on'));
    if (same) { tip.hidden = true; return; }
    col.classList.add('on'); tip.textContent = col.dataset.tip; tip.dataset.for = col.dataset.tip; tip.hidden = false;
    // 막대 위 가운데에 두되, 카드 밖으로 나가지 않게 양끝에서 멈춤
    const c = chart.getBoundingClientRect(), bar = col.querySelector('.mc-bar i').getBoundingClientRect();
    const left = Math.min(Math.max(bar.left + bar.width / 2 - c.left - tip.offsetWidth / 2, 0), c.width - tip.offsetWidth);
    tip.style.left = left + 'px'; tip.style.top = (bar.top - c.top - tip.offsetHeight) + 'px';
  }
  document.addEventListener('click', (ev) => { // 말풍선 밖을 누르면 닫힘
    if (ev.target.closest('[data-tip]')) return;
    document.querySelectorAll('#app .chart-tip:not([hidden])').forEach((tip) => { tip.hidden = true; tip.closest('.month-chart').querySelectorAll('.mc-col.on').forEach((c) => c.classList.remove('on')); });
  });

  // 백업 파일 받기. 아이폰은 공유 창(파일에 저장 등)으로, 안 되면 내려받기.
  // 예전처럼 임시 주소(blob)로 페이지를 넘기면, 아이폰에서 '앞으로 가기'(오른쪽→왼쪽 밀기) 때 "Safari can't open the page"가 떴음
  async function exportBackup() {
    const name = `oseong-money-${todayStr()}.json`;
    const text = JSON.stringify({ exportedAt: new Date().toISOString(), entries: state.entries }, null, 2);
    const file = new File([text], name, { type: 'application/json' });
    if (navigator.canShare?.({ files: [file] })) {
      try { await navigator.share({ files: [file] }); } catch {} // 공유 창을 닫아도 괜찮음
      return;
    }
    const url = URL.createObjectURL(file);
    const a = document.createElement('a'); a.href = url; a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  // 오른쪽 위 햄버거 메뉴: 오른쪽에서 열리는 서랍. 자주 쓰는 동작 + 설정
  function openNav() {
    const now = todayStr().slice(0, 7);
    closeSheet();
    $('#sheet-root').innerHTML = `<div class="dim"></div>
      <aside class="drawer" role="dialog" aria-label="메뉴">
        <div class="drawer-head"><h2>메뉴</h2><button class="icon-btn" data-n="close" aria-label="닫기" title="닫기">${CLOSE}</button></div>
        <div class="drawer-body">
          <button class="menu-item" data-n="refresh">새로고침</button>
          ${state.month !== now ? `<button class="menu-item" data-n="today">이번 달로 가기 <span class="cat-chev">${CHEV_R}</span></button>` : ''}
          <p class="drawer-group">아래 탭</p>
          <div class="menu-item">홈 · 통계 · 내역<button type="button" class="switch" role="switch" aria-checked="${state.tabbar}" aria-label="아래 탭 보이기" data-n="tabbar"><i></i></button></div>
          <p class="drawer-group">다른 앱</p>
          <button class="menu-item" data-n="kids">🏠 홈패드 <span class="cat-chev">${CHEV_R}</span></button>
          <p class="drawer-group">설정</p>
          <button class="menu-item" data-n="pin">비밀번호 변경</button>
          <button class="menu-item" data-n="export">백업 파일 받기 <small>JSON</small></button>
          <button class="menu-item" data-n="lock">잠그기 <small>비밀번호 다시 입력</small></button>
          <p class="hint">${REMOTE ? '온라인 저장 중 · 가족 모두 같은 내용을 봐요' : '지금은 이 기기에만 저장되는 테스트 모드예요. README의 Supabase 설정을 하면 가족과 공유돼요.'}</p>
        </div>
      </aside>`;
    const drawer = $('#sheet-root .drawer'), dim = $('#sheet-root .dim');
    // 닫을 때: 오른쪽으로 밀려 들어가고 막이 옅어진 뒤 없어짐 (움직임 줄이기면 바로)
    let closing = false;
    const close = (after) => {
      if (closing) return; closing = true;
      if (reduceMotion()) { closeSheet(); return after && after(); }
      drawer.classList.add('closing'); dim.classList.add('closing');
      drawer.addEventListener('animationend', () => { closeSheet(); after && after(); }, { once: true });
    };
    dim.addEventListener('click', () => close());
    // 오른쪽으로 밀면 닫힘
    let sx = null;
    drawer.addEventListener('touchstart', (e) => { sx = e.touches[0].clientX; }, { passive: true });
    drawer.addEventListener('touchend', (e) => { if (sx != null && e.changedTouches[0].clientX - sx > 60) close(); sx = null; }, { passive: true });
    drawer.addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-n]'); if (!b) return;
      const n = b.dataset.n;
      if (n === 'pin') return openPinChange(); // 서랍 대신 비밀번호 변경 시트가 열림
      if (n === 'lock') return doLock();
      if (n === 'close') return close();
      if (n === 'tabbar') { // 아래 탭 켜고 끄기 (서랍은 열어둔 채로)
        state.tabbar = !state.tabbar; ls.set('om.tabbar', state.tabbar);
        b.setAttribute('aria-checked', String(state.tabbar)); return render();
      }
      if (n === 'refresh') return close(refresh);
      if (n === 'today') return close(() => { state.month = now; render(); });
      if (n === 'export') { close(); exportBackup(); }
      if (n === 'kids') location.href = 'kids/';
    });
  }

  function openPinChange() {
    openSheet(`<h2>비밀번호 변경</h2>
      <div class="field"><label class="label" for="p1">새 비밀번호 4자리</label><input id="p1" class="text-input" inputmode="numeric" maxlength="4" type="password" autocomplete="off" /></div>
      <div class="field"><label class="label" for="p2">한 번 더</label><input id="p2" class="text-input" inputmode="numeric" maxlength="4" type="password" autocomplete="off" /></div>
      <button class="btn" data-act="ok">변경하기</button>`, (el) => {
      el.addEventListener('click', async (ev) => {
        if (!ev.target.closest('[data-act="ok"]')) return;
        const a = $('#p1', el).value, b = $('#p2', el).value;
        if (!/^\d{4}$/.test(a)) return toast('숫자 4자리로 입력해 주세요');
        if (a !== b) return toast('두 번 입력한 비밀번호가 달라요');
        const r = await Store.changePin(state.pin, a);
        if (!r.ok) return toast('바꾸지 못했어요');
        state.pin = a; ls.set('om.pin', a); closeSheet(); toast('비밀번호를 바꿨어요');
      });
    });
  }

  // ================= 토스트 =================
  let toastTimer;
  function toast(msg) {
    const t = $('#toast'); t.textContent = msg; t.classList.add('show');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 2200);
  }

  window.addEventListener('resize', fitHero);

  // ================= 확대·축소 막기 =================
  // 아이폰 사파리는 viewport 설정을 무시할 때가 있어서, 두 손가락 제스처를 직접 막음
  ['gesturestart', 'gesturechange', 'gestureend'].forEach((t) => document.addEventListener(t, (e) => e.preventDefault(), { passive: false }));
  document.addEventListener('touchmove', (e) => { if (e.touches.length > 1) e.preventDefault(); }, { passive: false });

  // ================= 시작 =================
  // 저장된 PIN은 목록을 불러오면서 함께 확인 (틀리면 잠금 화면으로)
  // 한 번 입력하면 이 브라우저가 PIN을 기억해서 다음부터 바로 들어옴 (메뉴 › 잠그기로 지울 수 있음)
  let saved = null;
  try { saved = sessionStorage.getItem('om.pin.once'); sessionStorage.removeItem('om.pin.once'); } catch {}
  if (!saved) saved = ls.get('om.pin') || null;
  if (saved) unlock(saved); else lock.show();
  checkUpdate();

  // 앱으로 돌아오면 새 버전 확인 + 다른 가족이 입력한 내용 반영. 열어두면 30초마다 (입력 중엔 건너뜀)
  const autoReload = () => { if (REMOTE && !document.hidden && !sheetOpen()) reload(true); };
  // 다른 앱에 갔다 와도 잠그지 않음 (PIN을 기억하므로). 돌아오면 새 버전 확인 + 새 내용
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return;
    checkUpdate(); autoReload();
  });
  setInterval(autoReload, 30000);
})();
