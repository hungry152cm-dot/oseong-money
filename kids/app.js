import { HOLIDAYS } from "./holidays.js?v=20270102163822";
import { Store, REMOTE, ls } from "./store.js?v=20270102163822";

// ---------- 공통 도우미 ----------
const $ = (sel) => document.querySelector(sel);
const WEEK = ["일", "월", "화", "수", "목", "금", "토"];
// 그림: 가계부와 같은 Fluent Emoji Flat(납작한 그림) 파일 emoji/<이름>.svg. 일정에 icon 값을 주면 그걸 씀
const EVENT_TYPES = {
  행사: { icon: "party-popper" },
  준비물: { icon: "backpack" },
  휴원: { icon: "house" },
  병원: { icon: "syringe" },
  기타: { icon: "spiral-notepad" },
};
// 공휴일 이름 → 그림 (앞에서부터 처음 맞는 것)
const HOLIDAY_ICONS = [
  ["신정", "sunrise-over-mountains"], ["설날", "kite"], ["추석", "full-moon"], ["크리스마스", "christmas-tree"],
  ["어린이날", "balloon"], ["부처님", "lotus"], ["현충일", "white-flower"], ["한글날", "memo"],
  ["노동절", "hammer-and-wrench"], ["선거", "ballot-box-with-ballot"],
  ["삼일절", "triangular-flag"], ["광복절", "triangular-flag"], ["개천절", "triangular-flag"], ["제헌절", "triangular-flag"],
];
const holidayIcon = (name) => (HOLIDAY_ICONS.find(([k]) => name.includes(k)) || [, "triangular-flag"])[1];
// 일정 그림: 직접 지정 > 방학(겨울 눈사람, 그 외 바닷가) > 종류별
const eventIcon = (e) => e.icon || (e.title.includes("방학") ? ([11, 0, 1].includes(parseYmd(e.date).getMonth()) ? "snowman" : "beach-with-umbrella")
  : (EVENT_TYPES[e.type] || EVENT_TYPES["기타"]).icon);
// 1순위 일정: 엄마·아빠 일정, 엄마아빠 함께 일정(결혼기념일 등은 family: true 로 저장)
const isFamily = (e) => e.family === true || /엄마|아빠/.test(e.title);
const evItem = (e) => h("div", { class: "wk-ev" },
  emoji(eventIcon(e)), h("span", { class: "wk-ev-text" }, e.title, e.time && h("small", {}, " " + hm(e.time))));
const emoji = (name) => h("img", { class: "wk-ev-icon", src: `emoji/${name}.svg`, alt: "" });

// h("div", {class: "x", onclick}, "text", child) — 텍스트는 항상 textContent 로 들어감
function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "class") el.className = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

const pad = (n) => String(n).padStart(2, "0");
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parseYmd = (s) => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const fmtDate = (s) => { const d = parseYmd(s); return `${d.getMonth() + 1}월 ${d.getDate()}일 (${WEEK[d.getDay()]})`; };
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

// ---------- 상태 ----------
const APP_VERSION = '20270102163822';
const state = {
  pin: null,
  entries: [], // 서버에 저장된 전부. col = events | meals | foods
  events: [],
  days: {}, // date -> 하루 정보 (이유식, 어린이집 시간)
};

const todayStr = () => ymd(new Date());
// 매주 반복 일정: { repeat: "weekly", dow: 0~6(일~토), date: 시작일, every?: 2(격주), until?: 끝날, except?: [빠지는 날짜] }
// 반복 일정: weekly(dow 요일마다) / yearly(date 의 월·일마다, 예: 결혼기념일)
const repeatsOn = (e, date) => date >= e.date && (!e.until || date <= e.until) && !(e.except || []).includes(date)
  && (e.repeat === "weekly" ? parseYmd(date).getDay() === e.dow && Math.floor(Math.round((parseYmd(date) - parseYmd(e.date)) / 864e5) / 7) % (e.every || 1) === 0 : e.repeat === "yearly" ? date.slice(5) === e.date.slice(5) : false);
const eventsOn = (date) =>
  state.events.filter((e) => e.repeat ? repeatsOn(e, date) : e.date === date || (e.endDate && e.date <= date && date <= e.endDate))
    .sort((a, b) => (a.time || "").localeCompare(b.time || ""));

// entries → 화면에서 쓰는 events / meals / foods
function derive() {
  state.events = state.entries.filter((e) => e.col === "events");
  // 하루 정보 (id day-YYYY-MM-DD): { date, babyfood: true(시판) | false(집), babyfoodNote, daycareFrom, daycareTo, (두 번째 시간) daycareFrom2, daycareTo2, daycareNote }
  state.days = Object.fromEntries(state.entries.filter((e) => e.col === "days").map((d) => [d.date, d]));
}

// ---------- 알림 ----------
let toastTimer;
function toast(msg) {
  const t = $("#toast");
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove("show"), 2200);
}

// ---------- 잠금 (PIN 4자리) ----------
let pinInput = "";
function showLock(msg = "", err = false) {
  state.pin = null;
  pinInput = "";
  $("#lock").hidden = false;
  $("#app").hidden = true;
  $("#menu-btn").hidden = true;
  const sub = $("#lock-sub");
  sub.textContent = msg || (REMOTE ? "" : "테스트 모드 · 처음 비밀번호는 1228");
  sub.classList.toggle("err", err);
  drawDots();
}
function drawDots() {
  document.querySelectorAll("#pin-dots i").forEach((d, i) => d.classList.toggle("on", i < pinInput.length));
}
// 손가락 닿는 순간 바로 반응 (click 은 손을 뗄 때라 늦게 느껴짐)
$("#keypad").addEventListener("pointerdown", async (e) => {
  const b = e.target.closest("button[data-k]");
  if (!b || state.checking) return;
  const k = b.dataset.k;
  if (k === "del") pinInput = pinInput.slice(0, -1);
  else if (pinInput.length < 4) pinInput += k;
  drawDots();
  if (pinInput.length < 4) return;
  // 확인과 불러오기를 한 번에 (서버 왕복 1번)
  state.checking = true;
  const r = await Store.list(pinInput);
  state.checking = false;
  if (r.ok) { state.entries = (r.entries || []).filter(Boolean); derive(); return unlock(pinInput); }
  const msg = r.error === "locked" ? "5번 틀려서 5분 동안 잠겼어요"
    : r.error === "pin" ? "비밀번호가 달라요"
    : "연결하지 못했어요. 인터넷을 확인해 주세요";
  pinInput = "";
  const dots = $("#pin-dots");
  dots.classList.remove("shake"); void dots.offsetWidth; dots.classList.add("shake");
  showLock(msg, true);
});

async function unlock(pin) {
  state.pin = pin;
  ls.set("ok.pin", pin);
  $("#lock").hidden = true;
  $("#app").hidden = false;
  $("#menu-btn").hidden = false;
  banner(REMOTE ? "" : "테스트 모드: 이 기기에만 저장돼요.");
  render();
  await reload();
}
function lock() {
  ls.del("ok.pin");
  state.entries = []; derive();
  showLock();
}

// 서버에서 전부 불러오기. 바뀐 게 없으면 다시 그리지 않음
async function reload({ silent = true } = {}) {
  if (!state.pin) return;
  const r = await Store.list(state.pin);
  if (!r.ok) {
    if (r.error === "pin" || r.error === "locked") return lock();
    if (!silent) toast("불러오지 못했어요. 인터넷 연결을 확인해 주세요");
    return;
  }
  const entries = (r.entries || []).filter(Boolean);
  if (JSON.stringify(entries) === JSON.stringify(state.entries)) return;
  state.entries = entries;
  derive();
  render();
}

// 새 버전이 올라왔으면 앱을 새 버전으로 다시 불러옴 (GitHub Pages 캐시 우회)
async function checkUpdate() {
  try {
    const res = await fetch(`version.json?t=${Date.now()}`, { cache: "no-store" });
    if (!res.ok) return false;
    const { v } = await res.json();
    if (v && v !== APP_VERSION && APP_VERSION !== "0") {
      try { if (sessionStorage.getItem("ok.upd") === v) return false; sessionStorage.setItem("ok.upd", v); } catch {}
      location.replace(`${location.pathname}?v=${v}`);
      return true;
    }
  } catch {}
  return false;
}


// ---------- 메뉴 ----------
// 남은 이유식: 오늘부터 "하루 N끼"로 적힌 날들의 N을 더함 (오늘 몫 포함), 마지막 날까지
function foodLeft() {
  const today = todayStr();
  const days = state.entries.filter((e) => e.col === "days" && e.date >= today && typeof e.babyfood === "string")
    .map((e) => ({ date: e.date, n: +(e.babyfood.match(/(\d+)\s*끼/) || [])[1] || 0 })).filter((d) => d.n > 0)
    .sort((a, b) => a.date.localeCompare(b.date));
  // 오늘부터 이어진 날만 (중간에 빈 날이 있으면 거기서 끝: 그 뒤는 사 둔 게 아니라 나중 계획)
  for (let i = 1; i < days.length; i++) if (days[i].date !== ymd(addDays(parseYmd(days[i - 1].date), 1))) { days.length = i; break; }
  if (!days.length || days[0].date !== today) return null;
  const last = parseYmd(days[days.length - 1].date);
  // 마지막 날 몇 번째 끼까지: "1/22 (금) 첫 끼까지"
  const nth = ["", "첫", "두 번째", "세 번째", "네 번째", "다섯 번째"][days[days.length - 1].n] || `${days[days.length - 1].n}번째`;
  return { count: days.reduce((s, d) => s + d.n, 0), until: `${last.getMonth() + 1}/${last.getDate()} (${WEEK[last.getDay()]}) ${nth} 끼` };
}
$("#menu-btn").addEventListener("click", () => {
  const f = foodLeft();
  openSheet({
    title: "메뉴",
    intro: [h("div", { class: "menu-info" }, h("span", {}, "남은 이유식"),
      h("b", {}, f ? `${f.count}개 · ${f.until}까지` : "구매필요"))],
    fields: [],
    actions: [
      [isClockMode() ? "일정 모드로 보기" : "시계 모드로 보기", toggleMode],
      ["일정 목록", showEvents],
      ["잠그기", lock],
    ],
  });
});


// ---------- 일정 목록 (메뉴) ----------
// 따로 등록한 일정만 (공휴일 제외). 매주 반복 → 날짜 일정(오늘 이후, 날짜순). 지난 일정은 안 보여 줌
function showEvents() {
  const today = todayStr();
  const md = (s) => { const d = new Date(s + "T00:00"); return `${d.getMonth() + 1}/${d.getDate()} (${WEEK[d.getDay()]})`; };
  const weekly = state.events.filter((e) => e.repeat === "weekly" && (!e.until || e.until >= today));
  const yearly = state.events.filter((e) => e.repeat === "yearly" && (!e.until || e.until >= today));
  const once = state.events.filter((e) => !e.repeat && (e.endDate || e.date) >= today)
    .sort((a, b) => a.date.localeCompare(b.date) || (a.time || "").localeCompare(b.time || ""));
  const row = (e, when, note) => h("div", { class: "ev-list-row" }, emoji(eventIcon(e)),
    h("div", { class: "ev-list-text" }, h("b", {}, e.title), h("span", {}, when, e.time ? " " + hm(e.time) : "", note ? " · " + note : "")));
  const list = [
    ...weekly.map((e) => row(e, `${e.every === 2 ? "격주" : e.every > 2 ? e.every + "주마다" : "매주"} ${WEEK[e.dow]}요일`, e.except?.length ? `${e.except.map(md).join(", ")} 빼고` : "")),
    ...yearly.map((e) => row(e, `매년 ${+e.date.slice(5, 7)}/${+e.date.slice(8)}`)),
    ...once.map((e) => row(e, e.endDate ? `${md(e.date)} ~ ${md(e.endDate)}` : md(e.date))),
  ];
  openSheet({ title: "일정 목록", content: list.length ? list : [h("p", { class: "muted" }, "등록된 일정이 없어요")] });
}


// ---------- 시작 ----------
// 오전·오후 대신 하루 때: 새벽 0~5시, 아침 6~9시, 낮 10~16시, 저녁 17~20시, 밤 21~23시
const dayPart = (h) => h < 6 ? "새벽" : h < 10 ? "아침" : h < 17 ? "낮" : h < 21 ? "저녁" : "밤";
// 시계 모드(html.clock)는 "새벽" 같은 글씨 없이 24시간제 "07:05" (글씨를 더 크게)
const isClockMode = () => document.documentElement.classList.contains("clock");
const timeText = () => { const n = new Date();
  return isClockMode() ? `${pad(n.getHours())}:${pad(n.getMinutes())}` : `${dayPart(n.getHours())} ${n.getHours() % 12 || 12}:${pad(n.getMinutes())}`; };
// 날짜: 일정 모드 "12월 31일 목요일", 시계 모드 "12/31 목요일" (날씨와 한 줄에 들어가게)
const dateText = () => { const n = new Date();
  return isClockMode() ? `${n.getMonth() + 1}/${n.getDate()} ${WEEK[n.getDay()]}요일` : `${n.getMonth() + 1}월 ${n.getDate()}일 ${WEEK[n.getDay()]}요일`; };
// 시계는 5초마다 글씨만 바꿈. 켜둔 채로 날이 바뀌면 오늘 기준으로 다시 그림
let shownDay = todayStr();
// 시계 모드 맨 아래 줄 (일정 모드에선 카메라 버튼만):
//   어린이집 가는 날, 끝나는 시간 전까지: 오늘 어린이집만 (카메라 버튼 없음)
//   그 밖(끝난 뒤, 안 가는 날): 카메라 버튼만 (내일 어린이집은 안 보여 줌)
let lastCareOf = {}, shownCareKey = null;
function careLine(careOf = lastCareOf) {
  const n = new Date(), now = `${pad(n.getHours())}:${pad(n.getMinutes())}`;
  const t = careOf[todayStr()];
  if (t?.end && now < t.end.slice(0, 5)) return { text: t.text, cam: false };
  return { text: null, cam: true };
}
function camRow(careOf, cam) {
  const c = careLine(careOf); shownCareKey = JSON.stringify(c);
  return h("div", { class: `cam-row ${c.cam ? "" : "in-care"}` },
    c.text && h("div", { class: "now-care" }, emoji("backpack"), c.text), cam);
}
function tick() {
  const t = document.getElementById("now-time"), d = document.getElementById("now-date-text");
  if (t) t.textContent = timeText();
  if (d) d.textContent = dateText();
  clockSize(); // 낮/밤 ↔ 새벽/아침/저녁 바뀌면 글씨 크기도
  if (shownCareKey && JSON.stringify(careLine()) !== shownCareKey) render(); // 어린이집 끝나는 시간이 지나면 맨 아래 줄 바꿈
  if (todayStr() !== shownDay) {
    shownDay = todayStr();
    render();
  }
}
tick();
setInterval(tick, 5000);

function banner(msg, kind = "info") {
  const b = $("#banner");
  if (!msg) { b.hidden = true; return; }
  b.hidden = false;
  b.className = `banner ${kind}`;
  b.textContent = msg;
}

// ---------- 렌더링 ----------
// 홈 (화면은 이것 하나): 왼쪽 날짜·시계·카메라 버튼 | 오른쪽 날짜별 카드를 위아래로 넘김 (오늘이 맨 위)
const PAST_DAYS = 3, NEXT_DAYS = 30; // 지난 3일 ~ 30일 뒤
const CAM_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2.5" y="6.5" width="13" height="11" rx="2.5"/><path d="M15.5 10.5l5-3v9l-5-3z"/></svg>';
// 어린이집 시간 글씨: "9:30" 처럼 (앞의 0 뺌)
const hm = (t) => (t || "").replace(/^0(\d)/, "$1");
function renderHome() {
  const today = todayStr();
  // 넘기는 줄: 지난 3일 + 오늘 + 앞으로 30일
  const days = Array.from({ length: PAST_DAYS + 1 + NEXT_DAYS }, (_, i) => ymd(addDays(new Date(), i - PAST_DAYS)));
  // 왼쪽: 날짜, 큰 시계, 맨 아래 침실 카메라 버튼
  //   카메라 버튼: 헤이홈은 공개된 앱 주소가 없어서 아이패드 단축어 "헤이홈"(앱 열기: 헤이홈)을 실행
  const cam = h("a", { class: "cam-btn", href: "shortcuts://run-shortcut?name=" + encodeURIComponent("헤이홈") }, "침실 카메라 보기");
  cam.insertAdjacentHTML("afterbegin", CAM_SVG);
  const careOf = {}; // 날짜별 어린이집 줄 글씨와 끝나는 시간 (card() 가 채움) → 시계 모드 맨 아래 줄
  // 오른쪽: 날짜별 카드. 카드에는 세 가지만: ① 공휴일·일정 ② 어린이집 시간 ③ 이유식
  const card = (d) => {
    const dt = parseYmd(d);
    const evs = eventsOn(d);
    const holiday = HOLIDAYS[d];
    const info = state.days[d] || {};
    const off = evs.some((e) => e.type === "휴원");
    const restDay = Boolean(holiday) || dt.getDay() === 0 || dt.getDay() === 6;
    const dowCls = holiday || dt.getDay() === 0 ? "sun" : dt.getDay() === 6 ? "sat" : "";
    // ③ 이유식: 글자로 넣은 값(예: "하루 2끼") 그대로, 예전 true/false 는 시판/집 이유식, 없으면 "구매필요"
    const food = typeof info.babyfood === "string" ? info.babyfood : info.babyfood === true ? "시판" : info.babyfood === false ? "집 이유식" : null;
    // ② 어린이집: 시간이 있으면 "3시간 10:00-13:00", 없으면 메모·휴원·방학
    //    하루에 두 번 가는 날은 daycareFrom2/daycareTo2 (예: 10:00-13:00, 14:00-16:00 → "5시간"), 시간은 합쳐서
    const careHours = (() => { if (!info.daycareFrom || !info.daycareTo) return null;
      const m = (t) => +t.slice(0, 2) * 60 + +t.slice(3, 5);
      const d = m(info.daycareTo) - m(info.daycareFrom) + (info.daycareFrom2 && info.daycareTo2 ? m(info.daycareTo2) - m(info.daycareFrom2) : 0);
      return d > 0 ? `${Math.floor(d / 60) ? Math.floor(d / 60) + "시간" : ""}${d % 60 ? " " + (d % 60) + "분" : ""}`.trim() : null; })();
    const hh = (t) => t ? t.slice(0, 5) : "?"; // "10:00"
    const care = info.daycareFrom || info.daycareTo
      ? (careHours || `${hh(info.daycareFrom)}\u2060-\u2060${hh(info.daycareTo)}`)
      : info.daycareNote || (off ? (evs.some((e) => e.type === "휴원" && e.title.includes("방학")) ? "방학" : "휴원") : restDay ? "쉬는 날" : null);
    // "어린이집 3시간 10:00-13:00" 처럼 그림 + 이름 + 값 한 줄
    const row = (label, icon, value, note) => h("div", { class: "wk-row" },
      emoji(icon), h("span", { class: "wk-label" }, label),
      h("span", { class: "wk-value" }, value || "-", note && h("small", {}, " " + note)));
    // 주말·공휴일엔 어린이집 줄 없음 (시간을 넣은 날만)
    const careNote = (info.daycareFrom || info.daycareTo) ? [careHours && (info.daycareFrom2 && info.daycareTo2
        ? (hh(info.daycareTo) === hh(info.daycareFrom2) // 이어지면 한 덩어리로 "10:00-15:00"
          ? `${hh(info.daycareFrom)}\u2060-\u2060${hh(info.daycareTo2)}`
          : `${hh(info.daycareFrom)}\u2060-\u2060${hh(info.daycareTo)}, ${hh(info.daycareFrom2)}\u2060-\u2060${hh(info.daycareTo2)}`)
        : `${hh(info.daycareFrom)}\u2060-\u2060${hh(info.daycareTo)}` /* - 앞뒤로 줄 안 바뀌게 */), info.daycareNote].filter(Boolean).join(" · ") || null : null;
    const careRow = restDay && !(info.daycareFrom || info.daycareTo) ? null : row("어린이집", "backpack", care, careNote);
    if (careRow && care) careOf[d] = { text: `어린이집 ${care || "-"}${careNote ? " " + careNote : ""}`, end: info.daycareTo2 || info.daycareTo || null };
    // rest-sun(일요일·공휴일) / rest-sat: 왼쪽 날짜 칸 색
    return h("div", { class: `wk-block ${d === today ? "is-today" : d < today ? "past" : ""} ${dowCls ? "rest-" + dowCls : ""}`, "data-date": d },
      h("div", { class: "wk-head" },
        h("span", { class: "wk-dow" }, WEEK[dt.getDay()] + "요일"),
        h("span", { class: "wk-date" }, `${dt.getMonth() + 1}/${dt.getDate()}`)),
      // ① 공휴일(자동) + 일정, 한 줄씩. 순서: 엄마 오고 가는 일정 → 공휴일 → 나머지(시간순).
      //    모든 카드에 전부 (카드 높이는 내용만큼)
      //    휴원·방학은 아래 어린이집 칸에 나오니 위에는 안 보여 줌
      (() => {
        const items = [
          ...evs.filter((e) => e.type !== "휴원" && isFamily(e)).map(evItem),
          holiday && h("div", { class: "wk-ev" }, emoji(holidayIcon(holiday)), h("span", { class: "wk-ev-text" }, holiday)),
          ...evs.filter((e) => e.type !== "휴원" && !isFamily(e)).map(evItem),
        ].filter(Boolean);
        return items;
      })(),
      h("div", { class: "wk-rows" },
        careRow,
        // 이유식은 평소(하루 2끼)면 안 보여 줌. 다른 날(예: 하루 3끼)이나 메모가 있을 때만
        ((food && food !== "하루 2끼") || info.babyfoodNote) && row("이유식", "rice-bowl", food, info.babyfoodNote)));
  };
  const blocks = days.map(card);
  lastCareOf = careOf;
  const topArea = h("div", { class: "now" },
    h("div", { class: "now-clock", id: "now-clock" }, // 당겨서 새로고침할 때 이 부분만 내려옴
      h("div", { class: "now-date", id: "now-date" }, h("span", { id: "now-date-text" }, dateText()), weatherEl()),
      h("div", { class: "now-time", id: "now-time" }, timeText())),
    camRow(careOf, cam));
  const touched = (e) => { e.currentTarget.dataset.touched = "1"; }; // 손으로 넘길 때만 "5초 뒤 오늘로" 타이머
  return h("div", { class: "week" }, topArea,
    h("div", { class: "strip-wrap" }, h("div", { class: "strip", id: "strip", onscroll: stripScrolled, onpointerdown: touched, ontouchstart: touched }, blocks)));
}


// ---------- 아래로 당겼다 놓으면 새로고침 ----------
// 시계 쪽 화면을 아래로 당기면 날짜·시계·카드가 내려오고 그 위에 동그라미가 나오고, 충분히 당긴 뒤 놓으면 새로고침
const PULL_MAX = 110, PULL_GO = 70, PULL_MOVE = 0.8; // 당긴 만큼 화면·아이콘이 내려가는 비율
let pull = null;
async function refreshAll() {
  if (await checkUpdate()) return;
  await reload({ silent: false });
}
document.addEventListener("touchstart", (e) => {
  if ($("#app").hidden || sheet.open || e.touches.length !== 1) { pull = null; return; }
  // 카드 줄은 위아래로 넘겨야 하니 새로고침은 카드 밖(시계 쪽)을 당길 때만
  if (e.target.closest?.(".strip-wrap")) { pull = null; return; }
  pull = { y: e.touches[0].clientY, x: e.touches[0].clientX, d: 0 };
}, { passive: true });
// 당길 때 내려오는 것: 날짜·시계, 카드 줄 (카메라 버튼은 그대로)
// 일정 모드: 날짜·시계·카드만 (카메라 버튼은 그대로) / 시계 모드: 화면 전체(아래 줄까지)
const pulled = () => [...document.querySelectorAll(isClockMode() ? "#now-clock, .cam-row" : "#now-clock, .strip-wrap")];
document.addEventListener("touchmove", (e) => {
  if (!pull) return;
  const dy = e.touches[0].clientY - pull.y, dx = e.touches[0].clientX - pull.x;
  if (pull.d === 0 && (dy <= 0 || Math.abs(dx) > Math.abs(dy))) { pull = null; return; }
  pull.d = Math.min(PULL_MAX, dy * 0.5);
  const ptr = $("#ptr");
  pulled().forEach((el) => { el.classList.add("pulling"); el.style.transform = `translateY(${pull.d * PULL_MOVE}px)`; }); // 날짜·시계·카드와 아이콘이 같이 내려가서 안 겹침
  ptr.style.opacity = String(Math.min(1, pull.d / PULL_GO));
  ptr.style.transform = `translateY(${pull.d * PULL_MOVE - 48}px)`;
  ptr.firstElementChild.style.transform = `rotate(${pull.d * 4}deg)`;
  ptr.classList.toggle("ready", pull.d >= PULL_GO);
  if (e.cancelable) e.preventDefault();
}, { passive: false });
document.addEventListener("touchend", async () => {
  if (!pull) return;
  const go = pull.d >= PULL_GO;
  pull = null;
  const ptr = $("#ptr");
  pulled().forEach((el) => el.classList.remove("pulling"));
  if (!go) { pulled().forEach((el) => { el.style.transform = ""; }); ptr.style.opacity = "0"; ptr.style.transform = ""; return; }
  // 새로고침하는 동안: 화면은 조금 내려간 채로, 그 위 빈자리에서 아이콘이 돎
  pulled().forEach((el) => { el.style.transform = `translateY(${PULL_GO * PULL_MOVE}px)`; });
  ptr.style.transform = `translateY(${PULL_GO * PULL_MOVE - 48}px)`;
  ptr.classList.add("spin");
  await refreshAll();
  pulled().forEach((el) => { el.style.transform = ""; }); // 다시 그렸으면 새 요소라 다시 찾음
  ptr.classList.remove("spin", "ready");
  ptr.style.opacity = "0"; ptr.style.transform = "";
  ptr.firstElementChild.style.transform = "";
});

// ---------- 카드 줄: 손으로 넘긴 뒤 5초 가만히 있으면 오늘 카드가 맨 위로 ----------
let lastTouch = 0, backToToday, touchedOff;
function stripScrolled() {
  const st = $("#strip"); if (!st?.dataset.touched) return; // 손으로 밀 때만 (자동으로 돌아가는 스크롤은 무시)
  clearTimeout(touchedOff);
  touchedOff = setTimeout(() => { delete st.dataset.touched; }, 900);
  lastTouch = Date.now();
  clearTimeout(backToToday);
  backToToday = setTimeout(goBackToToday, 5000);
}
// 오늘 카드가 맨 위에 오는 스크롤 위치
function todayTop(st) {
  const first = [...st.children].find((c) => c.dataset.date >= todayStr());
  return first ? first.offsetTop - st.offsetTop : null;
}
// 오늘 카드를 맨 위로 부드럽게. 아이패드 사파리는 "칸 맞춤 스크롤"(scroll-snap) 중엔 부드러운 이동이 씹히는 일이 있어서 잠깐 끄고 움직임
function goBackToToday() {
  const st = $("#strip"), top = st && todayTop(st); if (top == null || Math.abs(st.scrollTop - top) < 2) return;
  st.style.scrollSnapType = "none";
  st.scrollTo({ top, behavior: "smooth" });
  setTimeout(() => { st.scrollTo({ top }); st.style.scrollSnapType = ""; }, 700);
}
// 안전장치: 손 뗀 지 5초 넘었는데 오늘이 맨 위가 아니면 (5초마다 확인) 돌려놓음
setInterval(() => { if (Date.now() - lastTouch > 5000 && !document.hidden && !sheet.open) goBackToToday(); }, 5000);
document.addEventListener("touchstart", () => { lastTouch = Date.now(); }, { passive: true });
document.addEventListener("touchmove", () => { lastTouch = Date.now(); }, { passive: true });

let stripDay = null; // 카드 줄 위치를 맞춘 날 (날이 바뀌면 다시 오늘로)
function render() {
  if ($("#app").hidden) return;
  const old = $("#strip");
  const keep = old && stripDay === todayStr() ? old.scrollTop : null; // 30초마다 다시 그려도 보던 위치 그대로
  $("#home").replaceChildren(renderHome());
  const st = $("#strip");
  if (keep != null) st.scrollTop = keep;
  else { const top = todayTop(st); if (top != null) st.scrollTop = top; stripDay = todayStr(); }
  clockSize();
}
// 시계 글씨 크기는 세 단계 (사용자 지정). 단계마다 그 안에서 가장 긴 글씨가 꽉 차는 크기
//   큰: 낮 1~4시, 밤 9시 (한 글자 + 한 자리) / 중간: 낮 10~12시, 밤 10~11시 / 작은: 새벽·아침·저녁 (두 글자)
//   쓸 수 있는 너비: 카드 줄에서 36px 떨어질 때까지. 높이는 남아서 너비만 따짐. 최대 160
//   시계 모드(html.clock, 카드 없음): 24시간제 한 가지 크기. 가장 넓은 "00:00"~"23:59"가 화면 양옆 24씩만 남기고 꽉, 높이도 넘지 않게
//   글씨 너비는 기기 글꼴로 그 자리에서 재므로 아이패드 글꼴 기준으로 맞춰짐
const clockTier = (hr) => dayPart(hr).length === 2 ? 2 : hr % 12 >= 10 || hr % 12 === 0 ? 1 : 0;
let clockSizes = null, clockAvail = null;
function clockSize() {
  const t = $("#now-time"), strip = document.querySelector(".strip-wrap"), box = t?.parentElement?.parentElement; if (!t || !strip) return;
  const big = isClockMode();
  const avail = big ? window.innerWidth - 48 /* 화면 양옆 24씩만 남기고 */ : strip.getBoundingClientRect().left - 36 - t.getBoundingClientRect().left;
  // 시계 모드는 높이로 줄이지 않음 (고정 크기 CLOCK_BIG, 화면 너비에 안 들어가는 기기에서만 줄임)
  const cap = big ? CLOCK_BIG : 160;
  if (!clockSizes || clockAvail !== avail + "/" + cap) {
    clockAvail = avail + "/" + cap;
    const pr = h("span", { style: `position:absolute;visibility:hidden;white-space:nowrap;font-size:100px;font-weight:${getComputedStyle(t).fontWeight};letter-spacing:${getComputedStyle(t).letterSpacing}` });
    document.body.append(pr);
    const widest = [0, 0, 0];
    for (let hr = 0; hr < 24; hr++) for (let m = 0; m < 60; m++) {
      pr.textContent = big ? `${pad(hr)}:${pad(m)}` : `${dayPart(hr)} ${hr % 12 || 12}:${pad(m)}`;
      const tier = big ? 0 : clockTier(hr);
      widest[tier] = Math.max(widest[tier], pr.getBoundingClientRect().width);
    }
    pr.remove();
    clockSizes = widest.map((w) => Math.min(cap, Math.floor(100 * avail / w * 0.99)));
  }
  const fs = clockSizes[big ? 0 : clockTier(new Date().getHours())] + "px";
  if (t.style.fontSize !== fs) t.style.fontSize = fs;
  clockGaps();
}
// 시계 모드 간격: 날짜·날씨 글씨 아래 ↔ 시계 숫자 위 = 시계 숫자 아래 ↔ 아래 줄(어린이집/카메라 버튼) 위 = CLOCK_GAP
//   글씨 상자가 아니라 실제 글씨 모양(잉크) 기준으로 재서 margin 으로 맞춤 (기기 글꼴로 재므로 아이패드에서도 맞음)
const CLOCK_BIG = 360, CLOCK_GAP = 64;
let inkCtx = null;
function ink(el) { // el 안 글씨(보이는 글자들)의 실제 위·아래 (화면 좌표)
  inkCtx ||= document.createElement("canvas").getContext("2d");
  let top = Infinity, bottom = -Infinity;
  const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  for (let n; (n = walk.nextNode());) {
    if (!n.textContent.trim()) continue;
    const r = document.createRange(); r.selectNodeContents(n); const box = r.getClientRects()[0]; if (!box) continue; // 숨긴 글씨는 건너뜀
    const cs = getComputedStyle(n.parentElement);
    inkCtx.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    const m = inkCtx.measureText(n.textContent), base = box.top + m.fontBoundingBoxAscent; // 글씨 상자 위 + 글꼴 ascent = 기준선
    top = Math.min(top, base - m.actualBoundingBoxAscent); bottom = Math.max(bottom, base + m.actualBoundingBoxDescent);
  }
  for (const img of el.querySelectorAll("img")) { // 그림(날씨·가방): 그림 칸 안 여백 약 6% 빼고
    const r = img.getBoundingClientRect(); if (!r.height) continue;
    top = Math.min(top, r.top + r.height * 0.06); bottom = Math.max(bottom, r.bottom - r.height * 0.06);
  }
  return top < Infinity ? { top, bottom } : null;
}
function clockGaps() {
  const t = $("#now-time"), row = document.querySelector(".cam-row"); if (!t || !row) return;
  if (!isClockMode()) { t.style.marginTop = row.style.marginTop = ""; return; }
  t.style.marginTop = row.style.marginTop = "0px";
  const careEl = row.querySelector(".now-care"); // 어린이집 줄이 화면보다 길면 글씨를 줄여서 한 줄에
  if (careEl) { careEl.style.fontSize = ""; const maxW = window.innerWidth - 48;
    if (careEl.scrollWidth > maxW) careEl.style.fontSize = Math.floor(parseFloat(getComputedStyle(careEl).fontSize) * maxW / careEl.scrollWidth) + "px"; }
  const ti = ink(t); if (!ti) return;
  const dateBottom = ink($("#now-date"))?.bottom ?? t.getBoundingClientRect().top;
  const care = row.querySelector(".now-care"), btn = row.querySelector(".cam-btn");
  const tops = [care && ink(care)?.top, btn && getComputedStyle(btn).display !== "none" && btn.getBoundingClientRect().top].filter((v) => typeof v === "number");
  const rowTop = tops.length ? Math.min(...tops) : ti.bottom + CLOCK_GAP;
  t.style.marginTop = Math.round(CLOCK_GAP - (ti.top - dateBottom)) + "px";
  row.style.marginTop = Math.round(CLOCK_GAP - (rowTop - ti.bottom)) + "px";
}
document.fonts?.ready.then(() => { clockSizes = null; clockSize(); });

// ---------- 날씨: 울산 범서읍 (Open-Meteo, 무료·키 없음). 그림 + "현재 3° 최저 -2° 최고 8°" ----------
const WEATHER_URL = "https://api.open-meteo.com/v1/forecast?latitude=35.567&longitude=129.245"
  + "&current=temperature_2m,weather_code,is_day&daily=temperature_2m_max,temperature_2m_min&timezone=Asia%2FSeoul&forecast_days=1";
// 날씨 코드(WMO) → 그림. 밤에 맑음은 달
const weatherIcon = (code, day) => code <= 1 ? (day ? (code ? "sun-behind-small-cloud" : "sun") : "crescent-moon")
  : code === 2 ? (day ? "sun-behind-cloud" : "cloud") : code === 3 ? "cloud" : code <= 48 ? "fog"
  : (code >= 71 && code <= 77) || code === 85 || code === 86 ? "cloud-with-snow" : code >= 95 ? "cloud-with-lightning-and-rain" : "cloud-with-rain";
let weather = ls.get("ok.weather"); // 마지막으로 받은 날씨 (인터넷이 잠깐 끊겨도 보이게)
function weatherEl() {
  const w = weather; if (!w) return h("span", { class: "weather", id: "weather" });
  const deg = (v) => `${Math.round(v)}°`;
  return h("span", { class: "weather", id: "weather" },
    h("img", { class: "weather-icon", src: `emoji/${weatherIcon(w.code, w.day)}.svg`, alt: "" }),
    h("span", {}, `현재 ${deg(w.temp)}`),
    // 일정 화면: "최저 -2° 최고 8°" / 시계 모드: "-2° / 8°" (글자 없이)
    h("span", { class: "weather-range" }, h("span", { class: "wl" }, "최저 "), deg(w.min), h("span", { class: "wl" }, " 최고 "), h("span", { class: "ws" }, " / "), deg(w.max)));
}
async function loadWeather() {
  try {
    const r = await fetch(WEATHER_URL); if (!r.ok) return;
    const j = await r.json();
    weather = { temp: j.current.temperature_2m, code: j.current.weather_code, day: j.current.is_day === 1,
      min: j.daily.temperature_2m_min[0], max: j.daily.temperature_2m_max[0], at: Date.now() };
    ls.set("ok.weather", weather);
    $("#weather")?.replaceWith(weatherEl());
  } catch {}
}
loadWeather();
setInterval(() => { if (!document.hidden) loadWeather(); }, 30 * 60000); // 30분마다
document.addEventListener("visibilitychange", () => { if (!document.hidden && (!weather || Date.now() - weather.at > 10 * 60000)) loadWeather(); });

// ---------- 화면 모드 (☰ 메뉴): 일정 모드 ↔ 시계 모드(html.clock, 카드 없이 가운데 큰 시계) ----------
// index.html 맨 위 스크립트가 그리기 전에 저장한 모드(localStorage ok.mode)를 붙여 둠
function toggleMode() {
  const clock = !isClockMode();
  try { localStorage.setItem("ok.mode", clock ? "clock" : "list"); } catch {}
  const go = () => {
    document.documentElement.classList.toggle("clock", clock);
    $("#now-time").textContent = timeText(); $("#now-date-text").textContent = dateText();
    clockSize();
    const st = $("#strip"), top = st && todayTop(st); if (!clock && top != null) st.scrollTop = top; // 일정 모드로 오면 오늘이 맨 위
  };
  if (document.startViewTransition) document.startViewTransition(go); else go();
}

// ---------- 다크모드: 저녁 6시 ~ 아침 7시는 자동으로 다크, 그 밖엔 밝게 ----------
// 오른쪽 위 달/해 버튼으로 바꾸면 다음 바뀌는 때(아침 7시 또는 저녁 6시)까지만 그대로, 그 뒤엔 다시 자동
const DARK_FROM = 18, DARK_TO = 7;
const autoDark = (d = new Date()) => d.getHours() >= DARK_FROM || d.getHours() < DARK_TO;
// 지금 다음으로 오는 7시 또는 18시
function nextSwitch() {
  const d = new Date(), at = (day, hr) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + day, hr).getTime();
  return [at(0, DARK_TO), at(0, DARK_FROM), at(1, DARK_TO)].find((t) => t > d.getTime());
}
const themeOverride = () => { try { const o = JSON.parse(localStorage.getItem("ok.themeOverride")); return o && o.until > Date.now() ? o : null; } catch { return null; } };
const wantDark = () => themeOverride()?.dark ?? autoDark();
function applyTheme(dark) {
  document.documentElement.classList.toggle("dark", dark);
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", dark ? "#111114" : "#f2f4f6");
}
// 부드럽게 바꾸기: 화면 전체를 겹쳐서 서서히 (지원 안 하는 브라우저는 색만 천천히)
function switchTheme(dark) {
  if (document.documentElement.classList.contains("dark") === dark) return;
  if (document.startViewTransition) { document.startViewTransition(() => applyTheme(dark)); return; }
  const root = document.documentElement;
  root.classList.add("theme-anim"); applyTheme(dark);
  setTimeout(() => root.classList.remove("theme-anim"), 500);
}
applyTheme(wantDark());
try { localStorage.removeItem("ok.theme"); } catch {} // 예전 방식(계속 고정) 저장값은 안 씀
$("#theme-btn").addEventListener("click", () => {
  const dark = !document.documentElement.classList.contains("dark");
  try { localStorage.setItem("ok.themeOverride", JSON.stringify({ dark, until: nextSwitch() })); } catch {}
  switchTheme(dark);
});
// 켜둔 채로 7시·18시가 지나면 자동으로 바뀜 (30초마다 확인)
setInterval(() => { if (!document.hidden) switchTheme(wantDark()); }, 30000);
document.addEventListener("visibilitychange", () => { if (!document.hidden) switchTheme(wantDark()); });

// ---------- 편집 시트 ----------
const sheet = $("#sheet");
let sheetHandlers = {};

function openSheet({ title, fields = [], onSave, onDelete, actions, content = [], intro = [] }) {
  $("#sheet-title").textContent = title;
  const body = $("#sheet-body");
  const menu = (actions || []).map(([label, fn]) =>
    h("button", { type: "button", class: "menu-row", onclick: () => { sheet.close(); fn(); } }, label));
  body.replaceChildren(...intro, ...menu, ...content, ...fields.map((f) => {
    let input;
    if (f.type === "select") {
      input = h("select", { name: f.name }, f.options.map((o) => h("option", { value: o, selected: o === f.value }, o)));
    } else if (f.type === "textarea") {
      input = h("textarea", { name: f.name, rows: f.rows || 3, placeholder: f.placeholder || "" });
      input.value = f.value || "";
    } else {
      input = h("input", { name: f.name, type: f.type || "text", placeholder: f.placeholder || "", required: f.required,
        inputmode: f.inputmode, pattern: f.pattern, maxlength: f.maxlength, autocomplete: f.type === "password" ? "off" : null });
      input.value = f.value || "";
    }
    return h("label", { class: "field" }, h("span", {}, f.label), input, f.help && h("small", { class: "muted" }, f.help));
  }));
  $("#sheet-delete").hidden = !onDelete;
  $("#sheet-save").hidden = !onSave;
  $("#sheet-cancel").textContent = onSave ? "취소" : "닫기";
  sheetHandlers = { onSave, onDelete };
  sheet.showModal();
  const firstEmpty = body.querySelector("input:not([type=date]), textarea");
  if (firstEmpty && !firstEmpty.value) firstEmpty.focus();
}

$("#sheet-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const values = Object.fromEntries(new FormData(e.target).entries());
  for (const k of Object.keys(values)) values[k] = values[k].trim();
  if (sheetHandlers.onSave?.(values) === false) return;
  sheet.close();
});
$("#sheet-cancel").addEventListener("click", () => sheet.close());
$("#sheet-delete").addEventListener("click", () => {
  if (!confirm("삭제할까요?")) return;
  sheetHandlers.onDelete?.();
  sheet.close();
});

(async () => {
  if (await checkUpdate()) return;
  const saved = ls.get("ok.pin");
  if (saved) unlock(saved); else showLock();
  // 가족이 입력한 내용: 30초마다, 그리고 앱을 다시 열 때 불러옴
  // 켜둔 채로 30초마다: 새 버전(화면 바뀜)이 올라왔으면 새로 불러오고, 아니면 가족이 넣은 내용만 불러옴
  setInterval(() => { if (!document.hidden) checkUpdate().then((moved) => { if (!moved) reload(); }); }, 30000);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) { checkUpdate().then((moved) => { if (!moved) reload(); }); }
  });
})();
