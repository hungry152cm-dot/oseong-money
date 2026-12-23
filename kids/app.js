import { HOLIDAYS } from "./holidays.js?v=20261223142548";
import { Store, REMOTE, ls } from "./store.js?v=20261223142548";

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
const APP_VERSION = '20261223142548';
const state = {
  pin: null,
  entries: [], // 서버에 저장된 전부. col = events | meals | foods
  events: [],
  days: {}, // date -> 하루 정보 (이유식, 어린이집 시간)
};

const todayStr = () => ymd(new Date());
// 매주 반복 일정: { repeat: "weekly", dow: 0~6(일~토), date: 시작일, until?: 끝날, except?: [빠지는 날짜] }
const repeatsOn = (e, date) => e.repeat === "weekly" && date >= e.date && (!e.until || date <= e.until)
  && parseYmd(date).getDay() === e.dow && !(e.except || []).includes(date);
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
$("#keypad").addEventListener("click", async (e) => {
  const b = e.target.closest("button[data-k]");
  if (!b || state.checking) return;
  const k = b.dataset.k;
  if (k === "del") pinInput = pinInput.slice(0, -1);
  else if (pinInput.length < 4) pinInput += k;
  drawDots();
  if (pinInput.length < 4) return;
  state.checking = true;
  const r = await Store.check(pinInput);
  state.checking = false;
  if (r.ok) return unlock(pinInput);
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
$("#menu-btn").addEventListener("click", () => {
  openSheet({
    title: "메뉴",
    fields: [],
    actions: [
      ["새로고침", async () => { toast("불러오는 중이에요"); if (await checkUpdate()) return; await reload({ silent: false }); toast("최신 내용으로 바꿨어요"); }],
      ["비밀번호 변경", changePin],
      ["잠그기", lock],
      ["가계부", () => { location.href = "../"; }],
    ],
  });
});

function changePin() {
  openSheet({
    title: "비밀번호 변경",
    fields: [
      { name: "next", label: "새 비밀번호 (숫자 4자리)", type: "password", inputmode: "numeric", pattern: "[0-9]{4}", maxlength: 4, required: true },
      { name: "again", label: "한 번 더", type: "password", inputmode: "numeric", pattern: "[0-9]{4}", maxlength: 4, required: true },
    ],
    onSave: ({ next, again }) => {
      if (!/^[0-9]{4}$/.test(next)) { alert("숫자 4자리로 넣어 주세요"); return false; }
      if (next !== again) { alert("두 번 넣은 비밀번호가 달라요"); return false; }
      (async () => {
        const r = await Store.changePin(state.pin, next);
        if (!r.ok) return toast("바꾸지 못했어요. 다시 해 주세요");
        state.pin = next; ls.set("ok.pin", next);
        toast("비밀번호를 바꿨어요. 가족에게도 알려 주세요");
      })();
    },
  });
}

// ---------- 시작 ----------
const timeText = () => { const n = new Date(); return `${n.getHours() < 12 ? "오전" : "오후"} ${n.getHours() % 12 || 12}:${pad(n.getMinutes())}`; };
const dateText = () => { const n = new Date(); return `${n.getMonth() + 1}월 ${n.getDate()}일 ${WEEK[n.getDay()]}요일`; };
// 시계는 5초마다 글씨만 바꿈. 켜둔 채로 날이 바뀌면 오늘 기준으로 다시 그림
let shownDay = todayStr();
function tick() {
  const t = document.getElementById("now-time"), d = document.getElementById("now-date");
  if (t) t.textContent = timeText();
  if (d) d.textContent = dateText();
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
  // 오늘은 왼쪽 큰 카드로 따로, 넘기는 줄에는 지난 7일 + 내일부터 7일
  const days = Array.from({ length: RANGE_DAYS * 2 + 1 }, (_, i) => ymd(addDays(new Date(), i - RANGE_DAYS))).filter((d) => d !== today);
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
    const food = info.babyfood === true ? "시판" : info.babyfood === false ? "집 이유식" : null;
    // ③ 어린이집: 시간이 있으면 시간, 없으면 휴원·쉬는 날·—
    const care = info.daycareFrom || info.daycareTo
      ? `${hm(info.daycareFrom) || "?"} – ${hm(info.daycareTo) || "?"}`
      : info.daycareNote || (off ? (evs.some((e) => e.type === "휴원" && e.title.includes("방학")) ? "방학" : "휴원") : restDay ? "쉬는 날" : null);
    const row = (label, value, note) => h("div", { class: "wk-row" },
      h("span", { class: "wk-label" }, label),
      h("span", { class: `wk-value ${value ? "" : "empty"}` }, value || "-", note && h("small", {}, " " + note)));
    return h("div", { class: `wk-block ${d === today ? "is-today" : d < today ? "past" : ""}`, "data-date": d },
      h("div", { class: `wk-head ${dowCls}` },
        h("span", { class: "wk-dow" }, WEEK[dt.getDay()]),
        h("span", { class: "wk-date" }, `${dt.getMonth() + 1}/${dt.getDate()}`),
        d === today ? h("span", { class: "wk-chip today" }, "오늘")
          : weekDiff(d) < 0 ? h("span", { class: "wk-chip last" }, "지난 주")
          : weekDiff(d) > 0 ? h("span", { class: "wk-chip next" }, "다음 주") : null),
      // ① 공휴일(자동) + 일정
      // 공휴일·일정은 최대 3개, 각각 한 줄. 휴원·방학은 아래 어린이집 칸에 나오니 위에는 안 보여 줌
      [holiday && h("div", { class: "wk-ev t-holiday" }, emoji(holidayIcon(holiday)), h("span", { class: "wk-ev-text" }, holiday)),
      ...evs.filter((e) => e.type !== "휴원").map((e) => h("div", { class: `wk-ev ${(EVENT_TYPES[e.type] || EVENT_TYPES["기타"]).cls}` },
        emoji(eventIcon(e)),
        h("span", { class: "wk-ev-text" }, e.title, e.time && h("small", {}, " " + hm(e.time)))))].filter(Boolean).slice(0, 3),
      h("div", { class: "wk-rows" },
        row("이유식", food, info.babyfoodNote),
        row("어린이집", care, (info.daycareFrom || info.daycareTo) ? info.daycareNote : null)));
  };
  const dayBlocks = days.map(card);
  // 오른쪽 아래: 좌우로 넘기는 카드 줄 (2장 + 양옆 조금, CSS .strip)
  // 양옆에 더 있으면 그쪽 끝이 흐려짐. 밀고 있는 동안엔 화살표도 보임
  // 화살표는 버튼이 아니고, 손으로 밀고 있을 때만 잠깐 보이는 표시
  const arrow = (dir) => { const b = h("span", { class: `strip-arrow ${dir}`, "aria-hidden": "true" }); b.innerHTML = CHEV_SVG; return b; };
  // 왼쪽: 오늘 큰 카드 (위아래 두 줄 높이)
  return h("div", { class: "week" }, card(today), topArea,
    h("div", { class: "strip-wrap", id: "strip-wrap" }, h("div", { class: "strip", id: "strip", onscroll: stripScrolled, onpointerdown: (e) => { e.currentTarget.parentElement.dataset.touched = "1"; }, ontouchstart: (e) => { e.currentTarget.parentElement.dataset.touched = "1"; } }, dayBlocks), arrow("left"), arrow("right")));
}


// ---------- 아래로 당겼다 놓으면 새로고침 ----------
// 블록 안 내용을 위로 다 올린 상태에서 화면을 아래로 당기면 동그라미가 내려오고, 충분히 당긴 뒤 놓으면 새로고침
const PULL_MAX = 110, PULL_GO = 70;
let pull = null;
async function refreshAll() {
  if (await checkUpdate()) return;
  await reload({ silent: false });
}
document.addEventListener("touchstart", (e) => {
  if ($("#app").hidden || sheet.open || e.touches.length !== 1) { pull = null; return; }
  pull = { y: e.touches[0].clientY, x: e.touches[0].clientX, d: 0 };
}, { passive: true });
document.addEventListener("touchmove", (e) => {
  if (!pull) return;
  const dy = e.touches[0].clientY - pull.y, dx = e.touches[0].clientX - pull.x;
  if (pull.d === 0 && (dy <= 0 || Math.abs(dx) > Math.abs(dy))) { pull = null; return; }
  pull.d = Math.min(PULL_MAX, dy * 0.5);
  const ptr = $("#ptr"), home = $("#home");
  home.classList.add("pulling");
  home.style.transform = `translateY(${pull.d * 0.4}px)`;
  ptr.style.opacity = String(Math.min(1, pull.d / PULL_GO));
  ptr.style.transform = `translateY(${pull.d - 48}px)`;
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
  home.style.transform = "";
  if (!go) { ptr.style.opacity = "0"; ptr.style.transform = ""; return; }
  ptr.style.transform = `translateY(${PULL_GO - 48}px)`;
  ptr.classList.add("spin");
  await refreshAll();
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
}
let stripDay = null; // 카드 줄 위치를 맞춘 날 (날이 바뀌면 다시 오늘로)
function render() {
  if ($("#app").hidden) return;
  const old = $("#strip");
  const keep = old && stripDay === todayStr() ? old.scrollLeft : null;
  $("#home").replaceChildren(renderHome());
  const strip = $("#strip");
  if (keep != null) { stripPad(); strip.scrollLeft = keep; }
  else { goToday(); stripDay = todayStr(); }
  stripEdges();
  fitCards();
}
// 기본 위치: 가운데 카드 2장(내일부터)이 온전히 보이고 양옆에 카드가 조금씩 보임.
// 멈추는 위치도 같은 자리(scroll-padding)라 밀어도 늘 2장 + 양옆 조금
const STRIP_FULL = 2; // 넘기는 줄 가운데 온전히 보이는 카드 수 (CSS .strip 의 2.5 와 같게)
function stripPad() {
  const st = $("#strip"); if (!st) return 0;
  const c = st.firstElementChild.getBoundingClientRect().width, g = parseFloat(getComputedStyle(st).columnGap) || 0;
  const pad = (st.clientWidth - (STRIP_FULL * c + (STRIP_FULL - 1) * g)) / 2;
  st.style.scrollPaddingLeft = `${pad}px`;
  return pad;
}
function goToday() {
  const st = $("#strip"); if (!st) return;
  // 기본 위치: 내일부터 2장이 가운데, 왼쪽에 어제 조금
  const first = [...st.children].find((c) => c.dataset.date > todayStr());
  st.scrollLeft = first.offsetLeft - st.offsetLeft - stripPad();
}
// 카드 안 내용이 다 보이게 맞춤 (스크롤 없음)
function fitCards() {
  const week = document.querySelector(".week"); if (!week) return;
  const over = () => [...week.querySelectorAll(".wk-block")].some((c) => c.scrollHeight > c.clientHeight + 1);
  week.classList.remove("tight"); week.style.removeProperty("--fit");
  if (!over()) return;
  week.classList.add("tight");
  for (let f = 0.9; over() && f >= 0.4; f -= 0.1) week.style.setProperty("--fit", f.toFixed(1));
}
window.addEventListener("resize", () => { stripPad(); fitCards(); });
// 스퀴클 모서리를 못 그리는 브라우저(아이패드 사파리)는 그림으로 오려 냄 (style.css html.sq)
const SQ_SEL = ".wk-block, .wk-ev, .wk-chip, .banner, dialog, input, select, textarea, .sheet-actions button, .keypad button, .toast";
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
function squircle(el) {
  const w = el.offsetWidth, h = el.offsetHeight; if (!w || !h) return;
  const r = parseFloat(getComputedStyle(el).getPropertyValue("--sq")) || 0;
  const today = el.classList.contains("is-today");
  const key = `${w}x${h}x${r}${today ? "t" : ""}`; if (el.dataset.sq === key) return;
  el.dataset.sq = key;
  const outer = sqPath(w, h, r);
  el.style.clipPath = el.style.webkitClipPath = `path("${outer}")`;
  if (today) el.style.setProperty("--sq-ring", `path(evenodd, "${outer} ${sqPath(w, h, r, 2)}")`);
}
// 스퀴클 모서리를 못 그리는 브라우저(아이패드 사파리)는 요소마다 모양을 계산해서 오려 냄 (style.css html.sq).
// 크기가 바뀔 때마다(글꼴 로딩, 자동 맞춤, 화면 회전) 다시 계산
if (!CSS.supports("corner-shape", "squircle")) {
  document.documentElement.classList.add("sq");
  const ro = new ResizeObserver((list) => { for (const it of list) squircle(it.target); });
  const seen = new WeakSet();
  const scan = () => { for (const el of document.querySelectorAll(SQ_SEL)) { if (!seen.has(el)) { seen.add(el); ro.observe(el); } squircle(el); } };
  let queued = false;
  const later = () => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; scan(); }); } };
  new MutationObserver(later).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["class", "open", "hidden"] });
  window.addEventListener("resize", later);
  document.fonts?.ready.then(later);
  later();
}

// ---------- 편집 시트 ----------
const sheet = $("#sheet");
let sheetHandlers = {};

function openSheet({ title, fields = [], onSave, onDelete, actions }) {
  $("#sheet-title").textContent = title;
  const body = $("#sheet-body");
  const menu = (actions || []).map(([label, fn]) =>
    h("button", { type: "button", class: "menu-row", onclick: () => { sheet.close(); fn(); } }, label));
  body.replaceChildren(...menu, ...fields.map((f) => {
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
