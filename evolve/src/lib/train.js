// EVOLVE — training logic: today's session, lift history, next-set advice.
import { GROUPS, BY_ID, groupItems, usable, logExerciseId, logMuscle, canonicalId } from "./exercises.js";
import { musclesOf, customMuscles, partsOf } from "./muscles.js";
import { coerceNumber, normalizeDate } from "./core.js";
import { localISO } from "./body.js";

const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));

// The whole muscle, part by part: each exercise of a session aims at the next
// part not covered yet — [movement group, the parts it should lead with, name].
// Two biceps exercises → long head + short head; three → + brachialis.
export const ANGLES = {
  Chest: [["hpress", ["midChest"], ["Mid chest", "منتصف الصدر"]], ["incline", ["upperChest"], ["Upper chest", "أعلى الصدر"]], ["fly", ["lowerChest"], ["Lower chest", "أسفل الصدر"]]],
  Back: [["vpull", ["upperLats"], ["Width (upper lats)", "العرض (أعلى المجنص)"]], ["row", ["midBack"], ["Thickness (mid back)", "السماكة (منتصف الظهر)"]],
    ["row", ["lowerLats"], ["Lower lats", "أسفل المجنص"]], ["rear", ["rearDelts"], ["Rear shoulders", "الكتف الخلفي"]]],
  Shoulders: [["ohp", ["frontDelts"], ["Front", "الأمامي"]], ["lateral", ["sideDelts"], ["Side", "الجانبي"]], ["rear", ["rearDelts"], ["Rear", "الخلفي"]]],
  Traps: [["shrug", ["traps"], ["Upper", "العلوي"]], ["trapmid", ["midTraps"], ["Middle", "الأوسط"]], ["traplow", ["lowerTraps"], ["Lower", "السفلي"]]],
  Biceps: [["curl", ["bicepsLong"], ["Long head", "الرأس الطويل"]], ["curl", ["bicepsShort"], ["Short head", "الرأس القصير"]], ["curl", ["brachialis"], ["Brachialis", "العضدية"]]],
  Triceps: [["triceps", ["tricepsLong"], ["Long head", "الرأس الطويل"]], ["triceps", ["tricepsLateral"], ["Outer head", "الرأس الجانبي"]], ["triceps", ["tricepsMedial"], ["Medial head", "الرأس الإنسي"]]],
  Legs: [["squat", ["quadsOuter", "quadsInner", "quads"], ["Quads", "الفخذ الأمامي"]], ["hinge", ["hamsUpper"], ["Upper hamstrings", "أعلى الفخذ الخلفي"]],
    ["legcurl", ["hamsLower"], ["Lower hamstrings", "أسفل الفخذ الخلفي"]], ["legext", ["rectusFemoris"], ["Middle quads", "منتصف الفخذ الأمامي"]],
    ["calf", ["calves"], ["Calves", "السمانة"]], ["glutes", ["glutes"], ["Glutes", "المؤخرة"]]],
  Core: [["core", ["upperAbs"], ["Upper abs", "أعلى البطن"]], ["core", ["lowerAbs"], ["Lower abs", "أسفل البطن"]], ["core", ["obliques"], ["Obliques", "الخواصر"]]],
};
// Which movement groups train each muscle, most important first.
export const MUSCLE_ORDER = Object.fromEntries(Object.entries(ANGLES).map(([m, list]) => [m, list.map(([g]) => g)]));

// An exercise leads with one of these parts (its first main muscle).
const aims = (parts) => (e) => parts.includes(musclesOf(e).primary[0]);
const slotMain = (s) => (s?.custom ? customMuscles(s.muscle, s.parts) : musclesOf(s?.ex)).primary;
const leads = (slot, parts) => parts.includes(slotMain(slot)[0]);
const slotParts = (s) => partsOf(slotMain(s));
// A slot covers a part when it works it as a main muscle (a whole-muscle curl covers every head).
export const covers = (slot, parts) => slotParts(slot).some((k) => parts.includes(k));
// Which parts of a muscle today's exercises cover: [{ label: [en, ar], done }].
export const coverage = (muscle, slots = []) => (ANGLES[muscle] || []).map(([, parts, label]) => ({ label, done: slots.some((s) => covers(s, parts)) }));

// About 3 sets × (set + rest) ≈ 8–9 minutes per exercise.
export const exercisesFor = (minutes) => clamp(Math.round((minutes || 60) / 8.5), 3, 9);

export function setsFor(group, { experience = "mid", focus = "muscle", first = false } = {}) {
  const g = GROUPS[group];
  if (!g) return 3;
  let sets = 3;
  if (!g.compound && experience === "new") sets = 2;
  if (g.compound && experience === "adv") sets = 4;
  if (first && g.compound && focus === "strength") sets = Math.max(sets, 4);
  return sets;
}

export function repsFor(group, { focus = "muscle", first = false } = {}) {
  const g = GROUPS[group];
  if (!g) return [8, 12];
  if (g.compound && (focus === "strength" || (focus === "mix" && first))) return g.reps.strength;
  return g.reps.muscle;
}

const setOrder = (a, b) =>
  (a.set_no ?? 99) - (b.set_no ?? 99) ||
  String(a.created_at || "").localeCompare(String(b.created_at || "")) ||
  String(a.id || "").localeCompare(String(b.id || ""));

// Every past session of one library exercise, newest first:
// [{ date, sets: [{ weight_kg, reps, effort }] }]
export function liftHistory(logs, exerciseId, match) {
  const by = new Map();
  const target = canonicalId(exerciseId);
  const isIt = match || ((l) => logExerciseId(l) === target);
  for (const l of logs || []) {
    if (!l || !isIt(l)) continue;
    const d = normalizeDate(l.date);
    const w = coerceNumber(l.weight_kg), r = coerceNumber(l.reps);
    if (!d || w == null || r == null) continue;
    if (!by.has(d)) by.set(d, []);
    by.get(d).push({ weight_kg: w, reps: r, effort: l.effort || null, set_no: l.set_no ?? null, created_at: l.created_at || null, id: l.id });
  }
  return [...by.entries()]
    .sort((a, b) => (a[0] < b[0] ? 1 : -1))
    .map(([date, sets]) => ({ date, sets: sets.sort(setOrder) }));
}

// The most recent date an exercise was logged ("" if never).
function lastDate(logs, exerciseId) {
  let best = "";
  for (const l of logs || []) if (logExerciseId(l) === exerciseId && l.date > best) best = l.date;
  return best;
}

// Pick an exercise for a group: the one you used last (so your numbers carry
// on), else the first that fits your equipment and joints.
// `match` narrows it to exercises for one part of the muscle (when any fit).
export function pickExercise(group, logs, opts = {}, exclude = new Set(), variant = 0, match = null) {
  const all = groupItems(group).filter((e) => usable(e, opts) && !exclude.has(e.id));
  const aimed = match ? all.filter(match) : [];
  const options = aimed.length ? aimed : all;
  if (!options.length) return null;
  if (variant === 0) {
    const used = options.map((e) => ({ e, d: lastDate(logs, e.id) })).filter((x) => x.d).sort((a, b) => (a.d < b.d ? 1 : -1));
    if (used.length) return used[0].e.id;
  }
  // With weights available, default to loaded exercises; bodyweight ones stay one swap away.
  const loaded = options.filter((e) => !(e.equip.length === 1 && e.equip[0] === "body"));
  const pool = opts.equipment !== "bw" && loaded.length ? loaded : options;
  return pool[variant % pool.length].id;
}

// Today's session from the muscles you picked: round-robin over the muscles so
// each gets its most important movement first, sized to the time you have.
export function buildSession({ muscles = [], logs = [], profile = {}, minutes } = {}) {
  const opts = { equipment: profile.equipment || "gym", pain: profile.pain || [] };
  const experience = profile.experience || "mid";
  const focus = profile.focus || "muscle";
  const n = exercisesFor(minutes ?? profile.session_min ?? 60);
  const queues = muscles.filter((m) => ANGLES[m]).map((m) => ({ m, list: [...ANGLES[m]], own: new Map() }));
  const used = new Map();
  const usedEx = new Set();
  const slots = [];

  let guard = 0;
  while (slots.length < n && queues.some((q) => q.list.length) && guard++ < 50) {
    for (const q of queues) {
      if (slots.length >= n) break;
      while (q.list.length) {
        const [g, parts] = q.list.shift();
        // A group already used by another muscle (rear delts for Back + Shoulders) is skipped.
        if ((used.get(g) || 0) > (q.own.get(g) || 0)) continue;
        const ex = pickExercise(g, logs, opts, usedEx, 0, aims(parts));
        if (!ex) continue;
        usedEx.add(ex);
        used.set(g, (used.get(g) || 0) + 1);
        q.own.set(g, (q.own.get(g) || 0) + 1);
        slots.push({ group: g, ex, muscle: q.m });
        break;
      }
    }
  }
  // Big lifts first, while you're fresh.
  const ordered = [...slots].sort((a, b) => (GROUPS[b.group].compound ? 1 : 0) - (GROUPS[a.group].compound ? 1 : 0));
  return ordered.map((s, i) => ({
    id: `s${i}`, group: s.group, ex: s.ex, muscle: s.muscle,
    sets: setsFor(s.group, { experience, focus, first: i === 0 }),
    reps: repsFor(s.group, { focus, first: i === 0 }),
  }));
}

// Smallest sensible jump in load for an exercise.
export function weightStep(exerciseId, kg) {
  const ex = BY_ID[exerciseId];
  if (!ex) return 2.5;
  if (ex.equip.includes("body") && ex.equip.length === 1) return 0;   // bodyweight: progress reps
  if (ex.equip.includes("dumbbell")) return kg < 10 ? 1 : 2;
  if (["squat", "hinge", "legpress", "glutes"].includes(ex.group) && kg >= 60) return 5;
  return 2.5;
}

const top = (sess) => Math.max(...sess.sets.map((s) => s.weight_kg));
const atTop = (sess) => { const t = top(sess); return sess.sets.filter((s) => s.weight_kg === t); };
const minAtTop = (sess) => Math.min(...atTop(sess).map((s) => s.reps));

// ─── When to add weight or a set ────────────────────────────────────────────
// The app stays quiet while you train. It suggests something only once a weight
// has been the same for a good while, and then not again for two weeks.
// What the numbers rest on:
//  · ACSM position stand (2009): add 2–10% once you do more reps than the target.
//  · Plotkin et al. (2022): adding reps or adding load build muscle about equally,
//    so reps still climbing on the same weight is progress and needs no advice.
//  · Grgic et al. (2020): the same lift varies about 4% from day to day, so one
//    good or bad session says little.
//  · Adding sets every 2 weeks or every 4 weeks gave the same gains in trained
//    women over 12 weeks, so waiting costs nothing. No study names an exact wait:
//    four weeks is our careful choice.
//  · Scarpelli et al. (2020): a small rise on your own past sets (about 20%) beat a
//    fixed number; rises of 30–60% added no muscle in trained men (2024). So: one set.
//  · Remmert et al. (2025, preprint): past about 11 sets for a muscle in one
//    workout, helpers counted as half, more sets show no clear benefit.
export const STEADY_DAYS = 28, STEADY_SESSIONS = 4, REMIND_DAYS = 14;
const BREAK_DAYS = 21, MAX_JUMP = 0.1, MUSCLE_SETS = 11, EXERCISE_SETS = 5;
const daysFrom = (a, b) => Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / 86400000);
const repsAtTop = (sess) => atTop(sess).reduce((a, s) => a + s.reps, 0) / atTop(sess).length;
const mean = (list) => list.reduce((a, x) => a + x, 0) / list.length;

// The sessions, newest first, since the weight or the number of sets last went
// up. One lighter day in between is ignored; two in a row, a heavier day or
// three weeks off start the count again.
export function steadySessions(history) {
  const w = top(history[0]), run = [];
  let lighter = 0;
  for (let i = 0; i < history.length; i++) {
    const h = history[i], at = top(h);
    if (at > w || (i && daysFrom(h.date, history[i - 1].date) > BREAK_DAYS)) break;
    if (at < w) { if (++lighter > 1) break; continue; }
    lighter = 0;
    run.push(h);
  }
  let most = 0, from = run.length - 1;
  for (let i = run.length - 1; i >= 0; i--) if (run[i].sets.length > most) { most = run[i].sets.length; from = i; }
  return run.slice(0, from + 1);
}

// null (nothing to say, almost always) or { kind, why, ... }:
//   up: add the smallest plate (you own this weight) · set: add one set (weight and reps are stuck)
//   swap: stuck, and this muscle already gets enough sets → another exercise
// `today`: the day of the workout. `muscleSets`: sets this muscle gets in it (see muscleLoad).
// `remind`: say it on the first workout after 4 weeks, then every 2 weeks; false = whenever it holds.
export function recommend(exerciseId, history, [lo, hi], { today = localISO(), muscleSets = 0, remind = true } = {}) {
  if (!history?.[0]?.sets.length || daysFrom(history[0].date, today) > BREAK_DAYS) return null;
  const run = steadySessions(history), last = run[0];
  const days = daysFrom(run[run.length - 1].date, today);
  if (days < STEADY_DAYS || run.length < STEADY_SESSIONS) return null;
  if (remind && run.length > STEADY_SESSIONS) {
    const turn = (d) => Math.floor((d - STEADY_DAYS) / REMIND_DAYS);
    if (turn(days) === turn(daysFrom(run[run.length - 1].date, last.date))) return null;   // said it last time
  }

  const w = top(last), step = weightStep(exerciseId, w), two = run.slice(0, 2);
  const sets = Math.max(...two.map((h) => h.sets.length));
  const strong = two.every((h) => minAtTop(h) >= hi);
  const easy = two.every((h) => minAtTop(h) >= lo && h.sets.every((s) => s.effort === "easy"));
  const room = sets < EXERCISE_SETS && Math.max(muscleSets, sets) + 1 <= MUSCLE_SETS;
  const jump = strong && easy && (step * 2) / w <= MAX_JUMP ? step * 2 : step;
  const out = (kind, why) => ({
    kind, why, from: w, weight: +(w + jump).toFixed(2), add: jump, reps: lo, sets, days, weeks: Math.floor(days / 7), n: run.length,
    canUp: step > 0 && kind !== "swap" && minAtTop(last) > lo, canSet: room,
  });

  if (step > 0 && (strong || easy)) {
    // The smallest plate is a big jump on a light weight: a set first, then the weight.
    if (step / w > MAX_JUMP && room && sets < 4) return out("set", "jump");
    return out("up", strong ? "strong" : "easy");
  }
  // Compare the last two workouts with the two from about four weeks before.
  const recent = run.filter((h) => daysFrom(h.date, today) <= STEADY_DAYS + 7);
  const span = recent.length >= STEADY_SESSIONS ? recent : run.slice(0, STEADY_SESSIONS);
  if (mean(two.map(repsAtTop)) - mean(span.slice(-2).map(repsAtTop)) >= 1) return null;   // reps still climbing
  return room ? out("set", "stuck") : out("swap", "enough");
}

// "5 weeks" in both languages: [en, ar].
export const weeksText = (n) => [`${n} weeks`, n <= 10 ? `${n} أسابيع` : `${n} أسبوع`];

// How many sets the main muscle of `slot` gets in a workout: its own exercises
// count in full, exercises where it only helps count half.
const FAMILY = [[/Chest$/, "chest"], [/^(traps|midTraps|lowerTraps|midBack)$/, "upperBack"], [/Lats$|^lats$/, "lats"], [/^triceps/, "triceps"],
  [/^(biceps|brachialis)/, "biceps"], [/^(quads|rectusFemoris)/, "quads"], [/^hams/, "hamstrings"], [/Abs$/, "abs"], [/^forearm|^brachioradialis/, "forearms"]];
const family = (k) => (FAMILY.find(([re]) => re.test(k)) || [0, k])[1];
export function muscleLoad(slot, slots = []) {
  const works = (s) => (s.custom ? { primary: slotMain(s), secondary: [] } : musclesOf(s.ex));
  const main = family(works(slot).primary[0] || "");
  return slots.reduce((a, s) => {
    const m = works(s), n = s.sets || 0;
    return a + (m.primary.some((k) => family(k) === main) ? n : m.secondary.some((k) => family(k) === main) ? n / 2 : 0);
  }, 0);
}

// Sets for an exercise today: the usual number, or what you did last time when
// that was more — so a set you added stays added.
export function carrySets(exerciseId, base, logs, today = localISO()) {
  const last = liftHistory(logs, exerciseId).find((h) => h.date < today);
  return last && last.sets.length > base ? Math.min(last.sets.length, Math.max(base, EXERCISE_SETS)) : base;
}

// "75×12 · 75×12 · 75×11"
export const setsText = (sets) => (sets || []).map((s) => `${+s.weight_kg}×${s.reps}`).join(" · ");

// Muscle groups trained most recently first, from the stored lifts.
export function lastTrained(logs, now = Date.now()) {
  const out = {};
  for (const l of logs || []) {
    const m = logMuscle(l);
    const d = normalizeDate(l?.date);
    if (m && d && (!out[m] || d > out[m])) out[m] = d;
  }
  const days = {};
  Object.entries(out).forEach(([m, d]) => { days[m] = Math.floor((now - new Date(d + "T00:00:00Z").getTime()) / 86400000); });
  return days;
}

// ─── Your own numbers ───────────────────────────────────────────────────────
// The suggestion is only a starting point: you choose how many exercises per
// muscle and how many sets, and can add any exercise (or one of your own).

export const MAX_PER_MUSCLE = 6;
export const slotMuscle = (s) => s.muscle || GROUPS[s.group]?.muscle || null;

// Today's exercises in one block per muscle: the muscles in the order you
// picked them, then any other muscle in the order it first appears. Inside a
// block the exercises keep their order. [{ muscle, slots }]
export function groupSlots(slots = [], order = []) {
  const blocks = new Map();
  for (const m of order) blocks.set(m, []);
  for (const s of slots) {
    const m = slotMuscle(s);
    if (!blocks.has(m)) blocks.set(m, []);
    blocks.get(m).push(s);
  }
  return [...blocks].filter(([, list]) => list.length).map(([muscle, list]) => ({ muscle, slots: list }));
}

// Exercises per muscle the suggestion would give for this time.
export function recommendedCounts({ muscles = [], logs = [], profile = {}, minutes } = {}) {
  const out = Object.fromEntries(muscles.map((m) => [m, 0]));
  buildSession({ muscles, logs, profile, minutes }).forEach((s) => { out[s.muscle] = (out[s.muscle] || 0) + 1; });
  return out;
}

// Movement groups for a muscle: the usual order first, then the rest.
export function groupsFor(muscle) {
  const base = MUSCLE_ORDER[muscle] || [];
  const extra = Object.keys(GROUPS).filter((g) => GROUPS[g].muscle === muscle && !base.includes(g));
  return [...new Set([...base, ...extra])];
}

let seq = 0;
export const newSlotId = (prefix = "x") => `${prefix}${Date.now().toString(36)}${(seq++).toString(36)}`;

export function makeSlot({ group, ex, muscle, profile = {}, sets, first = false, manual = false }) {
  return {
    id: newSlotId(manual ? "m" : "a"), group, ex, origEx: ex, muscle: muscle || GROUPS[group]?.muscle, manual,
    sets: sets ?? setsFor(group, { experience: profile.experience, focus: profile.focus, first }),
    reps: repsFor(group, { focus: profile.focus, first }),
  };
}

// Your own exercise, not in the library. History is matched by its name.
export function makeCustomSlot({ name, muscle, sets = 3, parts }) {
  return { id: newSlotId("c"), custom: true, manual: true, name: String(name).trim(), muscle, group: null, ex: null, sets, reps: [8, 12], ...(parts?.length ? { parts } : null) };
}
export const customMatch = (name) => {
  const k = String(name || "").trim().toLowerCase();
  return (l) => String(l?.exercise || "").trim().toLowerCase() === k;
};

// Re-shape a session to the counts you set: keeps the exercises already there
// (with their swaps, their own number of sets and logged sets), adds or drops
// from the end per muscle. New exercises get `sets` if you set one for every
// exercise. Exercises you added yourself are never touched.
export function adjustSession(slots = [], { muscles = [], counts = {}, sets = null, logs = [], profile = {} } = {}) {
  const opts = { equipment: profile.equipment || "gym", pain: profile.pain || [] };
  const manual = slots.filter((s) => s.manual);
  const kept = [];
  for (const m of muscles) {
    const want = Math.max(0, Math.min(MAX_PER_MUSCLE, counts[m] ?? 0));
    kept.push(...slots.filter((s) => !s.manual && slotMuscle(s) === m).slice(0, want).map((s) => ({ ...s, muscle: m })));
  }
  const used = new Set([...kept, ...manual].map((s) => s.ex).filter(Boolean));
  const out = [...kept];
  for (const m of muscles) {
    const want = Math.max(0, Math.min(MAX_PER_MUSCLE, counts[m] ?? 0));
    // Each new exercise aims at the part of the muscle that the exercises so
    // far lead with least (an untouched one first); then round again.
    const plan = ANGLES[m] || groupsFor(m).map((g) => [g, null]);
    const skip = new Set();
    let have = out.filter((s) => slotMuscle(s) === m).length, tries = 0;
    while (have < want && tries++ < 40) {
      const mine = out.filter((s) => slotMuscle(s) === m);
      const load = plan.map(([g, parts], i) => (skip.has(i) ? Infinity : mine.filter((s) => (parts ? leads(s, parts) : s.group === g)).length));
      const i = load.indexOf(Math.min(...load));
      if (!Number.isFinite(load[i])) break;
      const [g, parts] = plan[i];
      const ex = pickExercise(g, logs, opts, used, 0, parts ? aims(parts) : null);
      if (!ex) { skip.add(i); continue; }
      used.add(ex);
      const slot = makeSlot({ group: g, ex, muscle: m, profile, sets: sets || undefined });
      out.push(sets ? slot : { ...slot, sets: carrySets(ex, slot.sets, logs) });
      have++;
    }
  }
  // Big lifts first, then the exercises you added.
  const ordered = out.sort((a, b) => (GROUPS[b.group]?.compound ? 1 : 0) - (GROUPS[a.group]?.compound ? 1 : 0));
  return [...ordered, ...manual];
}

export const MAX_SETS = 12;

// One number of sets for every exercise — never fewer than the sets already saved.
export function setAllSets(slots = [], n, done = {}) {
  return slots.map((s) => ({ ...s, sets: Math.max(n, (done[s.id] || []).length) }));
}

// The suggested sets for each exercise (as when it was added).
export function suggestedSets(slots = [], profile = {}, done = {}) {
  return slots.map((s) => (s.custom ? s : {
    ...s, sets: Math.max((done[s.id] || []).length, setsFor(s.group, { experience: profile.experience, focus: profile.focus })),
  }));
}

// ─── Same as last time ──────────────────────────────────────────────────────
// Your past workouts, newest first: one per day, the exercises in the order
// you did them and how many sets you logged — so a session can be repeated.
//   [{ date, muscles: [...], items: [{ id, name, muscle, sets }] }]
export function pastWorkouts(logs, { before } = {}) {
  const days = new Map();
  for (const l of logs || []) {
    const d = normalizeDate(l?.date);
    if (!d || (before && d >= before)) continue;
    const id = logExerciseId(l);
    const name = String(l.exercise || "").trim();
    if (!id && !name) continue;
    const key = id || `name:${name.toLowerCase()}`;
    if (!days.has(d)) days.set(d, new Map());
    const day = days.get(d);
    const when = String(l.created_at || "");
    if (!day.has(key)) {
      day.set(key, { id, name: id ? BY_ID[id].name[0] : name, muscle: logMuscle(l) || (id ? GROUPS[BY_ID[id].group].muscle : null), sets: 0, first: when, ref: String(l.id || "") });
    }
    const e = day.get(key);
    e.sets += 1;
    if (when && (!e.first || when < e.first)) e.first = when;
  }
  return [...days.entries()]
    .sort((a, b) => (a[0] < b[0] ? 1 : -1))
    .map(([date, day]) => {
      const items = [...day.values()]
        .sort((a, b) => a.first.localeCompare(b.first) || a.ref.localeCompare(b.ref))
        .map(({ id, name, muscle, sets }) => ({ id, name, muscle, sets }));
      return { date, items, muscles: [...new Set(items.map((i) => i.muscle).filter(Boolean))] };
    });
}

// The exercises from the last time you trained this muscle (or null).
export function lastTimeFor(muscle, workouts) {
  for (const w of workouts || []) {
    const items = w.items.filter((i) => i.muscle === muscle);
    if (items.length) return { date: w.date, items };
  }
  return null;
}

// Session slots from a past workout's exercises, with the sets you did.
// `mine(name)` finds the details (parts, photo) of an exercise you added yourself.
export function slotsFromItems(items = [], { profile = {}, muscle, mine } = {}) {
  return items.map((i) => {
    const sets = Math.max(1, Math.min(MAX_SETS, i.sets || 3));
    const m = muscle || i.muscle;
    if (i.id && BY_ID[i.id]) {
      const g = BY_ID[i.id].group;
      return { ...makeSlot({ group: g, ex: i.id, muscle: m || GROUPS[g].muscle, profile, sets }), fromLast: true };
    }
    const own = mine?.(i.name);
    return { ...makeCustomSlot({ name: i.name, muscle: m || own?.muscle || "Chest", sets, parts: own?.parts }), fromLast: true };
  });
}

// Same exercise already in the list (library id, or your own by name)?
export const sameExercise = (a, b) => (a.ex && a.ex === b.ex) || (!!a.custom && !!b.custom && a.name.toLowerCase() === b.name.toLowerCase());

// ─── Records ────────────────────────────────────────────────────────────────
// Estimated one-rep max (Epley), capped at 12 reps where it stays sensible.
export const e1rm = (w, r) => (w > 0 && r > 0 ? w * (1 + Math.min(r, 12) / 30) : 0);

// Your best before today for one exercise (from liftHistory, today left out).
export function bestOf(history) {
  let weight = 0, oneRm = 0, reps = 0, any = false;
  for (const h of history || []) {
    for (const s of h.sets || []) {
      any = true;
      weight = Math.max(weight, s.weight_kg || 0);
      oneRm = Math.max(oneRm, e1rm(s.weight_kg, s.reps));
      if (!(s.weight_kg > 0)) reps = Math.max(reps, s.reps || 0);
    }
  }
  return any ? { weight, oneRm, reps } : null;
}

// Does a set beat those bests? "weight" (heaviest ever), "e1rm" (more reps at a
// weight = stronger), "reps" (bodyweight) — or null. The first time is not a record.
export function recordKind(set, best) {
  if (!best || !set) return null;
  const w = set.kg ?? set.weight_kg ?? 0, r = set.reps || 0;
  if (w > 0 && w > best.weight) return "weight";
  if (w > 0 && e1rm(w, r) > best.oneRm + 0.01) return "e1rm";
  if (!(w > 0) && best.reps > 0 && r > best.reps) return "reps";
  return null;
}

// The one set today that is the record (the strongest of those that beat your best).
export function recordIndex(done, best) {
  let at = -1, top = 0;
  (done || []).forEach((d, i) => {
    if (!d || !recordKind(d, best)) return;
    const score = d.kg > 0 ? e1rm(d.kg, d.reps) : d.reps;
    if (score > top) { top = score; at = i; }
  });
  return at;
}

// Total weight moved: Σ kg × reps (bodyweight sets add nothing).
export const volumeOf = (sets) => Math.round((sets || []).reduce((a, s) => a + (s && (s.kg ?? s.weight_kg) > 0 ? (s.kg ?? s.weight_kg) * (s.reps || 0) : 0), 0));

// Rest between sets: big lifts 2 min (3 for strength), small ones 1:30 — or what you set.
export function restSeconds({ compound, focus, saved }) {
  if (saved > 0) return saved;
  return compound ? (focus === "strength" ? 180 : 120) : 90;
}
