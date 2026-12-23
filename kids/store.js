// 저장소: 가계부(오성머니)와 같은 방식.
// Supabase 의 kids_* DB 함수로만 읽고 쓰고, 모든 요청에 PIN 4자리를 같이 보냄.
// config.js 가 비어 있으면 이 기기에만 저장(테스트 모드).
// 결과 형태: { ok: true, ... } | { ok: false, error: 'pin' | 'locked' | 'network' | 'format' }

const CFG = window.APP_CONFIG || {};
export const REMOTE = Boolean(CFG.SUPABASE_URL && CFG.SUPABASE_ANON_KEY);
export const DEFAULT_PIN = "0313";

export const ls = {
  get(k, d = null) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
  del(k) { try { localStorage.removeItem(k); } catch {} },
};

async function sha256(s) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("oseong-kids:" + s));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

const RemoteStore = {
  async rpc(fn, body) {
    try {
      const res = await fetch(`${CFG.SUPABASE_URL.replace(/\/$/, "")}/rest/v1/rpc/${fn}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          apikey: CFG.SUPABASE_ANON_KEY,
          // 예전 anon 키(JWT)일 때만 Authorization도 보냄. 새 publishable 키는 apikey만
          ...(CFG.SUPABASE_ANON_KEY.startsWith("eyJ") ? { Authorization: `Bearer ${CFG.SUPABASE_ANON_KEY}` } : {}),
        },
        body: JSON.stringify(body),
      });
      if (!res.ok) return { ok: false, error: "network", detail: await res.text() };
      return await res.json();
    } catch (e) {
      return { ok: false, error: "network", detail: String(e) };
    }
  },
  check: (pin) => RemoteStore.rpc("kids_check", { p_pin: pin }),
  list: (pin) => RemoteStore.rpc("kids_list", { p_pin: pin }),
  save: (pin, upserts = [], deletes = []) => RemoteStore.rpc("kids_save", { p_pin: pin, p_upserts: upserts, p_deletes: deletes }),
  changePin: (pin, next) => RemoteStore.rpc("kids_change_pin", { p_pin: pin, p_new: next }),
};

const LocalStore = {
  async check(pin) {
    const hash = ls.get("ok.pinhash") || (await sha256(DEFAULT_PIN));
    return (await sha256(pin)) === hash ? { ok: true } : { ok: false, error: "pin" };
  },
  async list(pin) {
    const c = await LocalStore.check(pin); if (!c.ok) return c;
    return { ok: true, entries: Object.values(ls.get("ok.entries", {})) };
  },
  async save(pin, upserts = [], deletes = []) {
    const c = await LocalStore.check(pin); if (!c.ok) return c;
    const all = ls.get("ok.entries", {});
    upserts.forEach((e) => { all[e.id] = e; });
    deletes.forEach((id) => { delete all[id]; });
    ls.set("ok.entries", all);
    return { ok: true };
  },
  async changePin(pin, next) {
    const c = await LocalStore.check(pin); if (!c.ok) return c;
    if (!/^[0-9]{4}$/.test(next)) return { ok: false, error: "format" };
    ls.set("ok.pinhash", await sha256(next));
    return { ok: true };
  },
};

export const Store = REMOTE ? RemoteStore : LocalStore;
