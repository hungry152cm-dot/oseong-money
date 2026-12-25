import { HOLIDAYS } from "./holidays.js?v=20261225135355";
import { Store, REMOTE, ls } from "./store.js?v=20261225135355";

// ---------- 공통 도우미 ----------
const $ = (sel) => document.querySelector(sel);
const WEEK = ["일", "월", "화", "수", "목", "금", "토"];
// 그림: 가계부와 같은 Fluent Emoji Flat(납작한 그림) 파일 emoji/<이름>.svg. 일정에 icon 값을 주면 그걸 씀
const EVENT_TYPES = {
  행사: { icon: "party-popper", cls: "t-event" },
  준비물: { icon: "backpack", cls: "t-bring" },
  휴원: { icon: "house", cls: "t-off" },
  병원: { icon: "syringe", cls: "t-health" },
  기타: { icon: "spiral-notepad", cls: "t-etc" },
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
const evItem = (e) => h("div", { class: `wk-ev ${(EVENT_TYPES[e.type] || EVENT_TYPES["기타"]).cls}` },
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
const startOfWeek = (d) => { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; };
const fmtDate = (s) => { const d = parseYmd(s); return `${d.getMonth() + 1}월 ${d.getDate()}일 (${WEEK[d.getDay()]})`; };
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

// ---------- 상태 ----------
const APP_VERSION = '20261225135355';
const state = {
  pin: null,
  entries: [], // 서버에 저장된 전부. col = events | meals | foods
  events: [],
  days: {}, // date -> 하루 정보 (이유식, 어린이집 시간)
};

const todayStr = () => ymd(new Date());
// 매주 반복 일정: { repeat: "weekly", dow: 0~6(일~토), date: 시작일, until?: 끝날, except?: [빠지는 날짜] }
// 반복 일정: weekly(dow 요일마다) / yearly(date 의 월·일마다, 예: 결혼기념일)
const repeatsOn = (e, date) => date >= e.date && (!e.until || date <= e.until) && !(e.except || []).includes(date)
  && (e.repeat === "weekly" ? parseYmd(date).getDay() === e.dow : e.repeat === "yearly" ? date.slice(5) === e.date.slice(5) : false);
const eventsOn = (date) =>
  state.events.filter((e) => e.repeat ? repeatsOn(e, date) : e.date === date || (e.endDate && e.date <= date && date <= e.endDate))
    .sort((a, b) => (a.time || "").localeCompare(b.time || ""));

// entries → 화면에서 쓰는 events / meals / foods
function derive() {
  state.events = state.entries.filter((e) => e.col === "events");
  // 하루 정보 (id day-YYYY-MM-DD): { date, babyfood: true(시판) | false(집), babyfoodNote, daycareFrom, daycareTo, daycareNote }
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
  if (!days.length) return null;
  const last = parseYmd(days[days.length - 1].date);
  return { count: days.reduce((s, d) => s + d.n, 0), until: `${last.getMonth() + 1}/${last.getDate()} (${WEEK[last.getDay()]})` };
}
$("#menu-btn").addEventListener("click", () => {
  const f = foodLeft();
  openSheet({
    title: "메뉴",
    intro: [h("div", { class: "menu-info" }, h("span", {}, "남은 이유식"),
      h("b", {}, f ? `${f.count}개 · ${f.until}까지` : "구매필요"))],
    fields: [],
    actions: [
      ["새로고침", async () => { toast("불러오는 중이에요"); if (await checkUpdate()) return; await reload({ silent: false }); toast("최신 내용으로 바꿨어요"); }],
      ["일정 목록", showEvents],
      ["잠그기", lock],
      ["가계부", () => { location.href = "../"; }],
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
    ...weekly.map((e) => row(e, `매주 ${WEEK[e.dow]}요일`, e.except?.length ? `${e.except.map(md).join(", ")} 빼고` : "")),
    ...yearly.map((e) => row(e, `매년 ${+e.date.slice(5, 7)}/${+e.date.slice(8)}`)),
    ...once.map((e) => row(e, e.endDate ? `${md(e.date)} ~ ${md(e.endDate)}` : md(e.date))),
  ];
  openSheet({ title: "일정 목록", content: list.length ? list : [h("p", { class: "muted" }, "등록된 일정이 없어요")] });
}


// ---------- 시작 ----------
// 오전·오후 대신 하루 때: 새벽 0~5시, 아침 6~9시, 낮 10~16시, 저녁 17~20시, 밤 21~23시
const dayPart = (h) => h < 6 ? "새벽" : h < 10 ? "아침" : h < 17 ? "낮" : h < 21 ? "저녁" : "밤";
const timeText = () => { const n = new Date(); return `${dayPart(n.getHours())} ${n.getHours() % 12 || 12}:${pad(n.getMinutes())}`; }; // 세로 배치는 "저녁" 다음 줄에 시간
const dateText = () => { const n = new Date(); return `${n.getMonth() + 1}월 ${n.getDate()}일 ${WEEK[n.getDay()]}요일`; };
// 시계는 5초마다 글씨만 바꿈. 켜둔 채로 날이 바뀌면 오늘 기준으로 다시 그림
let shownDay = todayStr();
function tick() {
  const t = document.getElementById("now-time"), d = document.getElementById("now-date");
  if (t) t.textContent = timeText();
  if (d) d.textContent = dateText();
  fitClock(); // 낮/밤 ↔ 새벽/아침/저녁 바뀌면 글씨 크기도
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
// 홈: 2행 × 5열 흰 블록. 열 = 오늘부터 5일, 윗줄 = 일정, 아랫줄 = 식단 (화면은 이것 하나)
const RANGE_DAYS = 7; // 지난 주 같은 요일 ~ 다음 주 같은 요일 (오늘 ±7일)
// 월요일 시작 주 번호 차이: -1 지난 주, 0 이번 주, 1 다음 주
const weekDiff = (d) => Math.round((startOfWeek(parseYmd(d)) - startOfWeek(new Date())) / (7 * 864e5));
// 어린이집 시간 글씨: "9:30" 처럼 (앞의 0 뺌)
const hm = (t) => (t || "").replace(/^0(\d)/, "$1");
function renderHome() {
  const today = todayStr();
  // 넘기는 줄: 지난 7일 + 오늘 + 다음 7일 (모두 같은 크기)
  const days = Array.from({ length: RANGE_DAYS * 2 + 1 }, (_, i) => ymd(addDays(new Date(), i - RANGE_DAYS)));
  // 오른쪽 위: 날짜·요일, 그 아래 현재 시간 (블록 없이 큰 글씨)
  const topArea = h("div", { class: "now" },
    h("div", { class: "now-date", id: "now-date" }, dateText()),
    h("div", { class: "now-time", id: "now-time" }, timeText()));
  // 아랫줄: 날짜별 블록. 카드에는 세 가지만: ① 공휴일·일정 ② 시판 이유식 여부 ③ 어린이집 시간
  const card = (d) => {
    const dt = parseYmd(d);
    const evs = eventsOn(d);
    const holiday = HOLIDAYS[d];
    const info = state.days[d] || {};
    const off = evs.some((e) => e.type === "휴원");
    const restDay = Boolean(holiday) || dt.getDay() === 0 || dt.getDay() === 6;
    const dowCls = holiday || dt.getDay() === 0 ? "sun" : dt.getDay() === 6 ? "sat" : "";
    // ② 시판 이유식: true = 시판, false = 집 이유식, 없으면 —
    // 글자로 넣은 값(예: "하루 2끼") 그대로, 예전 true/false 는 시판/집 이유식, 없으면 "구매필요"
    const food = typeof info.babyfood === "string" ? info.babyfood : info.babyfood === true ? "시판" : info.babyfood === false ? "집 이유식" : "구매필요";
    // ③ 어린이집: 시간이 있으면 시간, 없으면 휴원·쉬는 날·—
    // 어린이집 시간: "10:00~13:00" + 옆에 작게 "3시간"
    const careHours = (() => { if (!info.daycareFrom || !info.daycareTo) return null;
      const m = (t) => +t.slice(0, 2) * 60 + +t.slice(3, 5), d = m(info.daycareTo) - m(info.daycareFrom);
      return d > 0 ? `${Math.floor(d / 60) ? Math.floor(d / 60) + "시간" : ""}${d % 60 ? " " + (d % 60) + "분" : ""}`.trim() : null; })();
    // "어린이집 3시간 10:00-13:00"
    const hh = (t) => t ? t.slice(0, 5) : "?"; // "10:00"
    const care = info.daycareFrom || info.daycareTo
      ? (careHours || `${hh(info.daycareFrom)}\u2060-\u2060${hh(info.daycareTo)}`)
      : info.daycareNote || (off ? (evs.some((e) => e.type === "휴원" && e.title.includes("방학")) ? "방학" : "휴원") : restDay ? "쉬는 날" : null);
    const row = (label, value, note, icon) => h("div", { class: "wk-row" },
      h("img", { class: "wk-ev-icon wk-row-icon", src: `emoji/${label === "어린이집" ? "backpack" : "cooked-rice"}.svg`, alt: "" }), // 세로 배치에서만 보임
      h("span", { class: "wk-label" }, label),
      h("span", { class: `wk-value ${value ? "" : "empty"}` }, icon && h("img", { class: "wk-value-icon", src: `emoji/${icon}.svg`, alt: "" }), value || "-", note && h("small", {}, " " + note)));
    // 방학이면 어린이집 칸 앞에 그림 (겨울 눈사람, 그 외 바닷가)
    const careIcon = null; // 방학 그림은 안 씀 (사용자 요청)
    const block = h("div", { class: `wk-block ${d === today ? "is-today" : d < today ? "past" : ""} ${dowCls ? "rest-" + dowCls : ""}`, "data-date": d }, // rest-sun(일요일·공휴일)/rest-sat: 살짝 다른 바탕
      h("div", { class: `wk-head ${dowCls}` },
        h("span", { class: "wk-dow" }, WEEK[dt.getDay()] + "요일"), // 모든 카드 "수요일"
        h("span", { class: "wk-date" }, `${dt.getMonth() + 1}/${dt.getDate()}`),
        /* 오늘·지난 주·다음 주 칩 없음 (사용자 요청) */),
      // ① 공휴일(자동) + 일정, 한 줄씩. 순서: 엄마 오고 가는 일정 → 공휴일 → 나머지(시간순).
      //    다른 날 카드는 맨 위 하나만 + 오른쪽에 "+N", 오늘 카드는 들어가는 만큼 다 (넘치면 fitCards 가 줄이고 +N)
      //    휴원·방학은 아래 어린이집 칸에 나오니 위에는 안 보여 줌
      (() => {
        const items = [
          ...evs.filter((e) => e.type !== "휴원" && isFamily(e)).map(evItem),
          holiday && h("div", { class: "wk-ev t-holiday" }, emoji(holidayIcon(holiday)), h("span", { class: "wk-ev-text" }, holiday)),
          ...evs.filter((e) => e.type !== "휴원" && !isFamily(e)).map(evItem),
        ].filter(Boolean);
        if (d === today || items.length <= 1) return items;
        items[0].append(h("span", { class: "wk-more" }, `+${items.length - 1}`));
        return items[0];
      })(),
      h("div", { class: "wk-rows" },
        restDay && !(info.daycareFrom || info.daycareTo) ? null /* 주말·공휴일엔 어린이집 줄 없음 */ : row("어린이집", care, (info.daycareFrom || info.daycareTo) ? [careHours && `${hh(info.daycareFrom)}\u2060-\u2060${hh(info.daycareTo)}` /* - 앞뒤로 줄 안 바뀌게 */, info.daycareNote].filter(Boolean).join(" · ") || null : null, careIcon),
        row("이유식", food, info.babyfoodNote)));
    return block;
  };
  const dayBlocks = days.map(card);
  // 오른쪽 아래: 좌우로 넘기는 카드 줄 (2장 + 양옆 조금, CSS .strip)
  // 양옆에 더 있으면 그쪽 끝이 흐려짐. 밀고 있는 동안엔 화살표도 보임
  // 화살표는 버튼이 아니고, 손으로 밀고 있을 때만 잠깐 보이는 표시
  const arrow = (dir) => { const b = h("span", { class: `strip-arrow ${dir}`, "aria-hidden": "true" }); b.innerHTML = CHEV_SVG; return b; };
  // 왼쪽: 오늘 큰 카드 (위아래 두 줄 높이)
  return h("div", { class: "week" }, topArea,
    h("div", { class: "strip-wrap", id: "strip-wrap" }, h("div", { class: "strip", id: "strip", onscroll: stripScrolled, onpointerdown: (e) => { e.currentTarget.parentElement.dataset.touched = "1"; }, ontouchstart: (e) => { e.currentTarget.parentElement.dataset.touched = "1"; } }, dayBlocks), arrow("left"), arrow("right")));
}


// ---------- 아래로 당겼다 놓으면 새로고침 ----------
// 블록 안 내용을 위로 다 올린 상태에서 화면을 아래로 당기면 동그라미가 내려오고, 충분히 당긴 뒤 놓으면 새로고침
const PULL_MAX = 110, PULL_GO = 70, PULL_MOVE = 0.8; // 당긴 만큼 화면·아이콘이 내려가는 비율
let pull = null;
async function refreshAll() {
  if (await checkUpdate()) return;
  await reload({ silent: false });
}
document.addEventListener("touchstart", (e) => {
  if ($("#app").hidden || sheet.open || e.touches.length !== 1) { pull = null; return; }
  // 세로 배치: 카드 줄은 위아래로 넘겨야 하니 새로고침은 카드 밖(시계 쪽)을 당길 때만
  if (isVert() && e.target.closest?.(".strip-wrap")) { pull = null; return; }
  pull = { y: e.touches[0].clientY, x: e.touches[0].clientX, d: 0 };
}, { passive: true });
document.addEventListener("touchmove", (e) => {
  if (!pull) return;
  const dy = e.touches[0].clientY - pull.y, dx = e.touches[0].clientX - pull.x;
  if (pull.d === 0 && (dy <= 0 || Math.abs(dx) > Math.abs(dy))) { pull = null; return; }
  pull.d = Math.min(PULL_MAX, dy * 0.5);
  const ptr = $("#ptr"), home = $("#home");
  home.classList.add("pulling");
  home.style.transform = `translateY(${pull.d * PULL_MOVE}px)`; // 화면과 아이콘이 같이 내려가서 안 겹침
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
  const ptr = $("#ptr"), home = $("#home");
  home.classList.remove("pulling");
  if (!go) { home.style.transform = ""; ptr.style.opacity = "0"; ptr.style.transform = ""; return; }
  // 새로고침하는 동안: 화면은 조금 내려간 채로, 그 위 빈자리에서 아이콘이 돎
  home.style.transform = `translateY(${PULL_GO * PULL_MOVE}px)`;
  ptr.style.transform = `translateY(${PULL_GO * PULL_MOVE - 48}px)`;
  ptr.classList.add("spin");
  await refreshAll();
  home.style.transform = "";
  ptr.classList.remove("spin", "ready");
  ptr.style.opacity = "0"; ptr.style.transform = "";
  ptr.firstElementChild.style.transform = "";
});

const CHEV_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7"/></svg>';
// 카드 줄 양 끝에 더 있는지 표시
function stripEdges() {
  const st = $("#strip"), w = $("#strip-wrap");
  if (!st || !w) return;
  w.classList.toggle("more-left", st.scrollLeft > 4);
  w.classList.toggle("more-right", st.scrollLeft + st.clientWidth < st.scrollWidth - 4);
}
let scrollHide = null;
function stripScrolled() {
  stripEdges();
  const w = $("#strip-wrap"); if (!w || !w.dataset.touched) return; // 손으로 밀 때만
  w.classList.add("scrolling");
  clearTimeout(scrollHide);
  scrollHide = setTimeout(() => { w.classList.remove("scrolling"); delete w.dataset.touched; }, 900);
  // 손으로 넘긴 뒤 5초 동안 가만히 있으면 오늘 카드가 맨 앞으로 부드럽게 돌아감
  lastTouch = Date.now();
  clearTimeout(backToToday);
  backToToday = setTimeout(goBackToToday, 5000);
}
// 오늘 카드를 맨 앞으로 부드럽게. 아이패드 사파리는 "칸 맞춤 스크롤"(scroll-snap) 중엔 부드러운 이동이 씹히는 일이 있어서 잠깐 끄고 움직임
let lastTouch = 0;
function goBackToToday() {
  const st = $("#strip"), pos = st && todayScroll(st); if (!pos) return;
  const cur = isVert() ? st.scrollTop : st.scrollLeft, want = isVert() ? pos.top : pos.left;
  if (Math.abs(cur - want) < 2) return;
  st.style.scrollSnapType = "none";
  st.scrollTo({ ...pos, behavior: "smooth" });
  setTimeout(() => { st.scrollTo(pos); st.style.scrollSnapType = ""; }, 700);
}
// 안전장치: 손 뗀 지 5초 넘었는데 오늘이 맨 앞이 아니면 (5초마다 확인) 돌려놓음
setInterval(() => { if (Date.now() - lastTouch > 5000 && !document.hidden && !sheet.open) goBackToToday(); }, 5000);
document.addEventListener("touchstart", () => { lastTouch = Date.now(); }, { passive: true });
document.addEventListener("touchmove", () => { lastTouch = Date.now(); }, { passive: true });
let backToToday;
let stripDay = null; // 카드 줄 위치를 맞춘 날 (날이 바뀌면 다시 오늘로)
let stripLayout = null; // 위치를 맞춘 배치 (배치가 바뀌면 다시 오늘로)
// 세로 배치(html.vert): 왼쪽 시계, 오른쪽 가로로 긴 카드를 위아래로 넘김
const isVert = () => document.documentElement.classList.contains("vert");
// 오늘 카드가 맨 앞(가로 배치는 왼쪽 끝, 세로 배치는 맨 위)에 오는 스크롤 위치
function todayScroll(st) {
  const first = [...st.children].find((c) => c.dataset.date >= todayStr()); if (!first) return null;
  return isVert() ? { top: first.offsetTop - st.offsetTop } : { left: first.offsetLeft - stripPad() };
}
function render() {
  if ($("#app").hidden) return;
  const old = $("#strip");
  const keep = old && stripDay === todayStr() && stripLayout === isVert() ? (isVert() ? old.scrollTop : old.scrollLeft) : null;
  stripLayout = isVert();
  $("#home").replaceChildren(renderHome());
  const strip = $("#strip");
  if (keep != null) { if (isVert()) strip.scrollTop = keep; else strip.scrollLeft = keep; }
  else { goToday(); stripDay = todayStr(); }
  stripEdges();
  fitCards();
  fitClock();
}
// 카드 줄은 왼쪽 끝에 딱 맞춰 멈춤 (왼쪽 빼꼼 없음, 오른쪽에 반 장 보임)
function stripPad() { const st = $("#strip"); return st ? parseFloat(getComputedStyle(st).paddingLeft) || 0 : 0; }
function goToday() {
  const st = $("#strip"); if (!st) return;
  // 기본 위치: 오늘 카드가 맨 앞
  const pos = todayScroll(st); if (pos) st.scrollTo(pos);
}
// 카드 안 내용이 다 보이게 맞춤 (스크롤 없음)
function fitCards() {
  const week = document.querySelector(".week"); if (!week) return;
  const over = () => [...week.querySelectorAll(".wk-block")].some((c) => c.scrollHeight > c.clientHeight + 1);
  week.classList.remove("tight"); week.style.removeProperty("--fit");
  // 오늘 카드: 일정이 다 안 들어가면 뒤에서부터 숨기고 마지막 보이는 일정에 +N
  const t = week.querySelector(".is-today");
  if (t) {
    const evs = [...t.querySelectorAll(".wk-ev")];
    evs.forEach((e) => { e.hidden = false; e.querySelector(".wk-more")?.remove(); });
    let shown = evs.length;
    while (t.scrollHeight > t.clientHeight + 1 && shown > 1) {
      evs[--shown].hidden = true;
      evs[shown - 1].querySelector(".wk-more")?.remove();
      evs[shown - 1].append(h("span", { class: "wk-more" }, `+${evs.length - shown}`));
    }
  }
  if (over()) week.classList.add("tight");
}
// 시계 글씨: 들어갈 수 있는 만큼 크게 (가장 긴 "새벽 12:59"(자정 직후) 기준이라 분이 바뀌어도 크기 그대로)
function fitClock() {
  const t = $("#now-time"), box = t && t.parentElement, date = $("#now-date"); if (!t || !box.clientWidth) return;
  const cs = getComputedStyle(t), bs = getComputedStyle(box);
  const w100 = (txt) => { const pr = h("span", { style: `position:absolute;visibility:hidden;white-space:nowrap;font-size:100px;font-weight:${cs.fontWeight};font-family:${cs.fontFamily}` }, txt);
    document.body.append(pr); const w = pr.getBoundingClientRect().width; pr.remove(); return w; };
  const wAvail = box.clientWidth - parseFloat(bs.paddingLeft) - parseFloat(bs.paddingRight);
  const hAvail = box.clientHeight - parseFloat(bs.paddingTop) - parseFloat(bs.paddingBottom) - date.offsetHeight - parseFloat(getComputedStyle(date).marginBottom);
  const hMax = hAvail / parseFloat(cs.lineHeight) * parseFloat(cs.fontSize);
  const fit = (txt) => Math.floor(Math.min(100 * wAvail / w100(txt), hMax) * 0.97);
  if (!isVert()) { t.style.fontSize = fit("새벽 12:59") + "px"; return; }
  // 세로 배치: 글씨 크기 두 가지. "낮"·"밤"(한 글자)일 땐 크게, "새벽"·"아침"·"저녁"(두 글자)일 땐 작게 — 각각 가장 긴 시간이 한 줄에 들어가는 크기
  const short = dayPart(new Date().getHours()).length === 1;
  t.style.fontSize = (short ? fit("낮 12:59") : fit("새벽 12:59")) + "px";
}
document.fonts?.ready.then(() => fitClock());
window.addEventListener("resize", () => { stripPad(); fitCards(); fitClock(); });
// 스퀴클 모서리를 못 그리는 브라우저(아이패드 사파리)는 그림으로 오려 냄 (style.css html.sq)
const SQ_SEL = ".wk-block:not(.is-today), .wk-ev, .wk-chip"; // 오늘 카드는 스퀴클 안 함 (일반 둥근 모서리 + 안쪽 파란 테두리)
// 스퀴클(CSS corner-shape: squircle 과 같은 |x|^4+|y|^4=1 모서리) 외곽선. inset 만큼 안으로 들인 모양
function sqPath(w, h, r, inset = 0) {
  const x0 = inset, y0 = inset, x1 = w - inset, y1 = h - inset;
  r = Math.max(0, Math.min(r - inset, (x1 - x0) / 2, (y1 - y0) / 2));
  const N = 12, pts = [];
  const corner = (cx, cy, a0) => { for (let i = 0; i <= N; i++) { const t = a0 + (Math.PI / 2) * (i / N), c = Math.cos(t), s = Math.sin(t);
    pts.push([cx + r * Math.sign(c) * Math.sqrt(Math.abs(c)), cy + r * Math.sign(s) * Math.sqrt(Math.abs(s))]); } };
  corner(x1 - r, y0 + r, -Math.PI / 2); corner(x1 - r, y1 - r, 0); corner(x0 + r, y1 - r, Math.PI / 2); corner(x0 + r, y0 + r, Math.PI);
  return "M" + pts.map(([x, y]) => `${x.toFixed(2)} ${y.toFixed(2)}`).join(" L") + " Z";
}
// color(srgb …) 같은 색 표기를 그림(SVG)에서도 확실히 읽히는 rgba(…)로 바꿈
const toRgb = (c) => { const x = document.createElement("canvas").getContext("2d"); x.fillStyle = c; x.fillRect(0, 0, 1, 1);
  const [r, g, b, a] = x.getImageData(0, 0, 1, 1).data; return `rgba(${r},${g},${b},${(a / 255).toFixed(3)})`; };
// 사파리용: 요소 바탕을 "스퀴클 모양 그림"으로 깔아 줌 (clip-path 안 씀 → 사파리에서 확실히 보임).
// 원래 바탕색은 처음 한 번 읽어 둠. 오늘 카드는 파란 테두리도 같은 그림에 그림.
function squircle(el) {
  const w = el.offsetWidth, h = el.offsetHeight; if (!w || !h) return;
  if (!el.dataset.sqBg) el.dataset.sqBg = toRgb(getComputedStyle(el).backgroundColor);
  const r = parseFloat(getComputedStyle(el).getPropertyValue("--sq")) || 0;
  const today = el.classList.contains("is-today");
  const key = `${w}x${h}x${r}${today ? "t" : ""}${document.documentElement.className}${getComputedStyle(el).getPropertyValue("--col-bg")}`; if (el.dataset.sq === key) return;
  el.dataset.sq = key;
  const ring = today ? `<path d="${sqPath(w, h, r, 1)}" fill="none" stroke="${toRgb(getComputedStyle(el).getPropertyValue("--primary"))}" stroke-width="2"/>` : "";
  // 세로 배치 토·일·공휴일: 왼쪽 요일·날짜 칸을 카드 모양 안에서 색으로 가득 채움 (--col-bg)
  let col = "";
  const colBg = getComputedStyle(el).getPropertyValue("--col-bg").trim(), head = colBg && el.querySelector(":scope > .wk-head");
  if (head) {
    const cw = Math.round(head.getBoundingClientRect().right - el.getBoundingClientRect().left);
    col = `<clipPath id="c"><path d="${sqPath(w, h, r)}"/></clipPath><rect x="0" y="0" width="${cw}" height="${h}" fill="${toRgb(colBg)}" clip-path="url(#c)"/>`;
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><path d="${sqPath(w, h, r)}" fill="${el.dataset.sqBg}"/>${col}${ring}</svg>`;
  el.style.backgroundImage = `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
  el.style.backgroundColor = "transparent"; // 원래 바탕색은 그림 안에
}
// 스퀴클 안 씀 (사용자 요청): 모든 카드·일정이 일반 둥근 모서리
window.resquircle = () => {};

// ---------- 배치 버튼 (☰ 왼쪽): 가로 배치 ↔ 세로 배치 ----------
$("#layout-btn").addEventListener("click", () => {
  const vert = !isVert();
  try { localStorage.setItem("ok.layout", vert ? "vert" : "horz"); } catch {}
  const go = () => { document.documentElement.classList.toggle("vert", vert); render(); };
  if (document.startViewTransition) document.startViewTransition(go); else go();
});

// ---------- 다크모드 버튼 (오른쪽 위 달/해) ----------
function applyTheme(dark) {
  document.documentElement.classList.toggle("dark", dark);
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", dark ? "#111114" : "#f2f4f6");
  window.resquircle?.();
}
applyTheme(document.documentElement.classList.contains("dark"));
$("#theme-btn").addEventListener("click", () => {
  const dark = !document.documentElement.classList.contains("dark");
  try { localStorage.setItem("ok.theme", dark ? "dark" : "light"); } catch {}
  // 부드럽게 바뀌게: 화면 전체를 겹쳐서 서서히 바꿈 (지원 안 하는 브라우저는 색만 천천히)
  if (document.startViewTransition) { document.startViewTransition(() => applyTheme(dark)); return; }
  const root = document.documentElement;
  root.classList.add("theme-anim"); applyTheme(dark);
  setTimeout(() => root.classList.remove("theme-anim"), 500);
});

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
