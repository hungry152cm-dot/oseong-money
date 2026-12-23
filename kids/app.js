import { Store, REMOTE, ls } from "./store.js?v=20261223135218";

// ---------- 공통 도우미 ----------
const $ = (sel) => document.querySelector(sel);
const WEEK = ["일", "월", "화", "수", "목", "금", "토"];
const EVENT_TYPES = {
  행사: { icon: "🎈", cls: "t-event" },
  준비물: { icon: "🎒", cls: "t-bring" },
  휴원: { icon: "🚫", cls: "t-off" },
  병원: { icon: "💉", cls: "t-health" },
  기타: { icon: "📝", cls: "t-etc" },
};
const MEAL_DAYS = 5; // 식단 탭에 보여줄 날 수
const MEAL_SLOTS = [
  ["morning", "오전 간식"],
  ["lunch", "점심"],
  ["afternoon", "오후 간식"],
];
const REACTIONS = {
  괜찮음: "ok",
  관찰중: "watch",
  주의: "warn",
  알레르기: "bad",
};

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
const fmtShort = (s) => { const d = parseYmd(s); return `${d.getMonth() + 1}/${d.getDate()}(${WEEK[d.getDay()]})`; };
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const splitList = (s) => (s || "").split(/[,，、]/).map((x) => x.trim()).filter(Boolean);

// ---------- 상태 ----------
const APP_VERSION = '20261223135218';
const state = {
  pin: null,
  entries: [], // 서버에 저장된 전부. col = events | meals | foods
  tab: "today",
  events: [],
  meals: {}, // date -> meal
  foods: [],
  calMonth: (() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1); })(),
  selected: ymd(new Date()),
  mealStart: new Date(new Date().setHours(0, 0, 0, 0)), // 식단 탭: 이 날부터 5일
};

const todayStr = () => ymd(new Date());
const eventsOn = (date) =>
  state.events.filter((e) => e.date === date || (e.endDate && e.date <= date && date <= e.endDate))
    .sort((a, b) => (a.time || "").localeCompare(b.time || ""));

// entries → 화면에서 쓰는 events / meals / foods
function derive() {
  state.events = state.entries.filter((e) => e.col === "events");
  state.meals = Object.fromEntries(state.entries.filter((e) => e.col === "meals").map((m) => [m.date, m]));
  state.foods = state.entries.filter((e) => e.col === "foods")
    .sort((a, b) => (a.firstDate || "").localeCompare(b.firstDate || ""));
}
const storeId = (col, id) => (col === "meals" ? `meal-${id}` : id);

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
  $("#tabs").hidden = true;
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
  $("#tabs").hidden = false;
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

// 저장: 화면 먼저 바꾸고 서버에 보냄. 실패하면 서버 내용으로 되돌림
async function persist(upserts = [], deletes = []) {
  const map = new Map(state.entries.map((e) => [e.id, e]));
  upserts.forEach((e) => map.set(e.id, e));
  deletes.forEach((id) => map.delete(id));
  state.entries = [...map.values()];
  derive();
  render();
  const r = await Store.save(state.pin, upserts, deletes);
  if (!r.ok) {
    if (r.error === "pin" || r.error === "locked") return lock();
    toast("저장하지 못했어요. 인터넷 연결을 확인해 주세요");
    state.entries = [];
    await reload();
  }
}
const toEntry = (col, id, value) => ({ ...value, id: storeId(col, id), col, updatedAt: Date.now() });
const save = (col, id, value) => persist([toEntry(col, id, value)]);
const saveMany = (col, rows) => persist(rows.map(([id, v]) => toEntry(col, id, v)));
const remove = (col, id) => persist([], [storeId(col, id)]);

// ---------- 메뉴 ----------
$("#menu-btn").addEventListener("click", () => {
  openSheet({
    title: "메뉴",
    fields: [],
    actions: [
      ["새로고침", async () => { toast("불러오는 중이에요"); if (await checkUpdate()) return; await reload({ silent: false }); toast("최신 내용으로 바꿨어요"); }],
      ["비밀번호 변경", changePin],
      ...(isWide() ? [["🥕 먹어본 재료", () => goTab("foods")]] : []),
      ["잠그기", lock],
      ["💰 가계부", () => { location.href = "../"; }],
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
// 날짜·시계: 켜둔 채로 날이 바뀌면 오늘 기준으로 다시 그림
let shownDay = todayStr();
function tick() {
  const now = new Date();
  $("#today-label").textContent = fmtDate(todayStr());
  $("#clock").textContent = `${now.getHours() < 12 ? "오전" : "오후"} ${now.getHours() % 12 || 12}:${pad(now.getMinutes())}`;
  if (todayStr() !== shownDay) {
    shownDay = todayStr();
    state.selected = shownDay;
    state.mealStart = new Date(new Date().setHours(0, 0, 0, 0));
    const t = new Date(); state.calMonth = new Date(t.getFullYear(), t.getMonth(), 1);
    render();
  }
}
tick();
setInterval(tick, 15000);

function banner(msg, kind = "info") {
  const b = $("#banner");
  if (!msg) { b.hidden = true; return; }
  b.hidden = false;
  b.className = `banner ${kind}`;
  b.textContent = msg;
}

function goTab(tab) {
  state.tab = tab;
  document.querySelectorAll("#tabs button").forEach((x) => x.classList.toggle("on", x.dataset.tab === tab));
  document.querySelectorAll(".tab").forEach((s) => { s.hidden = s.id !== `tab-${tab}`; });
  render();
  window.scrollTo(0, 0);
}
$("#tabs").addEventListener("click", (e) => {
  const b = e.target.closest("button[data-tab]");
  if (b) goTab(b.dataset.tab);
});

// ---------- 렌더링 ----------
// 아이패드 가로처럼 넓은 화면: 오늘 탭이 한 화면 대시보드(오늘 | 달력 | 5일 식단)로 바뀜
const wideQuery = window.matchMedia("(min-width: 900px) and (orientation: landscape)");
const isWide = () => wideQuery.matches;
function applyLayout() {
  document.body.classList.toggle("wide", isWide());
  if (isWide() && (state.tab === "calendar" || state.tab === "meals")) {
    goTab("today");
    return;
  }
  render();
}
wideQuery.addEventListener("change", applyLayout);
document.body.classList.toggle("wide", isWide());

function renderDashboard() {
  const col = (title, ...kids) => h("div", { class: "dash-col" }, h("p", { class: "dash-title" }, title), ...kids);
  return h("div", { class: "dash" },
    col("오늘", renderToday()),
    col("달력", renderCalendar().slice(0, 2)), // 그날 식단은 오른쪽 식단 칸에 있으니 뺌
    col("식단", renderMeals()),
  );
}

function render() {
  const sec = $(`#tab-${state.tab}`);
  if (!sec || $("#app").hidden) return;
  const view = { today: () => (isWide() ? [renderDashboard()] : renderToday()), calendar: renderCalendar, meals: renderMeals, foods: renderFoods }[state.tab];
  sec.replaceChildren(...view().flat(Infinity).filter((x) => x instanceof Node));
}

function eventItem(e) {
  const t = EVENT_TYPES[e.type] || EVENT_TYPES["기타"];
  return h("li", { class: `event ${t.cls}`, onclick: () => editEvent(e) },
    h("span", { class: "ev-icon" }, t.icon),
    h("div", { class: "grow" },
      h("div", { class: "ev-title" }, e.title),
      (e.time || e.endDate || e.note) && h("div", { class: "muted small" },
        [e.time, e.endDate && e.endDate !== e.date ? `~ ${fmtShort(e.endDate)}` : "", e.note].filter(Boolean).join(" · "))
    ),
    h("span", { class: "tag" }, e.type || "기타")
  );
}

function mealBlock(date, { compact = false } = {}) {
  const m = state.meals[date];
  const knownFoods = new Set(state.foods.map((f) => f.name));
  const rows = MEAL_SLOTS.filter(([k]) => m?.[k]).map(([k, label]) =>
    h("div", { class: "meal-row" }, h("span", { class: "meal-label" }, label), h("span", {}, m[k]))
  );
  const newFoods = splitList(m?.newFoods);
  return h("div", { class: "meal" },
    rows.length ? rows : h("p", { class: "muted" }, compact ? "식단 없음" : "아직 식단이 없어요."),
    newFoods.length > 0 && h("div", { class: "chips" },
      h("span", { class: "muted small" }, "처음 먹는 재료"),
      newFoods.map((n) => {
        const f = state.foods.find((x) => x.name === n);
        return h("span", { class: `chip new ${f ? "r-" + (REACTIONS[f.reaction] || "watch") : ""}` }, "🆕 " + n);
      })
    ),
    m?.note && h("p", { class: "muted small" }, "메모: " + m.note),
    !compact && newFoods.some((n) => !knownFoods.has(n)) &&
      h("p", { class: "small hint" }, isWide() ? "메뉴(☰) › 먹어본 재료에서 반응을 기록해 두세요." : "재료 탭에서 반응을 기록해 두세요.")
  );
}

function card(title, action, ...body) {
  return h("div", { class: "card" },
    h("div", { class: "card-head" }, h("h2", {}, title), action),
    ...body
  );
}

function renderToday() {
  const today = todayStr();
  const tomorrow = ymd(addDays(new Date(), 1));
  const todays = eventsOn(today);
  const bring = eventsOn(tomorrow).filter((e) => e.type === "준비물" || e.type === "휴원");
  const upcoming = [];
  for (let i = 1; i <= 14; i++) {
    const d = ymd(addDays(new Date(), i));
    for (const e of state.events.filter((x) => x.date === d)) upcoming.push(e);
  }
  const isOff = todays.some((e) => e.type === "휴원");

  return [
    isOff && h("div", { class: "card off-card" }, "🚫 오늘은 휴원일이에요"),
    card("오늘 식단", h("button", { class: "ghost small", onclick: () => editMeal(today) }, "편집"),
      mealBlock(today)),
    card("오늘 일정", h("button", { class: "ghost small", onclick: () => editEvent({ date: today }) }, "+ 추가"),
      todays.length ? h("ul", { class: "list" }, todays.map(eventItem)) : h("p", { class: "muted" }, "오늘 일정이 없어요.")),
    bring.length > 0 && card("내일 챙길 것", null, h("ul", { class: "list" }, bring.map(eventItem))),
    card("다가오는 2주", null,
      upcoming.length
        ? h("ul", { class: "list" }, upcoming.map((e) =>
            h("li", { class: "upcoming", onclick: () => editEvent(e) },
              h("span", { class: "date-col" }, fmtShort(e.date)),
              h("span", {}, (EVENT_TYPES[e.type]?.icon || "📝") + " " + e.title))))
        : h("p", { class: "muted" }, "예정된 일정이 없어요.")),
  ];
}

function renderCalendar() {
  const m = state.calMonth;
  const first = new Date(m.getFullYear(), m.getMonth(), 1);
  const gridStart = addDays(first, -first.getDay());
  const cells = [];
  for (let i = 0; i < 42; i++) {
    const d = addDays(gridStart, i);
    if (i >= 35 && d.getMonth() !== m.getMonth()) break;
    const ds = ymd(d);
    const evs = eventsOn(ds);
    const off = evs.some((e) => e.type === "휴원");
    cells.push(h("button", {
      type: "button",
      class: ["day", d.getMonth() !== m.getMonth() && "other", ds === todayStr() && "today",
        ds === state.selected && "sel", off && "off", d.getDay() === 0 && "sun", d.getDay() === 6 && "sat"]
        .filter(Boolean).join(" "),
      onclick: () => { state.selected = ds; render(); },
    },
      h("span", { class: "num" }, d.getDate()),
      h("span", { class: "dots" },
        evs.slice(0, 3).map((e) => h("i", { class: (EVENT_TYPES[e.type] || EVENT_TYPES["기타"]).cls })),
        state.meals[ds] && h("i", { class: "t-meal" }))
    ));
  }
  const sel = state.selected;
  return [
    h("div", { class: "card" },
      h("div", { class: "month-nav" },
        h("button", { class: "ghost", onclick: () => { state.calMonth = new Date(m.getFullYear(), m.getMonth() - 1, 1); render(); } }, "‹"),
        h("h2", {}, `${m.getFullYear()}년 ${m.getMonth() + 1}월`),
        h("button", { class: "ghost", onclick: () => { state.calMonth = new Date(m.getFullYear(), m.getMonth() + 1, 1); render(); } }, "›")),
      h("div", { class: "cal" }, WEEK.map((w, i) => h("span", { class: `wd ${i === 0 ? "sun" : i === 6 ? "sat" : ""}` }, w)), cells),
      h("div", { class: "legend" },
        Object.entries(EVENT_TYPES).map(([k, v]) => h("span", {}, h("i", { class: v.cls }), k)),
        h("span", {}, h("i", { class: "t-meal" }), "식단"))
    ),
    card(fmtDate(sel), h("button", { class: "ghost small", onclick: () => editEvent({ date: sel }) }, "+ 일정"),
      eventsOn(sel).length ? h("ul", { class: "list" }, eventsOn(sel).map(eventItem)) : h("p", { class: "muted" }, "일정이 없어요.")),
    card("식단", h("button", { class: "ghost small", onclick: () => editMeal(sel) }, "편집"), mealBlock(sel)),
  ];
}

function renderMeals() {
  const start = state.mealStart;
  const days = Array.from({ length: MEAL_DAYS }, (_, i) => ymd(addDays(start, i)));
  const end = parseYmd(days[MEAL_DAYS - 1]);
  return [
    h("div", { class: "card" },
      h("div", { class: "month-nav" },
        h("button", { class: "ghost", onclick: () => { state.mealStart = addDays(start, -MEAL_DAYS); render(); } }, "‹"),
        h("h2", {}, `${start.getMonth() + 1}/${start.getDate()} ~ ${end.getMonth() + 1}/${end.getDate()}`),
        h("button", { class: "ghost", onclick: () => { state.mealStart = addDays(start, MEAL_DAYS); render(); } }, "›")),
      h("div", { class: "row gap" },
        h("button", { class: "ghost small", onclick: () => { state.mealStart = new Date(new Date().setHours(0, 0, 0, 0)); render(); } }, "오늘부터"),
        h("span", { class: "grow" }),
        h("button", { class: "primary small", onclick: bulkImport }, "식단표 한번에 입력"))
    ),
    days.map((d) =>
      h("div", { class: `card meal-day ${d === todayStr() ? "is-today" : ""}`, onclick: () => editMeal(d) },
        h("div", { class: "card-head" }, h("h3", {}, fmtDate(d)), d === todayStr() && h("span", { class: "tag" }, "오늘")),
        eventsOn(d).some((e) => e.type === "휴원") ? h("p", { class: "muted" }, "🚫 휴원") : mealBlock(d, { compact: true }))
    ),
  ];
}

function renderFoods() {
  const known = new Set(state.foods.map((f) => f.name));
  const pending = [];
  for (const [date, m] of Object.entries(state.meals).sort()) {
    for (const n of splitList(m.newFoods)) {
      if (!known.has(n) && !pending.some((p) => p.name === n)) pending.push({ name: n, firstDate: date });
    }
  }
  const counts = {};
  for (const f of state.foods) counts[f.reaction || "관찰중"] = (counts[f.reaction || "관찰중"] || 0) + 1;

  return [
    isWide() && h("button", { type: "button", class: "ghost back-btn", onclick: () => goTab("today") }, "‹ 홈으로"),
    card("먹어본 재료", h("button", { class: "ghost small", onclick: () => editFood({}) }, "+ 추가"),
      h("div", { class: "chips" },
        Object.keys(REACTIONS).map((r) => h("span", { class: `chip r-${REACTIONS[r]}` }, `${r} ${counts[r] || 0}`))),
      state.foods.length
        ? h("ul", { class: "list" }, state.foods.map((f) =>
            h("li", { class: "food", onclick: () => editFood(f) },
              h("div", { class: "grow" },
                h("div", { class: "ev-title" }, f.name),
                h("div", { class: "muted small" }, [f.firstDate && `처음 ${fmtShort(f.firstDate)}`, f.note].filter(Boolean).join(" · "))),
              h("span", { class: `chip r-${REACTIONS[f.reaction] || "watch"}` }, f.reaction || "관찰중"))))
        : h("p", { class: "muted" }, "아직 기록한 재료가 없어요.")),
    pending.length > 0 && card("식단에 나온 새 재료", null,
      h("p", { class: "muted small" }, "눌러서 반응을 기록하세요."),
      h("div", { class: "chips" }, pending.map((p) =>
        h("button", { type: "button", class: "chip new", onclick: () => editFood({ ...p, reaction: "관찰중" }) }, "🆕 " + p.name)))),
  ];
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

function editEvent(e) {
  const isNew = !e.id;
  openSheet({
    title: isNew ? "일정 추가" : "일정 수정",
    fields: [
      { name: "title", label: "내용", value: e.title, required: true, placeholder: "예: 크리스마스 행사, 여벌옷" },
      { name: "type", label: "종류", type: "select", options: Object.keys(EVENT_TYPES), value: e.type || "행사" },
      { name: "date", label: "날짜", type: "date", value: e.date || todayStr(), required: true },
      { name: "endDate", label: "끝나는 날 (여러 날일 때)", type: "date", value: e.endDate },
      { name: "time", label: "시간", type: "time", value: e.time },
      { name: "note", label: "메모", type: "textarea", value: e.note, rows: 2 },
    ],
    onSave: (v) => {
      if (!v.title || !v.date) return false;
      if (v.endDate && v.endDate <= v.date) v.endDate = "";
      save("events", e.id || newId(), v);
    },
    onDelete: isNew ? null : () => remove("events", e.id),
  });
}

function editMeal(date) {
  const m = state.meals[date] || {};
  openSheet({
    title: `${fmtDate(date)} 식단`,
    fields: [
      ...MEAL_SLOTS.map(([k, label]) => ({ name: k, label, value: m[k], placeholder: k === "lunch" ? "예: 소고기 무죽" : "예: 바나나" })),
      { name: "newFoods", label: "처음 먹는 재료", value: m.newFoods, placeholder: "쉼표로 구분 예: 무, 브로콜리" },
      { name: "note", label: "메모 (먹은 양, 반응 등)", type: "textarea", value: m.note, rows: 2 },
    ],
    onSave: (v) => {
      if (!Object.values(v).some(Boolean)) { if (state.meals[date]) remove("meals", date); return; }
      save("meals", date, { ...v, date });
    },
    onDelete: state.meals[date] ? () => remove("meals", date) : null,
  });
}

function editFood(f) {
  const isNew = !f.id;
  openSheet({
    title: isNew ? "재료 기록" : "재료 수정",
    fields: [
      { name: "name", label: "재료", value: f.name, required: true, placeholder: "예: 달걀노른자" },
      { name: "firstDate", label: "처음 먹은 날", type: "date", value: f.firstDate || todayStr() },
      { name: "reaction", label: "반응", type: "select", options: Object.keys(REACTIONS), value: f.reaction || "관찰중" },
      { name: "note", label: "메모", type: "textarea", value: f.note, rows: 2, placeholder: "예: 입 주변 살짝 붉어짐" },
    ],
    onSave: (v) => {
      if (!v.name) return false;
      const dup = state.foods.find((x) => x.name === v.name && x.id !== f.id);
      if (dup && !confirm(`"${v.name}"은(는) 이미 있어요. 그래도 추가할까요?`)) return false;
      save("foods", f.id || newId(), v);
    },
    onDelete: isNew ? null : () => remove("foods", f.id),
  });
}

// 식단표 한번에 입력: 한 줄에 하루
//   날짜 | 오전간식 | 점심 | 오후간식 | 새재료(쉼표)
//   날짜는 2026-12-09, 12/9, 12.9, 9 (이번 주 기준 달) 모두 가능
function parseBulk(text, refDate) {
  const out = [];
  const errors = [];
  text.split(/\r?\n/).forEach((line, i) => {
    if (!line.trim()) return;
    const parts = line.split("|").map((x) => x.trim());
    const ds = parts[0];
    let y = refDate.getFullYear(), mo, d;
    let mm;
    if ((mm = ds.match(/^(\d{4})[-./](\d{1,2})[-./](\d{1,2})/))) { y = +mm[1]; mo = +mm[2]; d = +mm[3]; }
    else if ((mm = ds.match(/^(\d{1,2})[-./월\s]+(\d{1,2})/))) { mo = +mm[1]; d = +mm[2]; }
    else if ((mm = ds.match(/^(\d{1,2})일?$/))) { mo = refDate.getMonth() + 1; d = +mm[1]; }
    const date = mo && d ? new Date(y, mo - 1, d) : null;
    if (!date || date.getMonth() !== mo - 1) { errors.push(`${i + 1}번째 줄 날짜를 못 읽었어요: ${ds}`); return; }
    out.push({ date: ymd(date), morning: parts[1] || "", lunch: parts[2] || "", afternoon: parts[3] || "", newFoods: parts[4] || "" });
  });
  return { rows: out, errors };
}

function bulkImport() {
  openSheet({
    title: "식단표 한번에 입력",
    fields: [{
      name: "text", label: "한 줄에 하루씩", type: "textarea", rows: 10,
      placeholder: "12/9 | 바나나 | 소고기무죽 | 떡뻥 | 무\n12/10 | 사과 | 닭고기애호박죽 | 고구마 |",
      help: "날짜 | 오전 간식 | 점심 | 오후 간식 | 처음 먹는 재료 — 같은 날짜에 이미 있는 식단은 덮어써요.",
    }],
    onSave: ({ text }) => {
      const { rows, errors } = parseBulk(text || "", state.mealStart);
      if (errors.length) { alert(errors.join("\n")); return false; }
      if (!rows.length) return false;
      if (!confirm(`${rows.length}일치 식단을 저장할까요?`)) return false;
      saveMany("meals", rows.map((r) => [r.date, { note: state.meals[r.date]?.note || "", ...r }]));
    },
  });
}

(async () => {
  if (await checkUpdate()) return;
  const saved = ls.get("ok.pin");
  if (saved) unlock(saved); else showLock();
  // 가족이 입력한 내용: 30초마다, 그리고 앱을 다시 열 때 불러옴
  setInterval(() => { if (!document.hidden) reload(); }, 30000);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) { checkUpdate().then((moved) => { if (!moved) reload(); }); }
  });
})();
