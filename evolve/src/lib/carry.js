// EVOLVE — carry over what is kept only on this phone (progress photos, frequent
// meals, own exercises, the food log's entries, today's workout, choices) to another
// Home Screen icon: iPhone gives every icon its own empty storage. One file, handed
// to you and read back by you; nothing is uploaded. Never the sign-in or the watch key.
import { store } from "./api.js";
import { listPhotos, putPhoto, ANGLES } from "./photos.js";
import { localISO } from "./body.js";

const KIND = "evolve-copy";
const MINE = ["meals", "food_items", "myex", "kcal_lock", "train", "plandraft", "goaldraft", "goalborn", "week_seen", "sync_rest"];   // evolve_<name>_<user id>
const SHARED = ["body_look", "body_still", "plan_choice", "train_mode", "rest_big", "rest_small"];                                   // evolve_<name>
const norm = (s) => String(s || "").trim().toLowerCase();
const parse = (s) => { try { return JSON.parse(s ?? "null"); } catch { return null; } };
const arr = (v) => (Array.isArray(v) ? v : []);
const mineKey = (name, uid) => `evolve_${name}_${uid}`;

const countOf = (mine, photos) => ({
  photos, meals: arr(parse(mine.meals)).length, own: arr(parse(mine.myex)).length,
  food: Object.values(parse(mine.food_items) || {}).reduce((n, l) => n + arr(l).length, 0),
});

async function toBase64(blob) {
  const b = new Uint8Array(await blob.arrayBuffer());
  let s = "";
  for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode(...b.subarray(i, i + 32768));
  return btoa(s);
}
function toBlob(data, type) {
  const s = atob(data), b = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i);
  return new Blob([b], { type: type || "image/jpeg" });
}

// { blob, count, photosLost } — photosLost: the photos couldn't be read, so the file lacks them.
export async function makeCopy(uid, { list = listPhotos } = {}) {
  const pick = (names, key) => Object.fromEntries(names.map((n) => [n, store.get(key(n))]).filter(([, v]) => v != null && v !== "null"));
  const mine = pick(MINE, (n) => mineKey(n, uid)), shared = pick(SHARED, (n) => `evolve_${n}`);
  let photos = [], photosLost = false;
  try { photos = await list(uid); } catch { photosLost = true; }
  const parts = [JSON.stringify({ kind: KIND, v: 1, uid, day: localISO(), mine, shared }).slice(0, -1), ',"photos":['];
  let n = 0;
  for (const p of photos) {
    try {
      const one = JSON.stringify({ date: p.date, angle: p.angle, at: p.at || 0, type: p.blob.type, data: await toBase64(p.blob) });
      parts.push(n ? "," : "", one); n++;
    } catch { photosLost = true; }
  }
  parts.push(`],"count":${n}}`);
  return { blob: new Blob(parts, { type: "application/json" }), count: countOf(mine, n), photosLost };
}

// { copy } or { error: "carryNotCopy" | "carryCut" | "carryOther" }
export function readCopy(text, uid) {
  const c = parse(text);
  if (!c) return { error: text?.startsWith(`{"kind":"${KIND}"`) ? "carryCut" : "carryNotCopy" };
  if (c.kind !== KIND || !c.mine || typeof c.mine !== "object") return { error: "carryNotCopy" };
  if (c.uid !== uid) return { error: "carryOther" };
  if (arr(c.photos).length !== c.count) return { error: "carryCut" };
  return { copy: c };
}

const logged = (s) => Object.values(s?.done || {}).some((l) => arr(l).some(Boolean));
// What each item becomes: the file's things join what is already here, and nothing here is lost.
const JOIN = {
  meals(here, file) {
    const m = new Map(arr(here).map((x) => [norm(x.name), x]));
    for (const x of arr(file)) { if (!x?.name) continue; const o = m.get(norm(x.name)); m.set(norm(x.name), o ? { ...o, uses: Math.max(o.uses || 0, x.uses || 0) } : x); }
    return [...m.values()].sort((a, b) => (b.uses || 0) - (a.uses || 0)).slice(0, 40);
  },
  myex(here, file) {
    const m = new Map(arr(here).map((x) => [norm(x.name), x]));
    for (const x of arr(file)) { if (!x?.name) continue; const o = m.get(norm(x.name)); m.set(norm(x.name), o ? { ...o, photo: o.photo || x.photo || null } : x); }
    return [...m.values()].slice(0, 60);
  },
  food_items(here, file) {
    const out = { ...(here || {}) };
    for (const [date, list] of Object.entries(file || {})) {
      const m = new Map([...arr(list), ...arr(out[date])].filter((x) => x?.id).map((x) => [x.id, x]));
      const all = [...m.values()].sort((a, b) => (a.at || 0) - (b.at || 0));
      const set = all.findLastIndex ? all.findLastIndex((x) => x.kind === "set") : all.map((x) => x.kind).lastIndexOf("set");   // "the day's total" replaces what came before it
      out[date] = set > 0 ? all.slice(set) : all;
    }
    return out;
  },
  // The calorie target in use there, unless it was changed here after the file was made.
  kcal_lock: (here, file, c) => (!here || (here.goalKey === file?.goalKey && (here.since || "") <= c.day) ? file : here),
  train: (here, file) => (file?.date === localISO() && !(here?.date === file.date && logged(here)) ? file : here),
};

// Puts a copy back. Returns { count, lost: { photos, other } } — lost: what this phone had no room for.
export async function bringBack(copy, uid, { list = listPhotos, put = putPhoto } = {}) {
  const lost = { photos: 0, other: 0 };
  const write = (k, v) => { if (v == null || v === store.get(k)) return; store.set(k, v); if (store.get(k) !== v) lost.other++; };
  for (const n of MINE) {
    const from = copy.mine[n]; if (typeof from !== "string") continue;
    const k = mineKey(n, uid), here = store.get(k);
    if (JOIN[n]) { const v = JOIN[n](parse(here), parse(from), copy); if (v != null) write(k, JSON.stringify(v)); } else if (here == null || here === "null") write(k, from);
  }
  for (const n of SHARED) { const from = copy.shared?.[n]; if (typeof from === "string" && store.get(`evolve_${n}`) == null) write(`evolve_${n}`, from); }
  let have = [];
  try { have = await list(uid); } catch { /* counted below, when they can't be written */ }
  const at = new Map(have.map((p) => [`${p.date}|${p.angle}`, p.at || 0]));
  let ok = 0;
  for (const p of copy.photos) {
    if (!/^\d{4}-\d\d-\d\d$/.test(p?.date || "") || !ANGLES.includes(p.angle)) { lost.photos++; continue; }
    if (at.has(`${p.date}|${p.angle}`) && at.get(`${p.date}|${p.angle}`) >= (p.at || 0)) { ok++; continue; }   // here already, or retaken since
    try { await put({ uid, date: p.date, angle: p.angle, at: p.at, blob: toBlob(p.data, p.type) }); ok++; } catch { lost.photos++; }
  }
  return { count: countOf(copy.mine, ok), lost };
}
