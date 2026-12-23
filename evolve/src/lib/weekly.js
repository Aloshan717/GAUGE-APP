// EVOLVE — the two-week report and the calorie check-in.
//
// Every other Sunday: a look back at the two weeks before (Sunday … Saturday),
// led by your goals — where each one stands, the pace it needs from here vs
// your pace, when you'd get there, and the food (deficit) and training it
// takes — then training (days, time, sets, weight moved, sets per muscle,
// every exercise with its best set and how it moved since last time, records),
// food (calories and protein against each day's target), burn (body +
// movement), weight and InBody, the change from the two weeks before and what
// to do next, goals first. And a calorie check-in: your real burn, measured
// from what you ate and how your weight moved, and the calorie target that
// matches your goal. The target in use only changes when you tap "Apply".
import { byDay, coerceNumber, countsFrom, normalizeDate, mergeWeightSeries, withMuscleKg, goalStartDate, goalTracks } from "./core.js";
import { judged, judgedFrom } from "./goalview.js";
import { addDays, adaptiveMaintenance, maintenance, dailyTargets, burnByDate, arrival, typicalMuscleRate, goalDirection } from "./body.js";
import { BY_ID, MUSCLES, MUSCLE_NAMES, logExerciseId, logMuscle } from "./exercises.js";
import { e1rm, liftHistory, recommend, muscleLoad, repsFor, volumeOf, weeksText } from "./train.js";

const DAY = 86400000;
const t0 = (d) => new Date(`${d}T00:00:00Z`).getTime();
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
const avg = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
export const REPORT_DAY = 0;        // Sunday — weeks run Sunday → Saturday
export const PERIOD_DAYS = 14;      // a report covers two weeks
const REPORT_ANCHOR = "2026-11-15"; // a report Sunday: reports come every other Sunday from it
export const MAX_STEP = 150;        // the most a check-in moves your target, kcal/day
export const MIN_LOGGED = 10;       // days of food logged in the two weeks for a check-in

// The two weeks the latest report covers: the 14 days before the latest report Sunday.
export function reportPeriod(today) {
  const dow = new Date(`${today}T12:00:00Z`).getUTCDay();
  let key = addDays(today, -((dow - REPORT_DAY + 7) % 7));
  if (Math.abs(Math.round((t0(key) - t0(REPORT_ANCHOR)) / (7 * DAY))) % 2 === 1) key = addDays(key, -7);
  return { key, from: addDays(key, -PERIOD_DAYS), to: addDays(key, -1) };
}
// The report n periods before this one, and the latest n reports (newest first).
export const periodBefore = (p, n = 1) => { const key = addDays(p.key, -PERIOD_DAYS * n); return { key, from: addDays(key, -PERIOD_DAYS), to: addDays(key, -1) }; };
export const pastPeriods = (today, n = 8) => Array.from({ length: n }, (_, i) => periodBefore(reportPeriod(today), i));

// Same goal = same locked target. A new goal starts a new lock.
export const goalKey = (g) => (g ? [g.id, g.target_weight, g.target_body_fat, g.target_muscle_kg, g.target_date].join("|") : null);

// Weight change across the week from whatever weigh-ins / InBody you have:
// the last reading by the week's end vs the last one before the week started.
export function weekWeight(weights, scans, { from, to }) {
  const series = mergeWeightSeries(weights, scans);
  const end = [...series].reverse().find((p) => p.date <= to && p.date >= addDays(from, -3));
  const start = [...series].reverse().find((p) => p.date < from && p.date >= addDays(from, -14) && (!end || p.date < end.date));
  if (!end) return { end: null, start: null };
  if (!start) return { end, start: null };
  const days = (t0(end.date) - t0(start.date)) / DAY;
  const delta = +(end.weight - start.weight).toFixed(1);
  return { end, start, delta, perWeek: days > 0 ? +((delta / days) * 7).toFixed(2) : null };
}

export function calorieCheckin({ goal, profile = {}, body, days, sessions, weights, scans, current, to }) {
  if (!goal || !current) return { status: "no-goal" };
  const end = t0(to) + DAY - 1;
  const start = goalStartDate(goal);
  if (start && (t0(to) - t0(start)) / DAY < 13) return { status: "early" };
  const logged = (days || []).filter((r) => { const d = normalizeDate(r?.date); return d && d >= addDays(to, -(PERIOD_DAYS - 1)) && d <= to && coerceNumber(r.kcal_in) >= 600; }).length;
  if (logged < MIN_LOGGED) return { status: "need-food", logged };
  // Your real burn: average eaten − weight change (7,700 kcal per kg). Longer
  // windows when weigh-ins are spread out.
  let ad = null;
  for (const w of [21, 28, 35]) { ad = adaptiveMaintenance({ days, weights, scans, now: end, window: w }); if (ad) break; }
  if (!ad) return { status: "need-weight", logged };
  const blended = maintenance({ profile, body, days, sessions, weights, scans, now: end });
  const fresh = dailyTargets({ goal, body, maint: { ...blended, kcal: ad.kcal }, profile, now: end });
  if (!fresh?.kcal) return { status: "need-weight", logged };
  const change = clamp(Math.round((fresh.kcal - current) / 10) * 10, -MAX_STEP, MAX_STEP);
  const base = { burn: ad.kcal, avgIn: ad.avgIn, kgPerWeek: ad.kgPerWeek, current, logged, goalPerWeek: fresh.ratePct && body?.weight ? -(+(body.weight * fresh.ratePct / 100).toFixed(2)) : null, direction: fresh.direction };
  if (Math.abs(change) < 40) return { status: "ok", ...base, suggested: current, change: 0 };
  return { status: "adjust", ...base, suggested: current + change, change };
}

const inRange = ({ from, to }) => (d) => { const x = normalizeDate(d); return !!x && x >= from && x <= to; };
const exKey = (l) => logExerciseId(l) || `own:${String(l?.exercise || "").trim().toLowerCase()}`;
const r0 = (n) => (n == null ? null : Math.round(n));

// Training in one week: days, time, sets, weight moved, sets per muscle.
function trainingIn(data, week) {
  const inWeek = inRange(week);
  const logs = (data.logs || []).filter((l) => inWeek(l.date) && coerceNumber(l.reps) > 0);
  const sessions = (data.sessions || []).filter((s) => inWeek(s.date) && coerceNumber(s.duration_min) > 0);
  const days = [...new Set(logs.map((l) => normalizeDate(l.date)))].sort();
  const muscles = {};
  for (const l of logs) { const m = logMuscle(l) || "Other"; muscles[m] = (muscles[m] || 0) + 1; }
  return {
    logs, days, workouts: days.length, sessions: sessions.length,
    minutes: sessions.reduce((a, s) => a + coerceNumber(s.duration_min), 0),
    sets: logs.length, volume: volumeOf(logs.map((l) => ({ kg: coerceNumber(l.weight_kg), reps: coerceNumber(l.reps) }))),
    muscles,
  };
}

// Where each goal stands at the end of the period: now → target, the pace the
// goal needs from here (per week, to the target date) against your pace (the
// trend of your readings), when you'd arrive at that pace — and what it takes:
// the daily deficit the goal asks for vs the one you ran, and the muscle gain
// that's realistic for you right now. In a goal's first weeks its pace isn't judged, here as
// on Home and the Goal page; `judge` is the day it will be, and `before` the goal's first day
// when that came after the period.
export function goalsIn({ data, period, goal, profile = {}, balance, adjust }) {
  if (!goal?.target_date) return null;
  const end = t0(period.to) + DAY - 1;
  const upTo = (rows) => (rows || []).filter((r) => { const d = normalizeDate(r?.date); return d && d <= period.to; });
  const mine = data.mine || data, began = countsFrom(goal, mine.inbody), later = began && began > period.to ? began : null;
  const scans = upTo(data.inbody), own = later ? data : mine;   // before the goal: where you stood, from all your readings
  const tracks = goalTracks({ goal, weights: upTo(own.weights), scans: upTo(own.inbody), now: end });
  const daysLeft = Math.round((t0(goal.target_date) - t0(period.key)) / DAY);
  const rows = [];
  for (const key of ["weight", "bodyFat", "muscle"]) {
    const tr = tracks[key];
    if (!tr || tr.target == null) continue;
    const unit = key === "bodyFat" ? "%" : "kg";
    if (tr.curr == null) { rows.push({ key, unit, target: tr.target, status: "nodata" }); continue; }
    const left = +(tr.target - tr.curr).toFixed(2);
    const a = arrival({ ...tr, points: tr.history }, end);   // the report reads your real trend, also from before the start date
    const need = daysLeft > 0 ? +((left / daysLeft) * 7).toFixed(2) : null;
    const pace = a && !a.reached && a.perWeek != null ? +a.perWeek.toFixed(2) : null;
    // The change across these two weeks: the last reading before them vs the last one in them.
    const pts = tr.history;
    const last = pts[pts.length - 1];
    const before = [...pts].reverse().find((p) => p.date < period.from && p.date >= addDays(period.from, -28));
    const change = before && last && last.date >= period.from ? +(coerceNumber(last[tr.field]) - coerceNumber(before[tr.field])).toFixed(1) : null;
    const status = a?.reached || Math.abs(left) < 0.2 ? "done"
      : later || !judged(tr) ? "early"
      : pace == null ? "nodata"
      : pace * Math.sign(left) <= 0 ? "wrong"
      : need != null && Math.abs(pace) >= Math.abs(need) * 0.9 ? "ok" : "behind";
    rows.push({ key, unit, now: tr.curr, target: tr.target, left, need, pace, change, status,
      eta: a?.date || null, late: a?.date ? Math.round((t0(a.date) - t0(goal.target_date)) / DAY) : null });
  }
  if (!rows.length) return null;
  const by = Object.fromEntries(rows.map((x) => [x.key, x]));
  const losing = ["weight", "bodyFat"].some((k) => by[k]?.left < 0);
  let muscle = null;
  if (by.muscle?.left > 0.2) {
    const dir = goalDirection(goal, { weight: tracks.weight.curr, bodyFat: tracks.bodyFat.curr, muscleKg: tracks.muscle.curr });
    const week = typicalMuscleRate({ experience: profile.experience, sex: profile.sex, losing: dir === "lose" || dir === "recomp" }) / 4.345;
    muscle = { needWeek: by.muscle.need, typicalWeek: +week.toFixed(2), realistic: addDays(period.key, Math.ceil((by.muscle.left / week) * 7)) };
  }
  const inPeriod = (rows2) => (rows2 || []).filter((r) => { const d = normalizeDate(r?.date); return d && d >= period.from && d <= period.to; }).length;
  const open = rows.filter((x) => x.status !== "done" && x.now != null);
  return {
    rows, daysLeft, targetDate: goal.target_date, before: later,
    judge: !later && open.length && open.every((x) => x.status === "early") ? open.map((x) => judgedFrom(tracks[x.key])).filter(Boolean).sort().pop() || null : null,
    deficitNeed: losing && adjust != null && adjust < 0 ? -adjust : null,   // what your goal takes off each day's burn
    deficitNow: balance ? -balance.kcal : null,                             // burned − eaten, a day, these two weeks
    muscle,
    lastScan: scans.map((s) => normalizeDate(s.date)).filter(Boolean).sort().pop() || null,
    weighIns: inPeriod(data.weights) + inPeriod(data.inbody),
  };
}

// Food in a period: averages over the days you logged, and the average of
// those days' targets (each day's burn with your goal's deficit — targetFor —
// or the plan on a day with no burn).
function foodIn(data, week, { target, proteinTarget, targetFor }) {
  const inWeek = inRange(week);
  const rows = (data.days || []).filter((r) => inWeek(r.date) && coerceNumber(r.kcal_in) >= 300);
  const kcal = avg(rows.map((r) => coerceNumber(r.kcal_in)));
  const protein = avg(rows.map((r) => coerceNumber(r.protein_g) || 0));
  const burns = targetFor ? burnByDate(data.days, data.sessions) : null;
  const dayT = rows.map((r) => (targetFor ? targetFor(burns.get(normalizeDate(r.date))) : null));
  const targets = dayT.map((d) => d?.kcal ?? target).filter((v) => v > 0);
  return {
    days: rows.length, kcal: r0(kcal), protein: r0(protein), target: targets.length ? r0(avg(targets)) : target || null, proteinTarget: proteinTarget || null,
    liveDays: dayT.filter((d) => d?.live).length,
    proteinHit: proteinTarget ? rows.filter((r) => (coerceNumber(r.protein_g) || 0) >= proteinTarget * 0.9).length : null,
  };
}

// Burn in a period: the average whole day (body + movement) from the watch.
function burnIn(data, week, resting) {
  const inWeek = inRange(week);
  const vals = [...burnByDate(data.days, data.sessions).entries()].filter(([d, v]) => inWeek(d) && v > 0).map(([, v]) => v);
  if (!vals.length) return null;
  const a = Math.round(avg(vals));
  const bodyPart = resting > 0 ? Math.min(a, Math.round(resting)) : null;
  return { avg: a, days: vals.length, body: bodyPart, moving: bodyPart != null ? a - bodyPart : null };
}

// Each exercise of the week: sets, best set, heaviest weight, and the change
// from the last time before the week; and, for a weight that has been the same
// for about four weeks, what to do with it next time.
function exercisesIn(data, week, train, profile) {
  const before = (data.logs || []).filter((l) => normalizeDate(l.date) && normalizeDate(l.date) < week.from && coerceNumber(l.reps) > 0);
  const upTo = (data.logs || []).filter((l) => normalizeDate(l.date) && normalizeDate(l.date) <= week.to);
  const byKey = new Map();
  for (const l of train.logs) { const k = exKey(l); if (!byKey.has(k)) byKey.set(k, []); byKey.get(k).push(l); }
  const out = [];
  for (const [k, rows] of byKey) {
    const id = k.startsWith("own:") ? null : k;
    const ex = id ? BY_ID[id] : null;
    const best = rows.reduce((a, l) => { const s = e1rm(coerceNumber(l.weight_kg), coerceNumber(l.reps)); return s > a.s ? { s, kg: coerceNumber(l.weight_kg), reps: coerceNumber(l.reps) } : a; }, { s: -1, kg: 0, reps: 0 });
    const top = Math.max(...rows.map((l) => coerceNumber(l.weight_kg) || 0));
    const prevRows = before.filter((l) => exKey(l) === k);
    const prevDate = prevRows.map((l) => normalizeDate(l.date)).sort().pop() || null;
    const prevTop = prevDate ? Math.max(...prevRows.filter((l) => normalizeDate(l.date) === prevDate).map((l) => coerceNumber(l.weight_kg) || 0)) : null;
    const prevBest = prevRows.length ? Math.max(...prevRows.map((l) => e1rm(coerceNumber(l.weight_kg), coerceNumber(l.reps)))) : null;
    // Same top weight as last time? Then the reps tell how it moved.
    const topReps = Math.max(...rows.filter((l) => (coerceNumber(l.weight_kg) || 0) === top).map((l) => coerceNumber(l.reps) || 0));
    const prevTopReps = prevDate ? Math.max(...prevRows.filter((l) => normalizeDate(l.date) === prevDate && (coerceNumber(l.weight_kg) || 0) === prevTop).map((l) => coerceNumber(l.reps) || 0)) : null;
    let next = null;
    if (ex) {
      const history = liftHistory(upTo, id), sets = new Map();
      train.logs.filter((l) => normalizeDate(l.date) === history[0]?.date).forEach((l) => { const e = logExerciseId(l); if (BY_ID[e]) sets.set(e, (sets.get(e) || 0) + 1); });
      next = recommend(id, history, repsFor(ex.group, { focus: profile.focus }), { today: week.to, remind: false, muscleSets: muscleLoad({ ex: id }, [...sets].map(([e, n]) => ({ ex: e, sets: n }))) });
    }
    out.push({
      key: k, id, name: ex ? ex.name : [rows[0].exercise || "?", rows[0].exercise || "?"], muscle: logMuscle(rows[0]),
      sets: rows.length, days: new Set(rows.map((l) => normalizeDate(l.date))).size,
      best: { kg: best.kg, reps: best.reps }, top, prevTop, prevDate, change: prevTop != null ? +(top - prevTop).toFixed(2) : null,
      repsChange: prevTop != null && top === prevTop && prevTopReps != null ? topReps - prevTopReps : null,
      record: prevBest != null && best.s > prevBest + 0.01, next,
    });
  }
  const order = (m) => { const i = MUSCLES.indexOf(m); return i < 0 ? 99 : i; };
  return out.sort((a, b) => order(a.muscle) - order(b.muscle) || b.sets - a.sets);
}

// A short summary of one week, to compare with.
function summaryOf(data, week, ctx) {
  const tr = trainingIn(data, week);
  const food = foodIn(data, week, ctx);
  const burn = burnIn(data, week, ctx.resting);
  const w = weekWeight(data.weights, data.inbody, week);
  return { workouts: tr.workouts, minutes: tr.minutes, sets: tr.sets, volume: tr.volume, kcal: food.kcal, protein: food.protein, burn: burn?.avg ?? null, weight: w.end && w.end.date >= week.from ? w.end.weight : null };
}

// targetFor(burn) gives a day's target from its burn; adjust is what your goal
// takes off the burn now (both optional: without them every day uses `current`).
export function weeklyReport({ week, data, profile = {}, body, current, protein, resting, targetFor, adjust = null }) {
  const { from, to } = week;
  const ctx = { target: current, proteinTarget: protein, resting, targetFor };
  const train = trainingIn(data, week);
  const exercises = exercisesIn(data, week, train, profile);
  const food = foodIn(data, week, ctx);
  const burn = burnIn(data, week, resting);
  const balance = food.days >= 3 && burn && burn.days >= 3 ? { kcal: food.kcal - burn.avg, kgPerWeek: +(((food.kcal - burn.avg) * 7) / 7700).toFixed(2) } : null;

  // InBody done this week vs the one before it.
  const scans = withMuscleKg(data.inbody || []).filter((s) => normalizeDate(s.date)).sort(byDay);
  const lastIdx = scans.map((s) => inRange(week)(s.date)).lastIndexOf(true);
  let inbody = null;
  if (lastIdx >= 0) {
    const s = scans[lastIdx], p = scans[lastIdx - 1];
    inbody = { date: s.date, fat: coerceNumber(s.body_fat), muscle: s.muscle_kg ?? null,
      fatDelta: p && s.body_fat != null && p.body_fat != null ? +(s.body_fat - p.body_fat).toFixed(1) : null,
      muscleDelta: p && s.muscle_kg != null && p.muscle_kg != null && s.muscle_kind === p.muscle_kind ? +(s.muscle_kg - p.muscle_kg).toFixed(1) : null };
  }

  const burns = burnByDate(data.days, data.sessions);
  const r = {
    from, to, key: week.key,
    weight: weekWeight(data.weights, data.inbody, week),
    food: { ...food, daily: Array.from({ length: Math.round((t0(to) - t0(from)) / DAY) + 1 }, (_, i) => {
      const date = addDays(from, i);
      const row = (data.days || []).find((x) => normalizeDate(x.date) === date) || {};
      const burnDay = burns.get(date) || null;
      return { date, kcal: coerceNumber(row.kcal_in) || null, protein: coerceNumber(row.protein_g) || null, burn: burnDay,
        target: (targetFor ? targetFor(burnDay)?.kcal : null) ?? current ?? null };
    }) },
    burn, balance,
    goals: goalsIn({ data, period: week, goal: data.goal, profile, balance, adjust }),
    training: { workouts: train.workouts, days: train.days, sessions: train.sessions, minutes: train.minutes, sets: train.sets, volume: train.volume, muscles: train.muscles,
      exercises, records: exercises.filter((x) => x.record).map((x) => ({ id: x.id || x.key, name: x.name, kg: x.best.kg, reps: x.best.reps })) },
    inbody,
    prev: summaryOf(data, periodBefore(week), ctx),
    // Measured against what you were asked to eat that week (on average).
    checkin: { ...calorieCheckin({ goal: data.goal, profile, body, days: data.days, sessions: data.sessions, weights: data.weights, scans: data.inbody, current: (food.days && food.target) || current, to }),
      live: food.days > 0 && food.liveDays > food.days / 2, adjust },
  };
  r.recs = weekRecs(r, { profile, data, week });
  return r;
}

// What to do next week, most important first: [{ k: i18n key, p: params, kind }].
// Names come as [English, Arabic] pairs; the report picks the language.
// Params can be numbers, [English, Arabic] pairs, or for the report to format:
// { date }, { signed, digits }, { num, digits } and { metric } (a goal's name).
export function weekRecs(r, { profile = {}, data = {}, week } = {}) {
  const recs = [];
  const tr = r.training;
  const days = week ? Math.round((t0(week.to) - t0(week.from)) / DAY) + 1 : PERIOD_DAYS;
  const weeks = days / 7;
  const round10 = (n) => Math.round(n / 10) * 10;

  // ── Your goals first: what the numbers say it takes ──
  const G = r.goals;
  let energySaid = false;
  if (G) {
    const by = Object.fromEntries(G.rows.map((x) => [x.key, x]));
    const off = ["bodyFat", "weight"].map((k) => by[k]).find((x) => x && x.left < 0 && (x.status === "behind" || x.status === "wrong"));
    if (off && G.deficitNeed && G.deficitNow != null && G.deficitNeed - G.deficitNow >= 50) {
      recs.push({ k: "recDeficitUp", p: { m: { metric: off.key }, x: Math.min(400, round10(G.deficitNeed - G.deficitNow)), d: { signed: Math.round(G.deficitNow), digits: 0 }, g: G.deficitNeed }, kind: "food" });
      energySaid = true;
    } else if (off?.status === "wrong") {
      recs.push({ k: "recWrongWay", p: { m: { metric: off.key }, c: off.change != null ? { signed: off.change, digits: 1 } : "—" }, kind: "food" });
      energySaid = true;
    } else if (off && G.deficitNeed && G.deficitNow != null) {
      // The deficit is there; the readings lag (water, InBody variation) — say so rather than cut more.
      recs.push({ k: off.key === "bodyFat" ? "recBehindOkFat" : "recBehindOkWeight", p: { d: Math.round(G.deficitNow), g: G.deficitNeed }, kind: "good" });
      energySaid = true;
    }
    const w = by.weight;
    if (w && w.left < 0 && w.pace != null && w.pace < 0 && w.need != null && w.now && Math.abs(w.pace) > Math.abs(w.need) * 1.5 && Math.abs(w.pace) / w.now > 0.01) {
      recs.push({ k: "recTooFast", p: { a: { signed: w.pace, digits: 2 }, n: { signed: w.need, digits: 2 }, x: Math.min(300, round10(((Math.abs(w.pace) - Math.abs(w.need)) * 7700) / 7)) }, kind: "food" });
      energySaid = true;
    }
    const mu = by.muscle;
    if (mu && mu.left > 0.2 && !["ok", "done", "early"].includes(mu.status)) {
      const perWeek = MUSCLES.map((m) => [m, (tr.muscles[m] || 0) / weeks]).filter(([m]) => m !== "Core" && m !== "Abs" && m !== "Traps");
      const low = perWeek.filter(([, s]) => s < 10).sort((a, b) => a[1] - b[1])[0];
      recs.push({ k: low ? "recMuscleLow" : "recMuscleGoal", p: { n: { signed: mu.need ?? 0, digits: 2 }, p: r.food.proteinTarget || "—", a: r.food.protein || "—", lm: low ? MUSCLE_NAMES[low[0]] || [low[0], low[0]] : "", ls: low ? Math.round(low[1]) : 0 }, kind: "train" });
    }
    if (mu && G.muscle && G.muscle.needWeek > G.muscle.typicalWeek * 1.5) recs.push({ k: "recMuscleDate", p: { t: { num: mu.target, digits: 1 }, date: { date: G.muscle.realistic } }, kind: "stall" });
    if (by.bodyFat || by.muscle) {
      if (!G.lastScan) recs.push({ k: "recScanNone", p: {}, kind: "sync" });
      else if (G.lastScan < addDays(r.to, -28)) recs.push({ k: "recScan", p: { date: { date: G.lastScan } }, kind: "sync" });
    }
    if (w && G.weighIns < 2 * weeks) recs.push({ k: "recWeighIn", p: { n: G.weighIns }, kind: "sync" });
  }

  const planned = profile.train_days?.length || data.plan?.days?.length || null;
  if (!tr.workouts) recs.push({ k: "recNoTraining", p: {}, kind: "train" });
  else if (planned && tr.workouts < planned * weeks) recs.push({ k: "recFewer", p: { w: tr.workouts, n: Math.round(planned * weeks) }, kind: "train" });

  if (r.food.days && r.food.proteinTarget && r.food.protein < r.food.proteinTarget * 0.9 && !recs.some((x) => x.k === "recMuscleGoal" || x.k === "recMuscleLow")) {
    recs.push({ k: "recProtein", p: { p: r.food.protein, t: r.food.proteinTarget, g: r.food.proteinTarget - r.food.protein }, kind: "food" });
  }
  if (!energySaid && r.food.days >= 3 && r.food.target) {
    const d = r.food.kcal - r.food.target;
    if (d > 150) recs.push({ k: "recEatOver", p: { d }, kind: "food" });
    else if (d < -300) recs.push({ k: "recEatUnder", p: { d: -d }, kind: "food" });
  }
  if (r.food.days < MIN_LOGGED) recs.push({ k: "recLogMore", p: { n: r.food.days, m: MIN_LOGGED }, kind: "food" });

  const steady = (kind, max) => tr.exercises.filter((x) => x.next?.kind === kind).sort((a, b) => b.next.days - a.next.days).slice(0, max)
    .forEach((x) => recs.push({ k: { up: "recUp", set: "recSet", swap: "recStall" }[kind], p: { name: x.name, from: x.next.from, to: x.next.weight, wk: weeksText(x.next.weeks) }, kind: kind === "swap" ? "stall" : "up" }));
  steady("up", 2); steady("set", 1); steady("swap", 1);

  if (!recs.some((x) => x.k === "recMuscleLow")) {
    MUSCLES.map((m) => [m, tr.muscles[m] || 0]).filter(([m, s]) => s > 0 && s < (m === "Legs" ? 10 : m === "Traps" ? 6 : 8) * weeks)
      .sort((a, b) => a[1] - b[1]).slice(0, 2)
      .forEach(([m, s]) => recs.push({ k: "recSetsLow", p: { m: MUSCLE_NAMES[m] || [m, m], s }, kind: "train" }));
  }
  if (week) {   // a muscle you usually train but skipped in this period
    const recent = new Set((data.logs || []).filter((l) => { const d = normalizeDate(l.date); return d && d >= addDays(week.from, -28) && d < week.from; }).map(logMuscle));
    MUSCLES.filter((m) => recent.has(m) && !tr.muscles[m]).slice(0, 1)
      .forEach((m) => recs.push({ k: "recSkipped", p: { m: MUSCLE_NAMES[m] || [m, m] }, kind: "train" }));
  }

  const pv = r.prev?.volume;
  if (pv > 0 && tr.volume > 0) {
    const pct = Math.round(((tr.volume - pv) / pv) * 100);
    if (pct <= -25) recs.push({ k: "recVolDown", p: { pct: -pct }, kind: "train" });
    else if (pct >= 10) recs.push({ k: "recVolUp", p: { pct }, kind: "good" });
  }
  if (!r.burn) recs.push({ k: "recSyncNone", p: {}, kind: "sync" });
  else if (r.burn.days < days * 0.55) recs.push({ k: "recSync", p: { n: r.burn.days }, kind: "sync" });
  if (r.food.proteinHit != null && r.food.proteinHit >= days * 0.7) recs.push({ k: "recProteinGood", p: { n: r.food.proteinHit }, kind: "good" });
  return recs.slice(0, 8);
}

// Anything to look back on this week?
export const hasContent = (r) => !!(r && (r.food.days || r.training.sets || r.weight.end && r.weight.end.date >= r.from || r.inbody));
