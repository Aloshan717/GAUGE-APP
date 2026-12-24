// Evolve logic tests: library, swaps, sessions, advice, plan, energy, goal checks.
import { sb } from "../src/lib/api.js";
import assert from "node:assert/strict";
import { EXERCISES, BY_ID, GROUPS, MUSCLES, MUSCLE_NAMES, usable, swapOptions, matchExercise, logExerciseId, logMuscle } from "../src/lib/exercises.js";
import { buildSession, recommend, muscleLoad, carrySets, liftHistory, weightStep, exercisesFor, adjustSession, recommendedCounts, makeCustomSlot, customMatch, makeSlot, setAllSets, suggestedSets,
  pastWorkouts, lastTimeFor, slotsFromItems, sameExercise, coverage, groupSlots } from "../src/lib/train.js";
import { generatePlan, weeklySets, swapInPlan, toggleKept, setSlotSets, reviewCount, planDayFor, nextPlanDay, DEFAULT_DAYS } from "../src/lib/plan.js";
import { musclesOf, slotMuscles, regionLevels, REGIONS, MUSCLE_LABELS, PARTS, mainView, focusBox, searchExercises, customMuscles, sameAngle } from "../src/lib/muscles.js";
import { FRONT, BACK } from "../src/lib/bodymap.js";
import { e1rm, bestOf, recordKind, recordIndex, volumeOf, restSeconds } from "../src/lib/train.js";
import { reportPeriod, weekWeight, calorieCheckin, weeklyReport, goalKey, MAX_STEP, pastPeriods, periodBefore } from "../src/lib/weekly.js";
import { remapDone } from "../src/lib/queue.js";
import { makeCopy, readCopy, bringBack } from "../src/lib/carry.js";
import { coerceNumber } from "../src/lib/core.js";
import { dayRows, lastSeven, itemsFor, addItem, updateItem, removeItem } from "../src/lib/foodlog.js";
import { primeSound, scheduleBeep, cancelBeep } from "../src/lib/sound.js";
import { restingEnergy, formulaMaintenance, maintenance, dailyTargets, goalDirection, feasibility, consistency, currentBody, adaptiveMaintenance, watchAverage, coachTips, localISO,
  dayTarget, liveAdjust, kcalFloor, typicalMuscleRate, addDays } from "../src/lib/body.js";
import burnHandler, { toKcal, localDate } from "../api/burn.js";
import { STR, makeT, burnLine } from "../src/lib/i18n.js";
import { reportDoc, docText } from "../src/lib/reportdoc.js";
import { pdfBytes } from "../src/lib/pdf.js";
import { sculpt, partNames, partFor, sceneFor, fitWhole, VERTEX, FRAGMENT, LOOKS } from "../src/lib/anatomy3d.js";
import { goalReadings, judged, paceColor, wayText, KEYS } from "../src/lib/goalview.js";
import { dayReadings, goalTracks } from "../src/lib/core.js";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { MOVES, NEAR, nearKey, moveSrc } from "../src/lib/moves.js";
import { join } from "node:path";

let passed = 0, failed = 0;
const pending = [];
const fail = (name, e) => { failed++; console.error(`✗ ${name}\n   ${e.stack?.split("\n").slice(0, 3).join("\n   ")}`); };
const test = (name, fn) => {
  try {
    const r = fn();
    if (r && typeof r.then === "function") pending.push(r.then(() => { passed++; }, (e) => fail(name, e)));
    else passed++;
  } catch (e) { fail(name, e); }
};
const NOW = Date.UTC(2026, 10, 6);
const day = (n) => new Date(NOW + n * 86400000).toISOString().slice(0, 10);

// ── Library and swaps ──
test("every exercise belongs to a known group and has names in both languages", () => {
  for (const e of EXERCISES) { assert.ok(GROUPS[e.group], e.id); assert.equal(e.name.length, 2); assert.ok(e.name[1]); }
});
test("swap offers only the same group (same movement + main muscle)", () => {
  const opts = swapOptions("bench_press", { equipment: "gym" });
  assert.ok(opts.length >= 3);
  assert.ok(opts.every((e) => e.group === "hpress"));
  assert.ok(!opts.some((e) => e.id === "bench_press"));
});
test("swap respects equipment and sore joints", () => {
  const home = swapOptions("bench_press", { equipment: "home" });
  assert.ok(home.every((e) => usable(e, { equipment: "home" })));
  assert.ok(!home.some((e) => e.equip.includes("machine") || e.equip.includes("barbell")));
  const shoulder = swapOptions("machine_chest_press", { equipment: "gym", pain: ["shoulder"] });
  assert.ok(!shoulder.some((e) => e.loads.includes("shoulder")));
});
test("swap lists same-movement options before different angles, and skips today's exercises", () => {
  const opts = swapOptions("rope_pushdown", { equipment: "gym", exclude: ["skull_crusher"] });
  const firstAngle = opts.findIndex((e) => e.tag === "angle");
  assert.ok(opts.slice(firstAngle).every((e) => e.tag === "angle"));
  assert.ok(!opts.some((e) => e.id === "skull_crusher"));
});
test("Gauge lift names match the library", () => {
  assert.equal(matchExercise("Bench Press"), "bench_press");
  assert.equal(matchExercise("lat pulldown"), "lat_pulldown");
  assert.equal(matchExercise("Leg Press"), "leg_press");
  assert.equal(matchExercise("Something odd"), null);
  assert.equal(logExerciseId({ exercise: "x", exercise_id: "db_curl" }), "db_curl");
});

// ── Session ──
test("a chest + triceps session starts with a press and works every triceps head", () => {
  const s = buildSession({ muscles: ["Chest", "Triceps"], minutes: 60 });
  assert.equal(s[0].group, "hpress");
  const tri = s.filter((x) => x.group === "triceps");
  assert.equal(tri.length, 3);
  assert.deepEqual(tri.map((x) => musclesOf(x.ex).primary[0]).sort(), ["tricepsLateral", "tricepsLong", "tricepsMedial"]);
  assert.equal(new Set(s.map((x) => x.ex)).size, s.length);
});
test("today's exercises split into one block per muscle, in the order you picked them", () => {
  const s = [
    { id: "a", group: "row", ex: "seated_cable_row" }, { id: "b", group: "curl", ex: "db_curl" },
    { id: "c", group: "vpull", ex: "lat_pulldown" }, { id: "d", custom: true, name: "My curl", muscle: "Biceps" },
    { id: "e", group: "lateral", ex: "db_lateral_raise" },
  ];
  const g = groupSlots(s, ["Back", "Biceps"]);
  assert.deepEqual(g.map((x) => x.muscle), ["Back", "Biceps", "Shoulders"]);
  assert.deepEqual(g[0].slots.map((x) => x.id), ["a", "c"]);
  assert.deepEqual(g[1].slots.map((x) => x.id), ["b", "d"]);
  // A muscle picked but with nothing in it yet shows no empty block.
  assert.deepEqual(groupSlots(s.slice(0, 1), ["Biceps", "Back"]).map((x) => x.muscle), ["Back"]);
  assert.deepEqual(groupSlots([], ["Back"]), []);
});
test("session size follows the time you have", () => {
  assert.ok(buildSession({ muscles: ["Legs", "Back", "Chest"], minutes: 45 }).length <= exercisesFor(45));
  assert.ok(buildSession({ muscles: ["Legs", "Back", "Chest"], minutes: 90 }).length > buildSession({ muscles: ["Legs", "Back", "Chest"], minutes: 45 }).length);
});
test("rear delts are not repeated when Back and Shoulders are both picked", () => {
  const s = buildSession({ muscles: ["Back", "Shoulders"], minutes: 90 });
  assert.ok(s.filter((x) => x.group === "rear").length <= 1);
});
test("session keeps the exercise you used last time for that movement", () => {
  const logs = [{ exercise: "Dumbbell bench press", muscle_group: "Chest", weight_kg: 30, reps: 10, date: day(-3) }];
  const s = buildSession({ muscles: ["Chest"], logs, minutes: 60 });
  assert.equal(s.find((x) => x.group === "hpress").ex, "db_bench_press");
});
test("home session uses only home equipment", () => {
  const s = buildSession({ muscles: ["Chest", "Back", "Legs"], profile: { equipment: "home" }, minutes: 60 });
  assert.ok(s.length >= 3);
  assert.ok(s.every((x) => usable(BY_ID[x.ex], { equipment: "home" })));
});

// ── When to add weight or a set ──
const hist = (...sessions) => sessions.map(([date, sets]) => ({ date, sets: sets.map(([w, r, effort]) => ({ weight_kg: w, reps: r, effort })) }));
// `n` sessions of 3 sets at one weight, `gap` days apart, the latest `from` days ago.
const at = (w, r, n, from = -4, gap = 4, effort) => Array.from({ length: n }, (_, i) => [day(from - i * gap), Array.from({ length: 3 }, () => [w, r, effort])]);
const advise = (id, sessions, range, opts) => recommend(id, hist(...sessions), range, { today: day(0), ...opts });

test("nothing is suggested while a weight is new, however well it goes", () => {
  assert.equal(recommend("bench_press", [], [8, 12]), null);
  for (let n = 1; n <= 6; n++) assert.equal(advise("bench_press", at(75, 12, n), [8, 12]), null, `${n} sessions`);   // 24 days
  assert.equal(advise("bench_press", at(75, 12, 3, -10, 10), [8, 12]), null);   // 30 days, but only 3 sessions
});
test("four weeks on one weight and every set at the top → add the smallest plate", () => {
  const r = advise("bench_press", at(75, 12, 7), [8, 12]);
  assert.deepEqual([r.kind, r.why, r.from, r.weight, r.add, r.reps, r.weeks, r.canSet], ["up", "strong", 75, 77.5, 2.5, 8, 4, true]);
  // Strong and easy: twice the plate, but never past 10%.
  assert.equal(advise("bench_press", at(75, 12, 7, -4, 4, "easy"), [8, 12]).weight, 80);
  assert.equal(advise("bench_press", at(30, 12, 7, -4, 4, "easy"), [8, 12]).weight, 32.5);
  // Easy every time, short of the top: still ready for more.
  assert.deepEqual([advise("bench_press", at(75, 10, 7, -4, 4, "easy"), [8, 12]).kind, advise("bench_press", at(75, 10, 7, -4, 4, "easy"), [8, 12]).why], ["up", "easy"]);
  // One good day at the top is not enough.
  assert.equal(advise("bench_press", [[day(-4), [[75, 12], [75, 12], [75, 12]]], ...at(75, 10, 6, -8)], [8, 12]), null);   // reps climbing
});
test("four weeks with the same weight and reps → one more set", () => {
  const r = advise("bench_press", at(75, 10, 7), [8, 12]);
  assert.deepEqual([r.kind, r.why, r.sets, r.canUp], ["set", "stuck", 3, true]);
  assert.equal(advise("bench_press", at(75, 8, 7), [8, 12]).canUp, false);   // at the bottom of the range more weight is not on offer
});
test("reps still climbing on the same weight is progress: say nothing", () => {
  const climbing = [12, 11, 11, 10, 9, 9, 8].map((r, i) => [day(-4 - i * 4), [[75, r], [75, r], [75, r]]]);
  assert.equal(advise("bench_press", climbing, [8, 12]), null);
});
test("a light weight where the next plate is a big jump gets a set first, then the weight", () => {
  const first = advise("db_lateral_raise", at(10, 15, 7), [10, 15]);
  assert.deepEqual([first.kind, first.why, first.weight], ["set", "jump", 12]);
  const four = at(10, 15, 7).map(([d, sets]) => [d, [...sets, sets[0]]]);
  assert.equal(advise("db_lateral_raise", four, [10, 15]).kind, "up");
});
test("a muscle that already gets enough sets is not given more", () => {
  assert.equal(advise("bench_press", at(75, 10, 7), [8, 12], { muscleSets: 10 }).kind, "set");
  const r = advise("bench_press", at(75, 10, 7), [8, 12], { muscleSets: 11 });
  assert.deepEqual([r.kind, r.canSet, r.canUp], ["swap", false, false]);
  assert.equal(advise("bench_press", at(75, 12, 7), [8, 12], { muscleSets: 14 }).kind, "up");   // weight is still fine
});
test("the four weeks start again after more weight, an added set or a long break", () => {
  assert.equal(advise("bench_press", [...at(77.5, 12, 3), ...at(75, 12, 7, -16)], [8, 12]), null);
  const added = at(75, 10, 9).map(([d, sets], i) => [d, i < 3 ? [...sets, sets[0]] : sets]);
  assert.equal(advise("bench_press", added, [8, 12]), null);
  assert.equal(advise("bench_press", [...at(75, 10, 3), ...at(75, 10, 7, -40)], [8, 12]), null);
  assert.equal(advise("bench_press", at(75, 10, 7, -25), [8, 12]), null);   // coming back today after 25 days off
  // One lighter day in between changes nothing; two in a row do.
  const light = (...is) => at(75, 10, 7).map(([d, sets], i) => [d, is.includes(i) ? [[60, 12], [60, 12]] : sets]);
  assert.equal(advise("bench_press", light(3), [8, 12]).kind, "set");
  assert.equal(advise("bench_press", light(2, 3), [8, 12]), null);
  assert.equal(advise("bench_press", light(0), [8, 12]), null);              // last time was the light day: wait for the usual weight
});
test("bodyweight work is asked for a set, never for weight", () => {
  const r = advise("push_up", at(0, 15, 7), [8, 15]);
  assert.deepEqual([r.kind, r.canUp], ["set", false]); assert.equal(weightStep("push_up", 0), 0);
});
test("six months of training twice a week: quiet for 4 weeks, then at most once every 2 weeks", () => {
  const said = [], all = [];
  for (let d = 0; d <= 182; d += 3 + (all.length % 2)) {   // every 3 or 4 days, never taking the suggestion
    const h = all.map((x) => [day(x - 182), [[75, 10], [75, 10], [75, 10]]]).reverse();
    if (h.length && recommend("bench_press", hist(...h), [8, 12], { today: day(d - 182) })) said.push(d);
    all.push(d);
  }
  assert.ok(said[0] >= 28 && said[0] <= 32, said.join());
  said.slice(1).forEach((d, i) => assert.ok(d - said[i] >= 10, said.join()));
  assert.ok(said.length >= 9 && said.length <= 12, `${said.length} of ${all.length}: ${said.join()}`);
});
test("taking each suggestion: weight goes up about once a month", () => {
  let w = 60, reps = 10; const log = [], ups = [];
  for (let d = 0; d <= 182; d += 4) {
    const h = hist(...log.slice().reverse());
    const r = h.length ? recommend("bench_press", h, [8, 12], { today: day(d - 182) }) : null;
    if (r?.kind === "up") { w = r.weight; reps = 10; ups.push(d); } else if (h.length && reps < 12) reps++;
    log.push([day(d - 182), [[w, reps], [w, reps], [w, reps]]]);
  }
  assert.ok(ups.length >= 4 && ups.length <= 6, ups.join());
  ups.slice(1).forEach((d, i) => assert.ok(d - ups[i] >= 28, ups.join()));
});
test("sets a muscle gets in a workout: its own exercises in full, helpers half", () => {
  const slots = [{ ex: "bench_press", sets: 3 }, { ex: "incline_db_press", sets: 3 }, { ex: "rope_pushdown", sets: 4 }, { ex: "lat_pulldown", sets: 3 }];
  assert.equal(muscleLoad(slots[0], slots), 6);
  assert.equal(muscleLoad(slots[2], slots), 4 + 1.5 + 1.5);   // both presses help the triceps
  assert.equal(muscleLoad({ custom: true, name: "x", muscle: "Biceps", sets: 2 }, [{ custom: true, name: "x", muscle: "Biceps", sets: 2 }, { ex: "db_curl", sets: 3 }]), 5);
});
test("a set you added is there next time, and a short day doesn't take sets away", () => {
  const logs = (n) => Array.from({ length: n }, (_, i) => ({ exercise_id: "bench_press", exercise: "Bench press", weight_kg: 75, reps: 10, date: day(-4), set_no: i + 1 }));
  assert.equal(carrySets("bench_press", 3, logs(4), day(0)), 4);
  assert.equal(carrySets("bench_press", 3, logs(2), day(0)), 3);
  assert.equal(carrySets("bench_press", 3, logs(9), day(0)), 5);
  assert.equal(carrySets("bench_press", 3, [], day(0)), 3);
});
test("lift history groups sets by day, newest first", () => {
  const logs = [
    { exercise: "Bench Press", weight_kg: 70, reps: 10, date: day(-10) },
    { exercise_id: "bench_press", exercise: "Bench press", weight_kg: 75, reps: 12, date: day(-3), set_no: 2 },
    { exercise_id: "bench_press", exercise: "Bench press", weight_kg: 75, reps: 12, date: day(-3), set_no: 1 },
  ];
  const h = liftHistory(logs, "bench_press");
  assert.equal(h.length, 2); assert.equal(h[0].date, day(-3)); assert.equal(h[0].sets.length, 2);
});

// ── Plan ──
test("4 days → upper/lower, each day fits the time, one exercise per slot", () => {
  const p = generatePlan({ train_days: [0, 1, 3, 4], session_min: 60 });
  assert.equal(p.split, "upper_lower"); assert.equal(p.days.length, 4);
  for (const d of p.days) {
    assert.ok(d.slots.length >= 3);
    assert.equal(new Set(d.slots.map((s) => s.ex)).size, d.slots.length);
  }
});
test("every split size builds, with training on the chosen weekdays", () => {
  for (const n of [2, 3, 4, 5, 6]) {
    const p = generatePlan({ train_days: DEFAULT_DAYS[n] });
    assert.equal(p.days.length, n);
    assert.deepEqual(p.days.map((d) => d.weekday), [...DEFAULT_DAYS[n]].sort((a, b) => a - b));
  }
});
test("shorter sessions get fewer exercises", () => {
  const short = generatePlan({ train_days: [0, 1, 3, 4], session_min: 45 });
  const long = generatePlan({ train_days: [0, 1, 3, 4], session_min: 90 });
  assert.ok(short.days[0].slots.length < long.days[0].slots.length);
});
test("bodyweight-only plan uses only bodyweight exercises", () => {
  const p = generatePlan({ train_days: [0, 2, 4], equipment: "bw" });
  p.days.forEach((d) => d.slots.forEach((s) => assert.ok(usable(BY_ID[s.ex], { equipment: "bw" }), s.ex)));
});
test("knee pain leaves out exercises that load the knee", () => {
  const p = generatePlan({ train_days: [0, 1, 3, 4], pain: ["knee"] });
  p.days.forEach((d) => d.slots.forEach((s) => assert.ok(!BY_ID[s.ex].loads.includes("knee"), s.ex)));
});
test("review: swap marks the slot reviewed; keep toggles", () => {
  let p = generatePlan({ train_days: [0, 1, 3, 4] });
  const slot = p.days[0].slots[0];
  const alt = swapOptions(slot.ex, {})[0];
  p = swapInPlan(p, slot.id, alt.id);
  assert.equal(p.days[0].slots[0].ex, alt.id); assert.equal(p.days[0].slots[0].kept, true);
  p = toggleKept(p, p.days[0].slots[1].id);
  assert.equal(reviewCount(p).kept, 2);
});
test("weekly sets per muscle area are in the evidence range for 4 days", () => {
  const w = weeklySets(generatePlan({ train_days: [0, 1, 3, 4], session_min: 60 }));
  assert.ok(w.min >= 4 && w.max <= 20, JSON.stringify(w));
});
test("today's and next plan day", () => {
  const p = generatePlan({ train_days: [0, 1, 3, 4] });
  const sunday = new Date(2026, 10, 8);   // a Sunday
  assert.equal(planDayFor(p, sunday).weekday, 0);
  assert.equal(planDayFor(p, new Date(2026, 10, 10)), null);   // Tuesday rest
  assert.equal(nextPlanDay(p, new Date(2026, 10, 10)).day.weekday, 3);
});

// ── Energy and targets ──
test("resting energy: Katch–McArdle with FFM, Mifflin without", () => {
  assert.equal(restingEnergy({ ffm: 67.6 }).kcal, Math.round(370 + 21.6 * 67.6));
  assert.equal(restingEnergy({ weight: 85, heightCm: 178, age: 34, sex: "m" }).method, "mifflin");
  assert.equal(restingEnergy({ weight: 85 }), null);
});
const scans = [
  { date: day(-60), weight: 86.4, body_fat: 21.6, smm_kg: 63.6, muscle_mass: 73.6 },
  { date: day(-4), weight: 85.15, body_fat: 20.7, smm_kg: 64.0, muscle_mass: 75.2 },
];
const weights = Array.from({ length: 22 }, (_, i) => ({ date: day(-21 + i), weight: +(85.9 - i * 0.04).toFixed(2) }));
const body = currentBody({ weights, scans });
test("current body uses the latest weigh-in and the scan's fat-free mass", () => {
  assert.equal(body.weight, weights[weights.length - 1].weight);
  assert.ok(Math.abs(body.ffm - 85.15 * 0.793) < 0.2);
  assert.equal(body.muscleKg, 64);
});
test("watch average needs at least 4 days", () => {
  assert.equal(watchAverage([{ date: day(-1), burn_kcal: 2800 }], [], NOW), null);
  const w = watchAverage([1, 2, 3, 4].map((n) => ({ date: day(-n), burn_kcal: 2800 })), [], NOW);
  assert.equal(w.avg, 2800);
});
test("adaptive maintenance = intake − weight change", () => {
  const days = Array.from({ length: 14 }, (_, i) => ({ date: day(-i), kcal_in: 2300 }));
  const a = adaptiveMaintenance({ days, weights, scans: [], now: NOW });
  assert.ok(a && a.kgPerWeek < 0);
  assert.ok(a.kcal > 2300);   // losing on 2,300 → burning more than that
});
const goal = { target_weight: 84, target_body_fat: 18.5, target_muscle_kg: 65, target_date: day(58), start_date: day(-30) };
test("goal direction: lower weight → lose", () => {
  assert.equal(goalDirection(goal, body), "lose");
  assert.equal(goalDirection({ target_weight: 90 }, body), "gain");
  assert.equal(goalDirection({ target_weight: body.weight, target_body_fat: 17 }, body), "recomp");
});
test("daily targets: deficit from the weekly rate, protein from fat-free mass", () => {
  const t = dailyTargets({ goal, body, maint: { kcal: 2810, bmr: { kcal: 1830 } }, profile: { sex: "m" }, now: NOW });
  assert.equal(t.direction, "lose");
  assert.ok(t.kcal < 2810 && t.kcal >= 2810 - 950);
  assert.equal(t.proteinBasis, "ffm");
  assert.ok(t.protein >= 160 && t.protein <= 200);
});
test("deficit follows what the goal needs (fat target), not a fixed minimum", () => {
  const t = dailyTargets({ goal, body, maint: { kcal: 2810, bmr: { kcal: 1830 } }, profile: { sex: "m" }, now: NOW });
  assert.ok(2810 - t.kcal >= 200 && 2810 - t.kcal <= 400, String(t.kcal));
  const crash = dailyTargets({ goal: { target_weight: 70, target_date: day(30) }, body, maint: { kcal: 2810, bmr: { kcal: 1830 } }, profile: { sex: "m" }, now: NOW });
  assert.ok(2810 - crash.kcal <= Math.round(body.weight * 0.01 * 7700 / 7) + 10);   // capped at 1 %/wk
});
test("daily calories never go below the floor", () => {
  const t = dailyTargets({ goal: { target_weight: 60, target_date: day(30) }, body: { weight: 70 }, maint: { kcal: 1500, bmr: { kcal: 1400 } }, profile: { sex: "f" }, now: NOW });
  assert.ok(t.kcal >= 1540); assert.equal(t.floorHit, true);
});
test("maintenance blends formula and watch, asks for profile when nothing is known", () => {
  const m = maintenance({ profile: { sex: "m", birth_year: 1992, height_cm: 178, activity: "sit", train_days: [0, 1, 3, 4] }, body, days: [1, 2, 3, 4, 5].map((n) => ({ date: day(-n), burn_kcal: 2900 })), sessions: [], weights: [], scans: [], now: NOW });
  assert.ok(m.kcal > 2000 && m.kcal < 3300);
  assert.equal(maintenance({ profile: {}, body: { weight: 80 }, days: [], sessions: [], weights: [], scans: [], now: NOW }).missing, "profile");
});

// ── Realistic? ──
test("feasibility grades each target and gives an earliest date", () => {
  const f = feasibility({ goal, body, profile: { experience: "mid", sex: "m" }, now: NOW });
  assert.ok(["ok", "warn", "bad"].includes(f.weight.kind));
  assert.equal(f.bodyFat.kind, "ok");
  assert.ok(["warn", "bad"].includes(f.muscle.kind));   // +1 kg in 8 weeks while cutting is fast
  assert.ok(f.earliest > day(0));
});
test("a crash goal is graded unlikely", () => {
  const f = feasibility({ goal: { target_weight: 70, target_date: day(28) }, body, profile: {}, now: NOW });
  assert.equal(f.weight.kind, "bad");
});
test("consistency: targets that describe one body pass, mismatched ones get alternatives", () => {
  const c = consistency({ goal, body });
  assert.ok(c); assert.ok(typeof c.expected === "number");
  const bad = consistency({ goal: { ...goal, target_muscle_kg: 75 }, body });
  assert.equal(bad.ok, false); assert.ok(bad.altWeight > 84);
});
test("coach: no food logged recently → ask to log", () => {
  const tips = coachTips({ goal, body, targets: { direction: "lose", ratePct: 0.75, protein: 175 }, tracks: {}, days: [], weights, scans, now: NOW });
  assert.ok(tips.some((t) => t.key === "logFood"));
});
test("coach: a goal's first weeks get no pace tip; a weight going up is not called losing slowly", () => {
  const day = (n) => new Date(NOW - n * 86400000).toISOString().slice(0, 10), up = [[14, 84], [7, 84.6], [0, 85.1]].map(([n, weight]) => ({ date: day(n), weight }));
  const keys = (status) => coachTips({ goal, body, targets: { direction: "lose", ratePct: 0.75, protein: 175 }, tracks: { weight: { pace: { status } } }, days: [], weights: up, scans: [], now: NOW }).map((t) => t.key);
  assert.ok(!keys("Just started").some((k) => ["slower", "notLosing", "faster", "onTrack"].includes(k)), keys("Just started").join());
  assert.ok(keys("Behind").includes("notLosing") && !keys("Behind").includes("slower"), keys("Behind").join());
});
test("local date is the phone's calendar day", () => {
  assert.equal(localISO(new Date(2026, 0, 5, 1, 30)), "2026-01-05");
});

// ── Apple Watch endpoint parsing ──
test("Shortcut numbers parse with units and separators", () => {
  assert.equal(toKcal("1,234"), 1234);
  assert.equal(toKcal("812,5"), 812.5);
  assert.equal(toKcal("1968 kcal"), 1968);
  assert.equal(toKcal(700), 700);
  assert.equal(toKcal("abc"), null);
  assert.equal(toKcal("٦١٢٫٤"), 612.4);
  assert.equal(toKcal("١٬٢٣٤"), 1234);
});

test("watch burn is filed under the phone's own date, not UTC", () => {
  const at = new Date("2026-11-09T22:30:00Z");          // 1:30 am on the 10th in Riyadh
  assert.equal(localDate("Asia/Riyadh", at), "2026-11-10");
  assert.equal(localDate("", at), "2026-11-09");
  assert.equal(localDate("Not/AZone", at), "2026-11-09");
});
test("saving a row: only the column the database refuses is left out", async () => {
  const { request } = sb, sent = [];
  sb.request = async (_, { body }) => {
    sent.push(body);
    if ("created_at" in body) return { ok: false, status: 400, body: { code: "428C9", message: 'cannot insert a non-DEFAULT value into column "created_at"' } };
    if ("target_muscle_kg" in body) return { ok: false, status: 400, body: { code: "PGRST204", message: "Could not find the 'target_muscle_kg' column of 'goals' in the schema cache" } };
    return { ok: true, status: 201, body: [{ id: 7, ...body }] };
  };
  try {
    const r = await sb.insert("goals", { created_at: "x", start_date: "2026-11-25", target_muscle: 77, target_muscle_kg: 64 }, { optional: ["created_at", "target_muscle_kg", "start_date"], quiet: true });
    assert.equal(sent.length, 3); assert.deepEqual(r.data, { id: 7, start_date: "2026-11-25", target_muscle: 77 });
    sb.request = async () => ({ ok: false, status: 403, body: { code: "42501", message: "new row violates row-level security policy" } });
    assert.ok((await sb.insert("goals", { start_date: "x" }, { optional: ["start_date"], quiet: true })).error);
  } finally { sb.request = request; }
});
test("the bars from start to goal: one way to read them, in words too, and the mark from the first day", () => {
  const en = makeT("en"), ar = makeT("ar"), now = Date.parse("2026-12-24T09:00:00Z");
  const g = { id: 1, start_date: "2026-12-14", target_date: "2027-03-23", target_weight: 82.7, target_body_fat: 18, target_muscle_kg: 64.8, created_at: "2026-12-14T06:00:00Z" };
  const scan = (date, weight, body_fat, smm_kg) => ({ date, weight, body_fat, smm_kg, created_at: `${date}T07:00:00Z` });
  const all = [scan("2026-12-14", 85.1, 20.7, 64.1), scan("2026-12-20", 84, 20.1, 63.8), scan("2026-12-24", 83.6, 19.9, 63.6)];
  const run = (scans) => goalTracks({ goal: g, weights: [], scans, now }), say = (tr, k, t) => wayText(tr[k], t, k === "bodyFat" ? "%" : ` ${t("kg")}`);
  const tr = run(all);
  assert.deepEqual(KEYS.map((k) => say(tr, k, en)), ["63% of the way", "30% of the way", "0.5 kg below start"]);
  assert.deepEqual(KEYS.map((k) => say(tr, k, ar)), ["63% من الطريق", "30% من الطريق", "تحت البداية بـ 0.5 كجم"]);
  assert.deepEqual(KEYS.map((k) => [judged(tr[k]), Math.round(tr[k].pace.elapsed), paceColor(tr[k].pace)]), [[false, 10, "ok"], [false, 10, "ok"], [false, 10, "warn"]]);
  // weight and fat going up from the start: above it, never a bar the other way
  const up = run([scan("2026-12-14", 84, 20.1, 63.8), scan("2026-12-24", 85.1, 20.7, 64.1)]);
  assert.deepEqual(KEYS.map((k) => say(up, k, en)), ["1.1 kg above start", "0.6% above start", "30% of the way"]);
  assert.deepEqual(KEYS.map((k) => up[k].pace.progress > 0), [false, false, true]);
  // the mark is where the plan is today, also when the latest reading is days old; the pace is judged by that reading
  const first = run(all.slice(0, 1)).weight.pace; assert.deepEqual([Math.round(first.planned), first.elapsed], [10, 0]);
  // only the starting point, no reading at all, no pace
  assert.equal(say(run(all.slice(0, 1)), "weight", en), null); assert.equal(say(run([]), "weight", en), null); assert.equal(paceColor(null), null);
});
test("a new goal without readings: no pace tip from the readings of the goal before it", () => {
  const day = (n) => new Date(NOW - n * 86400000).toISOString().slice(0, 10), up = [[14, 84], [7, 84.6], [0, 85.1]].map(([n, weight]) => ({ date: day(n), weight }));
  const g = { ...goal, target_date: day(-80) }, keys = (tracks) => coachTips({ goal: g, body, targets: { direction: "lose", ratePct: 0.75, protein: 175 }, tracks, days: [], weights: up, scans: [], now: NOW }).map((t) => t.key);
  assert.ok(!keys(goalTracks({ goal: g, weights: [], scans: [], now: NOW })).some((k) => ["slower", "notLosing", "faster", "onTrack"].includes(k)));
});
test("delete: one row or a list, and how many the database really deleted", async () => {
  const asked = [], api = Object.create(sb);   // its own copy: the tests that wait run side by side
  let answer = { ok: true, status: 200, body: [{ id: 1 }, { id: 2 }] };
  api.request = async (path, o) => { asked.push(`${o.method} ${path}`); return answer; };
  assert.deepEqual(await api.delete("goals", [1, 2], { quiet: true }), { error: null, gone: 2 });
  answer = { ok: true, status: 200, body: [] };   // not allowed on this table: "ok", and nothing deleted
  assert.deepEqual(await api.delete("goals", 7, { quiet: true }), { error: null, gone: 0 });
  answer = { ok: false, status: null, network: true, body: { message: "No connection" } };
  const r = await api.delete("goals", [3], { quiet: true }); assert.ok(r.error && r.network);
  assert.deepEqual(asked, ["DELETE /rest/v1/goals?id=in.(1,2)", "DELETE /rest/v1/goals?id=eq.7", "DELETE /rest/v1/goals?id=in.(3)"]);
});
test("a goal's readings: only the numbers it counts, and nothing of the goal before it", () => {
  const scan = (id, date, weight, body_fat, smm_kg) => ({ id, date, weight, body_fat, smm_kg, created_at: `${date}T17:00:00Z` }), weigh = (id, date, weight) => ({ id, date, weight, created_at: `${date}T05:00:00Z` });
  const scans = [scan("a", "2026-12-10", 84.6, 20.4, 63.7)], weights = [weigh("b", "2026-12-14", 84.3), weigh("c", "2026-12-18", 84.9), weigh("d", "2026-12-22", 84.1), weigh("e", "2026-12-26", 83.8)];
  const goal = { id: 9, start_date: "2026-12-23", created_at: "2026-12-23T10:00:00Z", target_weight: 82, target_body_fat: 18, target_muscle_kg: 65, target_date: "2027-03-10" };
  const see = (since) => goalReadings(dayReadings(weights, scans), goalTracks({ goal, weights, scans, now: Date.parse("2026-12-27T00:00:00Z") }), since);
  const { counted, before } = see(null);
  assert.deepEqual(counted.map((r) => [r.date.slice(5), r.weight, r.bodyFat, r.muscle, r.start]), [["12-26", 83.8, null, null, false], ["12-22", 84.1, null, null, true], ["12-10", null, 20.4, 63.7, true]]);
  assert.deepEqual(before, []);
  assert.deepEqual(goalReadings([], goalTracks({ goal, weights: [], scans: [] }), "2026-12-01"), { counted: [], before: [] });
});
test("a send with no active energy (iPhone locked) changes nothing", async () => {
  const real = globalThis.fetch;
  let called = false;
  globalThis.fetch = async () => { called = true; return { ok: true, status: 200, json: async () => ({ ok: true }) }; };
  try {
    let code = 0;
    const res = { status(c) { code = c; return this; }, json() { return this; } };
    await burnHandler({ method: "GET", query: { key: "k".repeat(28), resting: "1968", active: "" }, headers: {} }, res);
    assert.equal(code, 400); assert.equal(called, false);
    await burnHandler({ method: "GET", query: { key: "k".repeat(28), resting: "1968", active: "612" }, headers: { "x-vercel-ip-timezone": "Asia/Riyadh" } }, res);
    assert.equal(code, 200); assert.equal(called, true);
  } finally { globalThis.fetch = real; }
});

// ── Your own counts and exercises ──
test("you choose how many exercises per muscle — more than suggested", () => {
  const rec = recommendedCounts({ muscles: ["Triceps"], minutes: 60 });
  assert.equal(rec.Triceps, 3);
  const s = adjustSession([], { muscles: ["Triceps"], counts: { Triceps: 4 } });
  assert.equal(s.length, 4);
  assert.equal(new Set(s.map((x) => x.ex)).size, 4);
  assert.ok(s.every((x) => BY_ID[x.ex].group === "triceps"));
});
test("whole muscle: each exercise aims at a different part, then round again", () => {
  const lead = (s) => s.map((x) => musclesOf(x.ex).primary[0]);
  assert.deepEqual(lead(adjustSession([], { muscles: ["Biceps"], counts: { Biceps: 3 } })), ["bicepsLong", "bicepsShort", "brachialis"]);
  assert.deepEqual(lead(adjustSession([], { muscles: ["Triceps"], counts: { Triceps: 3 } })), ["tricepsLong", "tricepsLateral", "tricepsMedial"]);
  assert.deepEqual(lead(adjustSession([], { muscles: ["Shoulders"], counts: { Shoulders: 3 } })), ["frontDelts", "sideDelts", "rearDelts"]);
  assert.deepEqual(lead(adjustSession([], { muscles: ["Traps"], counts: { Traps: 3 } })), ["traps", "midTraps", "lowerTraps"]);
  const back = adjustSession([], { muscles: ["Back"], counts: { Back: 3 } });
  assert.deepEqual(back.map((x) => BY_ID[x.ex].group).sort(), ["row", "row", "vpull"]);
  assert.ok(coverage("Back", back).slice(0, 3).every((c) => c.done));
  const legs = adjustSession([], { muscles: ["Legs"], counts: { Legs: 6 } });
  assert.deepEqual(legs.map((x) => BY_ID[x.ex].group).sort(), ["calf", "glutes", "hinge", "legcurl", "legext", "squat"]);
  // Two biceps → both heads; the third part (brachialis) shows as still open.
  const two = coverage("Biceps", adjustSession([], { muscles: ["Biceps"], counts: { Biceps: 2 } }));
  assert.deepEqual(two.map((c) => c.done), [true, true, false]);
  // A whole-muscle curl you already have counts for every head.
  assert.ok(coverage("Biceps", [{ ex: "db_curl" }]).every((c) => c.done));
  // More than the parts: it goes round again with different exercises.
  const five = adjustSession([], { muscles: ["Biceps"], counts: { Biceps: 5 } });
  assert.equal(new Set(five.map((x) => x.ex)).size, 5);
});
test("same angle: exercises that lead with the same part of the muscle", () => {
  assert.ok(sameAngle("incline_db_curl", "drag_curl"));
  assert.ok(sameAngle("preacher_curl", "concentration_curl"));
  assert.ok(sameAngle("hammer_curl", "cross_body_hammer"));
  assert.ok(sameAngle("db_curl", "barbell_curl"));
  assert.ok(!sameAngle("db_curl", "preacher_curl"));
  assert.ok(!sameAngle("incline_db_curl", "preacher_curl"));
  assert.ok(sameAngle("overhead_cable_ext", "skull_crusher"));
  assert.ok(!sameAngle("overhead_cable_ext", "rope_pushdown"));
  assert.ok(sameAngle("lat_pulldown", "pull_up"));
  assert.ok(!sameAngle("lat_pulldown", "close_grip_pulldown"));
  assert.ok(sameAngle("back_squat", "hack_squat"));
  assert.ok(!sameAngle("back_squat", "leg_extension"));
  assert.ok(sameAngle("bench_press", "db_bench_press"));
  assert.ok(!sameAngle("bench_press", "incline_db_press"));
});
test("changing counts keeps exercises already there (and their swaps)", () => {
  let s = adjustSession([], { muscles: ["Chest"], counts: { Chest: 2 } });
  s = s.map((x, i) => (i === 0 ? { ...x, ex: "machine_chest_press" } : x));
  const more = adjustSession(s, { muscles: ["Chest"], counts: { Chest: 4 } });
  assert.equal(more.length, 4);
  assert.ok(more.some((x) => x.ex === "machine_chest_press"));
  const less = adjustSession(more, { muscles: ["Chest"], counts: { Chest: 1 } });
  assert.equal(less.length, 1);
});
test("zero suggested + your own exercises; your own are never removed", () => {
  const mine = [makeSlot({ group: "curl", ex: "hammer_curl", muscle: "Biceps", manual: true }), makeCustomSlot({ name: "Cable kickback", muscle: "Triceps" })];
  const s = adjustSession(mine, { muscles: ["Biceps", "Triceps"], counts: { Biceps: 0, Triceps: 0 } });
  assert.equal(s.length, 2);
  assert.ok(s[1].custom);
});
test("sets for every exercise applies to new exercises", () => {
  const s = adjustSession([], { muscles: ["Back"], counts: { Back: 3 }, sets: 5 });
  assert.ok(s.every((x) => x.sets === 5));
});
test("each exercise keeps its own number of sets when the session changes", () => {
  let s = adjustSession([], { muscles: ["Chest"], counts: { Chest: 2 } });
  s = s.map((x, i) => (i === 0 ? { ...x, sets: 6 } : x));
  const more = adjustSession(s, { muscles: ["Chest"], counts: { Chest: 3 }, sets: 4 });
  assert.equal(more.find((x) => x.id === s[0].id).sets, 6);
  assert.equal(more.filter((x) => !s.some((o) => o.id === x.id))[0].sets, 4);
});
test("one number for every exercise never hides saved sets", () => {
  const s = adjustSession([], { muscles: ["Biceps"], counts: { Biceps: 2 } });
  const done = { [s[0].id]: [{ kg: 10, reps: 12 }, { kg: 10, reps: 11 }, { kg: 10, reps: 10 }] };
  const all = setAllSets(s, 2, done);
  assert.equal(all[0].sets, 3);
  assert.equal(all[1].sets, 2);
  const sug = suggestedSets(all.map((x) => ({ ...x, sets: 9 })), {}, done);
  assert.ok(sug.every((x) => x.sets === 3));
});
test("plan review: change the sets of one exercise", () => {
  const plan = generatePlan({ train_days: [0, 2, 4], session_min: 60 });
  const id = plan.days[0].slots[1].id;
  const p2 = setSlotSets(plan, id, 5);
  assert.equal(p2.days[0].slots[1].sets, 5);
  assert.equal(setSlotSets(plan, id, 0).days[0].slots[1].sets, 1);
  assert.equal(plan.days[0].slots[1].sets === 5, false);
});

// ── Library and muscle map ──
test("every exercise has a known group and muscles on the map; photos are unique", () => {
  assert.ok(EXERCISES.length >= 310);
  // Only gym machines and cable stations may lack a photo (the free photo library has few of them).
  const noPhoto = EXERCISES.filter((e) => !e.img);
  assert.ok(noPhoto.length <= 50, `${noPhoto.length} without a photo`);
  for (const e of noPhoto) assert.ok(e.equip.includes("machine") || e.equip.includes("cable"), `${e.id} needs a photo`);
  const regionsFront = new Set(FRONT.map(([r]) => r)), regionsBack = new Set(BACK.map(([r]) => r));
  for (const e of EXERCISES) {
    assert.ok(GROUPS[e.group], e.id);
    const m = musclesOf(e);
    assert.ok(m.primary.length > 0, e.id);
    for (const k of [...m.primary, ...m.secondary]) {
      assert.ok(MUSCLE_LABELS[k], `${e.id}: ${k}`);
      (REGIONS[k].front || []).forEach((r) => assert.ok(regionsFront.has(r), r));
      (REGIONS[k].back || []).forEach((r) => assert.ok(regionsBack.has(r), r));
    }
    assert.ok(e.name[0] && e.name[1] && e.gear[0] && e.gear[1] && e.why[0] && e.why[1], e.id);
  }
  assert.equal(new Set(EXERCISES.map((e) => e.id)).size, EXERCISES.length);
  const imgs = EXERCISES.map((e) => e.img).filter(Boolean);
  assert.equal(new Set(imgs).size, imgs.length);
});
test("moving clips: every one points at a real exercise and its files exist in both themes", () => {
  const dir = new URL("../../gauge-project/public/moves/", import.meta.url);
  const has = (p) => existsSync(new URL(p, dir));
  for (const [id, clip] of Object.entries(MOVES)) {
    assert.equal(BY_ID[id]?.id, id, `${id} is not an exercise`);
    for (const th of ["dark", "light"]) assert.ok(has(`${th}/${clip}.webp`) && has(`${th}/still/${clip}.webp`), `${clip} (${th})`);
  }
  assert.ok(Object.keys(MOVES).length >= 250, `${Object.keys(MOVES).length} clips`);
  // No file left behind that nothing shows.
  const used = new Set(Object.values(MOVES).map((c) => `${c}.webp`));
  for (const th of ["dark", "light"]) for (const f of readdirSync(new URL(`${th}/`, dir))) assert.ok(f === "still" || used.has(f), `unused ${th}/${f}`);
});
test("moving clips: 'a similar machine' is only for machines with no photo", () => {
  for (const id of NEAR) assert.ok(MOVES[id] && !BY_ID[id].img && BY_ID[id].equip.includes("machine"), id);
});
test("every exercise shows something: a clip or a photo", () => {
  assert.deepEqual(EXERCISES.filter((e) => !MOVES[e.id] && !e.img).map((e) => e.id), []);
  for (const id of NEAR) for (const lang of ["en", "ar"]) assert.ok(STR[lang][nearKey(BY_ID[id])], `${id} ${lang}`);
  assert.equal(nearKey(BY_ID.bench_press), null);
});
test("moving clips: address by theme, still for lists, nothing when there is no clip", () => {
  assert.match(moveSrc(BY_ID.bench_press, "dark"), /^\/moves\/dark\/barbell-bench-press\.webp\?v=\d+$/);
  assert.match(moveSrc(BY_ID.bench_press, "light", true), /^\/moves\/light\/still\/barbell-bench-press\.webp\?v=\d+$/);
  const none = EXERCISES.find((e) => !MOVES[e.id]);
  assert.equal(moveSrc(none, "dark"), null); assert.equal(moveSrc(null, "dark"), null);
});
test("moving clips sit on the app's own tile colour", () => {
  const css = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8"), py = readFileSync(new URL("../scripts/bake-moves.py", import.meta.url), "utf8");
  const tiles = [...css.matchAll(/--surface2: #([0-9a-f]{6})/g)].map((m) => m[1].match(/../g).map((h) => parseInt(h, 16)).join(", "));
  const [, dark, light] = py.match(/TILE = \{"dark": \(([^)]+)\), "light": \(([^)]+)\)/);
  assert.deepEqual([dark, light], tiles.slice(0, 2));
});
test("plenty of swaps: biceps alone has 20+ in a full gym", () => {
  assert.ok(swapOptions("db_curl", { equipment: "gym" }).length >= 20);
  assert.ok(swapOptions("db_curl", { equipment: "home" }).length >= 8);
  for (const g of Object.keys(GROUPS)) {
    if (["legpress", "legext", "abduction", "adduction"].includes(g)) continue;
    assert.ok(EXERCISES.filter((e) => e.group === g).length >= 5, g);
  }
});
test("plenty of machines: every muscle has several, every movement in a full gym has at least one", () => {
  const machines = EXERCISES.filter((e) => e.equip.includes("machine"));
  assert.ok(machines.length >= 95, `${machines.length} machines`);
  for (const m of MUSCLES) {
    const n = machines.filter((e) => GROUPS[e.group].muscle === m).length;
    assert.ok(n >= 4, `${m}: ${n} machines`);
  }
  for (const g of Object.keys(GROUPS)) {
    if (g === "frontraise") continue;   // no front-raise machine in most gyms
    assert.ok(machines.some((e) => e.group === g), `${g}: no machine`);
  }
  // Swapping the reverse pec deck now offers other rear-delt machines.
  assert.ok(swapOptions("reverse_pec_deck", { equipment: "gym" }).filter((e) => e.equip.includes("machine")).length >= 3);
  // At home, no machine sneaks in.
  assert.ok(!swapOptions("db_lateral_raise", { equipment: "home" }).some((e) => e.equip.includes("machine")));
});
test("muscle map: hammer curls hit brachialis and forearm, deadlifts light the whole back chain", () => {
  assert.deepEqual(musclesOf("hammer_curl").primary, ["brachialis", "brachioradialis"]);
  assert.deepEqual(musclesOf("db_curl").primary, ["biceps"]);
  const back = regionLevels(musclesOf("deadlift"), "back");
  assert.equal(back["ham-upper"], "primary"); assert.equal(back["ham-lower"], "primary");
  assert.equal(back["lower-back"], "primary"); assert.equal(back["traps-upper"], "secondary");
  const front = regionLevels(musclesOf("bench_press"), "front");
  assert.equal(front["chest-mid"], "primary"); assert.equal(front["tri-long"], "secondary"); assert.equal(front["quad-rf"], undefined);
  assert.deepEqual(musclesOf("close_grip_bench").primary, ["tricepsLateral", "tricepsMedial"]);
  assert.deepEqual(slotMuscles({ custom: true, muscle: "Biceps" }).primary, ["biceps"]);
});
test("muscle parts: biceps and triceps heads, upper/lower lats, quads and hamstrings", () => {
  const f = (id) => regionLevels(musclesOf(id), "front"), b = (id) => regionLevels(musclesOf(id), "back");
  assert.equal(f("incline_db_curl")["biceps-long"], "primary"); assert.equal(f("incline_db_curl")["biceps-short"], "secondary");
  assert.equal(f("preacher_curl")["biceps-short"], "primary"); assert.equal(f("spider_curl")["biceps-long"], "secondary");
  assert.equal(f("hammer_curl").brachialis, "primary"); assert.equal(f("hammer_curl").brachiorad, "primary");
  assert.equal(f("db_curl")["biceps-long"], "primary"); assert.equal(f("db_curl")["biceps-short"], "primary");
  assert.equal(b("overhead_cable_ext")["tri-long"], "primary"); assert.equal(b("overhead_cable_ext")["tri-lateral"], "secondary");
  assert.equal(b("rope_pushdown")["tri-lateral"], "primary"); assert.equal(b("reverse_pushdown")["tri-medial"], "primary");
  assert.equal(b("lat_pulldown")["lats-upper"], "primary"); assert.equal(b("lat_pulldown")["lats-lower"], "secondary");
  assert.equal(b("close_grip_pulldown")["lats-lower"], "primary"); assert.equal(b("one_arm_db_row")["lats-lower"], "primary");
  assert.equal(f("leg_extension")["quad-rf"], "primary"); assert.equal(f("leg_extension")["quad-vl"], "secondary");
  assert.equal(f("back_squat")["quad-vl"], "primary"); assert.equal(f("back_squat")["quad-vm"], "primary"); assert.equal(f("back_squat")["quad-rf"], "secondary");
  assert.equal(b("romanian_deadlift")["ham-upper"], "primary"); assert.equal(b("romanian_deadlift")["ham-lower"], "secondary");
  assert.equal(b("lying_leg_curl")["ham-lower"], "primary"); assert.equal(b("seated_leg_curl")["ham-upper"], "primary");
  // Not one picture for every exercise of a muscle any more.
  const pictures = (g) => new Set(EXERCISES.filter((e) => e.group === g).map((e) => JSON.stringify(musclesOf(e).primary))).size;
  assert.ok(pictures("curl") >= 5, `curl ${pictures("curl")}`);
  assert.ok(pictures("triceps") >= 4, `triceps ${pictures("triceps")}`);
  assert.ok(pictures("vpull") >= 4 && pictures("row") >= 4);
  // Every part drawn on the map belongs to some muscle.
  const used = new Set(Object.values(REGIONS).flatMap((r) => [...(r.front || []), ...(r.back || [])]));
  for (const [r] of [...FRONT, ...BACK]) if (!["head", "knees"].includes(r)) assert.ok(used.has(r), r);
});
test("muscle parts: which part of the chest, shoulder, abs and calves", () => {
  const lv = (id) => regionLevels(musclesOf(id), "front");
  assert.equal(lv("incline_db_press")["chest-upper"], "primary");
  assert.equal(lv("incline_db_press")["chest-mid"], "secondary");
  assert.equal(lv("bench_press")["chest-mid"], "primary");
  assert.equal(lv("decline_bench_press")["chest-lower"], "primary");
  assert.equal(lv("low_cable_crossover")["chest-upper"], "primary");
  assert.equal(lv("cable_crossover")["chest-lower"], "primary");
  assert.equal(lv("chest_dip")["chest-lower"], "primary");
  assert.equal(lv("front_db_raise")["delt-front"], "primary");
  assert.equal(lv("db_lateral_raise")["delt-side-f"], "primary");
  assert.equal(lv("db_lateral_raise")["delt-front"], undefined);
  assert.equal(regionLevels(musclesOf("face_pull"), "back")["delt-rear"], "primary");
  assert.equal(lv("hanging_leg_raise")["abs-lower"], "primary");
  assert.equal(lv("crunch")["abs-upper"], "primary");
  assert.equal(regionLevels(musclesOf("seated_calf_raise"), "back")["left-soleus"], "primary");
  assert.equal(regionLevels(musclesOf("hip_abduction_machine"), "back")["glute-med"], "primary");
  assert.equal(regionLevels(musclesOf("hip_thrust"), "back")["glute-max"], "primary");
  for (const [chip, keys] of Object.entries(PARTS)) keys.forEach((k) => assert.ok(REGIONS[k] && MUSCLE_LABELS[k], `${chip}:${k}`));
  assert.deepEqual(customMuscles("Chest", ["upperChest"]).primary, ["upperChest"]);
});
test("small maps zoom on the target and pick the right side", () => {
  assert.equal(mainView(musclesOf("bench_press"), "hpress"), "front");
  assert.equal(mainView(musclesOf("seated_cable_row"), "row"), "back");
  assert.equal(mainView(musclesOf("barbell_shrug"), "shrug"), "back");
  const box = focusBox(musclesOf("bench_press"), "front");
  assert.ok(box[3] < 80 && box[1] > 10 && box[1] + box[3] < 90, JSON.stringify(box));   // torso, not the whole body
  const legs = focusBox(musclesOf("leg_extension"), "front");
  assert.ok(legs[1] > 70, JSON.stringify(legs));
  // Arms: one arm with its shoulder, big enough to see the heads.
  const arm = focusBox(musclesOf("incline_db_curl"), "front");
  assert.ok(arm[0] >= 50 && arm[2] < 45 && arm[1] < 40, JSON.stringify(arm));
  assert.equal(mainView(musclesOf("rope_pushdown"), "triceps"), "back");
  assert.equal(mainView(musclesOf("back_squat"), "squat"), "front");
  assert.equal(mainView(musclesOf("deficit_reverse_lunge"), "lunge"), "back");
  for (const e of EXERCISES) {
    const m = musclesOf(e), v = mainView(m, e.group), b = focusBox(m, v);
    assert.ok(b && b[0] >= 0 && b[1] >= 0 && b[0] + b[2] <= 100.01 && b[1] + b[3] <= 220.01, `${e.id} ${JSON.stringify(b)}`);
  }
});
// ── Traps: its own muscle, upper / middle / lower ──
test("Traps is its own muscle, after Shoulders, with shrugs and the middle and lower traps", () => {
  assert.deepEqual(MUSCLES, ["Chest", "Back", "Shoulders", "Traps", "Biceps", "Triceps", "Legs", "Core"]);
  assert.deepEqual(MUSCLE_NAMES.Traps, ["Traps", "الترابيس"]);
  const traps = EXERCISES.filter((e) => GROUPS[e.group].muscle === "Traps");
  assert.ok(traps.length >= 20, `${traps.length} trap exercises`);
  assert.deepEqual([...new Set(traps.map((e) => e.group))], ["shrug", "trapmid", "traplow"]);
  assert.ok(!EXERCISES.some((e) => GROUPS[e.group].muscle === "Shoulders" && e.group === "shrug"));
  // Every one with a photo except the machine and cable ones.
  assert.ok(traps.every((e) => e.img || e.equip.includes("machine") || e.equip.includes("cable")));
  // Each part leads with its own piece of the muscle.
  const lead = (g) => new Set(traps.filter((e) => e.group === g).map((e) => musclesOf(e).primary[0]));
  assert.deepEqual([...lead("shrug")], ["traps"]);
  assert.deepEqual([...lead("trapmid")], ["midTraps"]);
  assert.deepEqual([...lead("traplow")], ["lowerTraps"]);
  // Every part can be trained at home with dumbbells and a bench.
  for (const g of ["shrug", "trapmid", "traplow"]) assert.ok(traps.some((e) => e.group === g && usable(e, { equipment: "home" })), `${g} at home`);
  // Your own trap exercise: pick the part, or it lights the whole muscle.
  assert.deepEqual(PARTS.Traps, ["traps", "midTraps", "lowerTraps"]);
  assert.deepEqual(customMuscles("Traps").primary, ["traps", "midTraps", "lowerTraps"]);
});
test("Traps day: suggestions cover upper, middle and lower; swaps stay in the part", () => {
  const s = buildSession({ muscles: ["Traps"], minutes: 30 });
  assert.deepEqual(s.map((x) => x.group), ["shrug", "trapmid", "traplow"]);
  assert.deepEqual(coverage("Traps", s).map((c) => [c.label[0], c.done]), [["Upper", true], ["Middle", true], ["Lower", true]]);
  assert.deepEqual(coverage("Traps", s.slice(0, 1)).map((c) => c.done), [true, false, false]);
  // Back + Shoulders + Traps: each gets its own blocks, no repeats.
  const big = buildSession({ muscles: ["Back", "Shoulders", "Traps"], minutes: 90 });
  assert.ok(big.some((x) => x.muscle === "Traps" && x.group === "shrug"));
  assert.equal(new Set(big.map((x) => x.ex)).size, big.length);
  // A shrug swaps for another shrug; a Y-raise for another lower-trap move.
  assert.ok(swapOptions("barbell_shrug", { equipment: "gym" }).every((e) => e.group === "shrug"));
  assert.ok(swapOptions("incline_y_raise", { equipment: "gym" }).length >= 4);
  assert.ok(swapOptions("band_pull_apart", { equipment: "gym" }).every((e) => GROUPS[e.group].muscle === "Traps"));
});
test("trap map: upper, middle and lower light their own part; rows still light the mid back", () => {
  const back = (id) => regionLevels(musclesOf(id), "back");
  assert.equal(back("barbell_shrug")["traps-upper"], "primary");
  assert.equal(back("prone_t_raise")["traps-mid"], "primary");
  assert.equal(back("prone_t_raise")["traps-lower"], "secondary");
  assert.equal(back("incline_y_raise")["traps-lower"], "primary");
  assert.equal(back("incline_y_raise")["traps-mid"], "secondary");
  assert.equal(back("seated_cable_row")["traps-mid"], "primary");
  assert.equal(back("seated_cable_row")["traps-lower"], "primary");
  assert.ok(BACK.some(([r]) => r === "traps-lower"));
  for (const id of ["band_pull_apart", "scap_pull_up", "scaption", "row_machine_squeeze"]) assert.equal(mainView(musclesOf(id), BY_ID[id].group), "back", id);
  assert.ok(sameAngle("prone_t_raise", "band_pull_apart"));
  assert.ok(!sameAngle("barbell_shrug", "incline_y_raise"));
  assert.equal(searchExercises("ترابيس")[0] && GROUPS[searchExercises("ترابيس")[0].group].muscle, "Traps");
  assert.ok(searchExercises("lower traps").some((e) => e.id === "incline_y_raise"));
});
test("shrugs logged under Shoulders before Traps existed count for Traps", () => {
  assert.equal(logMuscle({ muscle_group: "Shoulders", exercise: "Barbell shrug", exercise_id: "barbell_shrug" }), "Traps");
  assert.equal(logMuscle({ muscle_group: "Shoulders", exercise: "Dumbbell shrug" }), "Traps");   // typed, no id
  assert.equal(logMuscle({ muscle_group: "Shoulders", exercise: "Dumbbell lateral raise", exercise_id: "db_lateral_raise" }), "Shoulders");
  assert.equal(logMuscle({ muscle_group: "Back", exercise: "Face pull", exercise_id: "face_pull" }), "Back");
  assert.equal(logMuscle({ muscle_group: "Traps", exercise: "Prone T-raise", exercise_id: "prone_t_raise" }), "Traps");
  assert.equal(logMuscle({ muscle_group: "Shoulders", exercise: "my own move" }), "Shoulders");
  assert.equal(logExerciseId({ muscle_group: "Traps", exercise: "Barbell shrug" }), "barbell_shrug");
  // An old shoulder day with shrugs: Shoulders + Traps, and "same as last time" for Traps finds the shrugs.
  const logs = [
    { date: "2026-11-02", muscle_group: "Shoulders", exercise: "Dumbbell shoulder press", exercise_id: "db_shoulder_press", weight_kg: 20, reps: 10, created_at: "2026-11-02T10:00:00Z" },
    { date: "2026-11-02", muscle_group: "Shoulders", exercise: "Barbell shrug", exercise_id: "barbell_shrug", weight_kg: 80, reps: 12, created_at: "2026-11-02T10:30:00Z" },
  ];
  const w = pastWorkouts(logs);
  assert.deepEqual(w[0].muscles, ["Shoulders", "Traps"]);
  assert.deepEqual(lastTimeFor("Traps", w).items.map((i) => i.id), ["barbell_shrug"]);
  assert.deepEqual(lastTimeFor("Shoulders", w).items.map((i) => i.id), ["db_shoulder_press"]);
  // The report counts them for Traps too, and never asks for more trap sets to grow muscle.
  const r = weeklyReport({ week: reportPeriod("2026-11-29"), data: { logs: logs.map((l) => ({ ...l, date: "2026-11-20" })), days: [], weights: [], inbody: [], sessions: [], goal: null } });
  assert.equal(r.training.muscles.Traps, 1);
  assert.equal(r.training.muscles.Shoulders, 1);
  assert.equal(r.training.exercises.find((x) => x.id === "barbell_shrug").muscle, "Traps");
});
test("search finds the pec fly machine in Arabic and English, names first", () => {
  assert.equal(searchExercises("فراشة")[0].id, "pec_deck");
  assert.equal(searchExercises("pec fly")[0].id, "pec_deck");
  assert.ok(searchExercises("rear delt").some((e) => e.id === "reverse_pec_deck"));
  assert.ok(searchExercises("أعلى الصدر").slice(0, 5).every((e) => musclesOf(e).primary.includes("upperChest")));
  assert.deepEqual(searchExercises("   "), []);
  assert.deepEqual(searchExercises("zzzz"), []);
});

// ── Same as last time ──
const pastLogs = [
  { id: "a1", date: "2026-11-05", exercise: "Bench Press", muscle_group: "Chest", weight_kg: 80, reps: 8, created_at: "2026-11-05T17:00:00Z" },
  { id: "a2", date: "2026-11-05", exercise: "Bench Press", muscle_group: "Chest", weight_kg: 80, reps: 7, created_at: "2026-11-05T17:03:00Z" },
  { id: "a3", date: "2026-11-05", exercise: "Cable kickback", muscle_group: "Triceps", weight_kg: 10, reps: 12, created_at: "2026-11-05T17:20:00Z" },
  { id: "a4", date: "2026-11-05", exercise_id: "pec_deck", exercise: "Pec deck", muscle_group: "Chest", weight_kg: 50, reps: 12, created_at: "2026-11-05T17:10:00Z" },
  { id: "a5", date: "2026-11-05", exercise_id: "pec_deck", exercise: "Pec deck", muscle_group: "Chest", weight_kg: 50, reps: 11, created_at: "2026-11-05T17:12:00Z" },
  { id: "a6", date: "2026-11-05", exercise_id: "pec_deck", exercise: "Pec deck", muscle_group: "Chest", weight_kg: 50, reps: 10, created_at: "2026-11-05T17:14:00Z" },
  { id: "b1", date: "2026-11-07", exercise_id: "lat_pulldown", exercise: "Lat pulldown", muscle_group: "Back", weight_kg: 60, reps: 10, created_at: "2026-11-07T17:00:00Z" },
  { id: "c1", date: "2026-11-09", exercise_id: "db_curl", exercise: "Dumbbell curl", muscle_group: "Biceps", weight_kg: 14, reps: 10 },
];
test("past workouts: one per day, newest first, exercises in order with their sets", () => {
  const w = pastWorkouts(pastLogs, { before: "2026-11-09" });
  assert.deepEqual(w.map((x) => x.date), ["2026-11-07", "2026-11-05"]);
  assert.deepEqual(w[1].items.map((i) => [i.id || i.name, i.sets]), [["bench_press", 2], ["pec_deck", 3], ["Cable kickback", 1]]);
  assert.deepEqual(w[1].muscles, ["Chest", "Triceps"]);
});
test("a typed name never turns into another muscle's exercise", () => {
  const w = pastWorkouts(pastLogs, { before: "2026-11-09" });
  const kick = w[1].items.find((i) => i.name === "Cable kickback");
  assert.equal(kick.id, null);
  assert.equal(kick.muscle, "Triceps");
});
test("same as last time: the exercises and sets from the last time you trained that muscle", () => {
  const w = pastWorkouts(pastLogs, { before: "2026-11-09" });
  const last = lastTimeFor("Chest", w);
  assert.equal(last.date, "2026-11-05");
  const slots = slotsFromItems(last.items, { muscle: "Chest" });
  assert.deepEqual(slots.map((s) => [s.ex, s.sets, s.muscle]), [["bench_press", 2, "Chest"], ["pec_deck", 3, "Chest"]]);
  assert.equal(lastTimeFor("Legs", w), null);
  const tri = slotsFromItems(lastTimeFor("Triceps", w).items, { mine: (n) => (n === "Cable kickback" ? { parts: ["triceps"] } : null) });
  assert.ok(tri[0].custom); assert.equal(tri[0].name, "Cable kickback"); assert.deepEqual(tri[0].parts, ["triceps"]);
  assert.ok(sameExercise(slots[0], { ex: "bench_press" }));
  assert.ok(sameExercise(tri[0], { custom: true, name: "cable KICKBACK" }));
});
test("your own exercise keeps its history by name", () => {
  const logs = [{ exercise: "Cable kickback", weight_kg: 10, reps: 12, date: day(-3) }, { exercise: "Other", weight_kg: 5, reps: 5, date: day(-3) }];
  const h = liftHistory(logs, null, customMatch("cable kickback"));
  assert.equal(h.length, 1); assert.equal(h[0].sets[0].weight_kg, 10);
});

// ── Records, volume, rest ──
test("records: heaviest, stronger (e1RM) and bodyweight reps; never on a first time", () => {
  const best = bestOf(hist(["2026-11-01", [[80, 8], [80, 7]]], ["2026-10-25", [[77.5, 9]]]));
  assert.equal(best.weight, 80);
  assert.equal(recordKind({ kg: 82.5, reps: 5 }, best), "weight");
  assert.equal(recordKind({ kg: 80, reps: 10 }, best), "e1rm");
  assert.equal(recordKind({ kg: 80, reps: 8 }, best), null);
  assert.equal(recordKind({ kg: 82.5, reps: 5 }, null), null);
  const bw = bestOf(hist(["2026-11-01", [[0, 12]]]));
  assert.equal(recordKind({ kg: 0, reps: 14 }, bw), "reps");
  assert.equal(recordIndex([{ kg: 80, reps: 9 }, { kg: 82.5, reps: 8 }, null], best), 1);
  assert.ok(e1rm(100, 30) === e1rm(100, 12));
  assert.equal(volumeOf([{ kg: 80, reps: 10 }, { kg: 0, reps: 15 }, null, { weight_kg: 50, reps: 2 }]), 900);
  assert.equal(restSeconds({ compound: true }), 120);
  assert.equal(restSeconds({ compound: true, focus: "strength" }), 180);
  assert.equal(restSeconds({ compound: false, saved: 75 }), 75);
});
test("offline sets get their real ids once sent; a refused one shows as not saved", () => {
  const s = { done: { a: [{ kg: 80, reps: 8, logId: "tmp_1", pending: true }, { kg: 80, reps: 8, logId: "x9", pending: true }], b: [{ kg: 20, reps: 10, logId: "tmp_2", pending: true }] } };
  const r = remapDone(s, { tmp_1: "n1", tmp_2: false }, true);
  assert.deepEqual(r.done.a.map((d) => [d.logId, d.pending]), [["n1", false], ["x9", false]]);
  assert.equal(r.done.b[0], null);
});

// ── Weekly report and calorie check-in ──
test("a report covers two weeks, Sunday to Saturday, and comes every other Sunday", () => {
  assert.deepEqual(reportPeriod("2026-11-15"), { key: "2026-11-15", from: "2026-11-01", to: "2026-11-14" });   // a report Sunday
  assert.deepEqual(reportPeriod("2026-11-17"), { key: "2026-11-15", from: "2026-11-01", to: "2026-11-14" });
  assert.deepEqual(reportPeriod("2026-11-22"), { key: "2026-11-15", from: "2026-11-01", to: "2026-11-14" });   // the Sunday between: no new one
  assert.deepEqual(reportPeriod("2026-11-29"), { key: "2026-11-29", from: "2026-11-15", to: "2026-11-28" });
  assert.deepEqual(reportPeriod("2026-11-14"), { key: "2026-11-01", from: "2026-10-18", to: "2026-10-31" });   // Saturday before
  assert.deepEqual(reportPeriod("2027-01-10"), { key: "2027-01-10", from: "2026-12-27", to: "2027-01-09" });
  assert.deepEqual(pastPeriods("2026-11-17", 3).map((w) => w.from), ["2026-11-01", "2026-10-18", "2026-10-04"]);
  assert.deepEqual(periodBefore(reportPeriod("2026-11-15")), { key: "2026-11-01", from: "2026-10-18", to: "2026-10-31" });
  assert.equal(goalKey(null), null);
  assert.notEqual(goalKey({ id: 1, target_weight: 80 }), goalKey({ id: 1, target_weight: 79 }));
});
test("weight change works with one weigh-in a week", () => {
  const w = weekWeight([{ date: "2026-11-01", weight: 86 }, { date: "2026-11-08", weight: 85.4 }], [], { from: "2026-11-07", to: "2026-11-13" });
  assert.equal(w.delta, -0.6); assert.equal(w.perWeek, -0.6);
  assert.equal(weekWeight([{ date: "2026-11-08", weight: 85.4 }], [], { from: "2026-11-07", to: "2026-11-13" }).start, null);
});
const ciData = (kcal, weights) => {
  const days = [];
  for (let i = 0; i < 28; i++) days.push({ date: new Date(Date.UTC(2026, 10, 13) - i * 864e5).toISOString().slice(0, 10), kcal_in: kcal, protein_g: 160 });
  return { days, weights, sessions: [], scans: [] };
};
const ciGoal = { id: "g", start_date: "2026-10-01", target_date: "2027-02-01", target_weight: 78 };
const ciProfile = { sex: "m", birth_year: 1992, height_cm: 178, activity: "feet" };
test("check-in: losing slower than the goal → a small cut, capped at 150", () => {
  const d = ciData(2400, [{ date: "2026-10-18", weight: 86 }, { date: "2026-10-25", weight: 85.95 }, { date: "2026-11-01", weight: 85.9 }, { date: "2026-11-08", weight: 85.85 }, { date: "2026-11-13", weight: 85.8 }]);
  const c = calorieCheckin({ goal: ciGoal, profile: ciProfile, body: { weight: 85.8 }, ...d, current: 2400, to: "2026-11-13" });
  assert.equal(c.status, "adjust");
  assert.ok(c.change < 0 && c.change >= -MAX_STEP, JSON.stringify(c));
  assert.ok(c.burn > 2300 && c.burn < 2500, JSON.stringify(c));   // weight barely moved → burn ≈ what you ate
});
test("check-in: losing much faster than planned → eat a little more", () => {
  const d = ciData(1700, [{ date: "2026-10-18", weight: 90 }, { date: "2026-10-25", weight: 88.9 }, { date: "2026-11-01", weight: 87.8 }, { date: "2026-11-08", weight: 86.7 }, { date: "2026-11-13", weight: 85.9 }]);
  const c = calorieCheckin({ goal: { ...ciGoal, target_weight: 84, target_date: "2027-04-01" }, profile: ciProfile, body: { weight: 85.9 }, ...d, current: 1700, to: "2026-11-13" });
  assert.equal(c.status, "adjust", JSON.stringify(c));
  assert.ok(c.change > 0 && c.change <= MAX_STEP);
});
test("check-in needs food logged 5+ days and weigh-ins; waits 2 weeks for a new goal", () => {
  const d = ciData(2200, [{ date: "2026-10-25", weight: 86 }, { date: "2026-11-08", weight: 85.5 }]);
  assert.equal(calorieCheckin({ goal: ciGoal, ...d, days: d.days.slice(0, 3), current: 2200, to: "2026-11-13" }).status, "need-food");
  assert.equal(calorieCheckin({ goal: ciGoal, ...d, weights: [], current: 2200, to: "2026-11-13" }).status, "need-weight");
  assert.equal(calorieCheckin({ goal: { ...ciGoal, start_date: "2026-11-08" }, ...d, current: 2200, to: "2026-11-13" }).status, "early");
  assert.equal(calorieCheckin({ goal: null, ...d, current: 2200, to: "2026-11-13" }).status, "no-goal");
});
test("weekly report: food average, workouts, sets and records of the week", () => {
  const data = {
    days: [{ date: "2026-11-08", kcal_in: 2000, protein_g: 150 }, { date: "2026-11-09", kcal_in: 2400, protein_g: 170 }, { date: "2026-10-31", kcal_in: 9999 }],
    logs: [
      { date: "2026-10-25", exercise_id: "bench_press", weight_kg: 80, reps: 8 },
      { date: "2026-11-10", exercise_id: "bench_press", weight_kg: 82.5, reps: 8 },
      { date: "2026-11-10", exercise_id: "bench_press", weight_kg: 80, reps: 8 },
      { date: "2026-11-12", exercise_id: "lat_pulldown", weight_kg: 60, reps: 10 },
    ],
    weights: [], inbody: [], sessions: [], goal: null,
  };
  const r = weeklyReport({ week: reportPeriod("2026-11-15"), data, current: 2200, protein: 170 });
  assert.equal(r.food.days, 2); assert.equal(r.food.kcal, 2200); assert.equal(r.food.protein, 160);
  assert.equal(r.training.workouts, 2); assert.equal(r.training.sets, 3);
  assert.deepEqual(r.training.records.map((x) => [x.id, x.kg]), [["bench_press", 82.5]]);
  assert.equal(r.checkin.status, "no-goal");
});
test("weekly report: time, weight moved, sets per muscle, each exercise vs last time, burn, comparison, advice", () => {
  const set = (date, id, muscle, kg, reps) => ({ date, exercise_id: id, exercise: BY_ID[id].name[0], muscle_group: muscle, weight_kg: kg, reps });
  const data = {
    logs: [
      set("2026-10-27", "bench_press", "Chest", 80, 8), set("2026-10-27", "bench_press", "Chest", 80, 8),
      set("2026-10-06", "incline_db_curl", "Biceps", 12, 11), set("2026-10-06", "incline_db_curl", "Biceps", 12, 11),
      set("2026-10-27", "incline_db_curl", "Biceps", 12, 12), set("2026-10-27", "incline_db_curl", "Biceps", 12, 12),
      set("2026-11-10", "bench_press", "Chest", 82.5, 8), set("2026-11-10", "bench_press", "Chest", 82.5, 8), set("2026-11-10", "bench_press", "Chest", 82.5, 7),
      set("2026-11-12", "incline_db_curl", "Biceps", 12, 15), set("2026-11-12", "incline_db_curl", "Biceps", 12, 15), set("2026-11-12", "incline_db_curl", "Biceps", 12, 15),
      set("2026-11-12", "lat_pulldown", "Back", 60, 10),
    ],
    sessions: [{ date: "2026-11-10", duration_min: 55 }, { date: "2026-11-12", duration_min: 48 }, { date: "2026-10-27", duration_min: 40 }],
    days: [
      { date: "2026-11-08", kcal_in: 2000, protein_g: 120, burn_kcal: 2500 }, { date: "2026-11-09", kcal_in: 2400, protein_g: 130, burn_kcal: 2700 },
      { date: "2026-11-10", kcal_in: 2200, protein_g: 140, burn_kcal: 2600 }, { date: "2026-10-27", kcal_in: 2600, burn_kcal: 2400 },
    ],
    weights: [{ date: "2026-10-30", weight: 86 }, { date: "2026-11-13", weight: 85.4 }], inbody: [], goal: null,
  };
  const r = weeklyReport({ week: reportPeriod("2026-11-15"), data, current: 2200, protein: 170, resting: 1900 });
  assert.equal(r.training.minutes, 103); assert.equal(r.training.sessions, 2);
  assert.equal(r.training.volume, Math.round(82.5 * 8 * 2 + 82.5 * 7 + 12 * 15 * 3 + 60 * 10));
  assert.deepEqual(r.training.muscles, { Chest: 3, Biceps: 3, Back: 1 });
  const bench = r.training.exercises.find((x) => x.id === "bench_press");
  assert.deepEqual([bench.sets, bench.top, bench.prevTop, bench.change, bench.record], [3, 82.5, 80, 2.5, true]);
  const curl = r.training.exercises.find((x) => x.id === "incline_db_curl");
  assert.equal(curl.change, 0); assert.equal(curl.next, null);                    // three sessions and reps climbing: nothing to suggest
  assert.equal(curl.repsChange, 3);                                                 // same 12 kg, 15 reps vs 12 last time
  assert.equal(bench.repsChange, null);
  assert.equal(r.training.exercises[0].muscle, "Chest");                            // ordered by muscle
  assert.deepEqual([r.burn.avg, r.burn.body, r.burn.moving, r.burn.days], [2600, 1900, 700, 3]);
  assert.deepEqual(r.balance, { kcal: -400, kgPerWeek: -0.36 });
  assert.equal(r.food.daily.length, 14); assert.equal(r.food.daily[7].kcal, 2000); assert.equal(r.food.daily[13].kcal, null);
  assert.equal(r.food.daily[7].target, 2200);                                     // each day with its target
  assert.equal(r.food.proteinHit, 0);
  assert.equal(r.weight.delta, -0.6);
  assert.deepEqual([r.prev.workouts, r.prev.sets, r.prev.minutes, r.prev.kcal], [1, 4, 40, 2600]);
  const ks = r.recs.map((x) => x.k);
  assert.ok(ks.includes("recProtein"), ks.join());
  assert.ok(ks.includes("recLogMore"));
  assert.ok(!ks.some((k) => ["recUp", "recSet", "recStall"].includes(k)));
  assert.ok(ks.includes("recSetsLow"));
  assert.ok(r.recs.length <= 8);
  // Two weeks with nothing at all ask for training first.
  const empty = weeklyReport({ week: reportPeriod("2026-11-29"), data, current: 2200, protein: 170, resting: 1900 });
  assert.equal(empty.recs[0].k, "recNoTraining");
});
test("report document: every section, in both languages, and as text to paste anywhere", () => {
  const set = (date, id, muscle, kg, reps) => ({ date, exercise_id: id, exercise: BY_ID[id].name[0], muscle_group: muscle, weight_kg: kg, reps });
  const data = {
    logs: [set("2026-10-27", "bench_press", "Chest", 80, 8), set("2026-11-10", "bench_press", "Chest", 82.5, 8), set("2026-11-12", "lat_pulldown", "Back", 60, 10)],
    sessions: [{ date: "2026-11-10", duration_min: 75 }],
    days: [{ date: "2026-11-09", kcal_in: 2400, protein_g: 130, burn_kcal: 2700 }, { date: "2026-11-10", kcal_in: 2200, protein_g: 175, burn_kcal: 2600 }],
    weights: [{ date: "2026-10-30", weight: 86 }, { date: "2026-11-13", weight: 85.4 }], inbody: [], goal: null,
  };
  const r = weeklyReport({ week: reportPeriod("2026-11-15"), data, current: 2200, protein: 170, resting: 1900 });
  for (const lang of ["en", "ar"]) {
    const t = makeT(lang);
    const blocks = reportDoc(r, { t, lang, name: "Ali" });
    const types = blocks.map((b) => b.type);
    for (const ty of ["title", "sub", "stats", "h2", "bars", "table", "list", "checkin"]) assert.ok(types.includes(ty), `${lang} ${ty}`);
    assert.equal(blocks.find((b) => b.type === "stats").items.length, 7);
    const text = docText(blocks);
    assert.ok(!/\{[a-z0-9]+\}/i.test(text), `${lang}: an unfilled {placeholder} in the text`);
    assert.ok(text.includes("82.5×8"), lang);
    assert.ok(text.includes("1,250") || text.includes("1250") || text.length > 400);
    if (lang === "en") {
      assert.ok(text.startsWith("# Two-week report"));
      assert.ok(text.includes("| Exercise | Sets | Best set | vs last time |"));
      assert.ok(text.includes("Bench press"));
      assert.ok(text.includes("body 1,900 + movement 750"));     // (2,700 + 2,600) / 2 = 2,650
      assert.ok(text.includes("## For the next two weeks"));
    } else {
      assert.ok(text.startsWith("# تقرير الأسبوعين"));
      assert.ok(text.includes("بنش برس"));
      assert.ok(text.includes("جسمك 1,900 + حركتك 750"));
    }
  }
});
test("PDF file: valid structure, one A4 page per image, offsets that match", () => {
  const fakeJpeg = (n) => ({ bytes: new Uint8Array(Array.from({ length: n }, (_, i) => i % 251)), w: 1190, h: 1684 });
  const bytes = pdfBytes([fakeJpeg(300), fakeJpeg(200)], { title: "التقرير الأسبوعي 1 Nov" });
  const text = Buffer.from(bytes).toString("latin1");
  assert.ok(text.startsWith("%PDF-1.4\n"));
  assert.ok(text.trimEnd().endsWith("%%EOF"));
  assert.equal((text.match(/\/Type \/Page /g) || []).length, 2);
  assert.ok(text.includes("/Count 2"));
  assert.ok(text.includes("/MediaBox [0 0 595.28 841.89]"));
  // every xref entry points at "n 0 obj"
  const xrefAt = Number(text.match(/startxref\n(\d+)/)[1]);
  assert.ok(text.slice(xrefAt).startsWith("xref"));
  const entries = text.slice(xrefAt).split("\n").slice(3).filter((l) => /^\d{10} 00000 n $/.test(l));
  entries.forEach((l, i) => { const at = Number(l.slice(0, 10)); assert.ok(text.slice(at).startsWith(`${i + 1} 0 obj`), `object ${i + 1}`); });
  assert.equal(entries.length, 1 + 1 + 3 * 2 + 1);   // catalog, pages, 3 per page, info
  assert.ok(text.includes("/Title <FEFF"));           // the title as UTF-16, so Arabic shows right
});

// ── Food log ──
test("food log: a row per day, newest first, with burn and ± target", () => {
  const days = [{ date: "2026-11-11", kcal_in: 800 }, { date: "2026-11-10", kcal_in: 2400, protein_g: 160, burn_kcal: 2700 }];
  const rows = dayRows({ days, sessions: [{ date: "2026-11-09", day_kcal: 2500 }], today: "2026-11-11", n: 5, target: 2200 });
  assert.deepEqual(rows.map((r) => r.date), ["2026-11-11", "2026-11-10", "2026-11-09", "2026-11-08", "2026-11-07"]);
  assert.equal(rows[0].today, true);
  assert.equal(rows[1].diff, 200); assert.equal(rows[1].burn, 2700);
  assert.equal(rows[2].logged, false); assert.equal(rows[2].burn, 2500); assert.equal(rows[2].diff, null);
});
test("last 7 days: full days only (today is still going), averages over the days you logged", () => {
  const days = [
    { date: "2026-11-11", kcal_in: 900 },                                        // today — not counted
    { date: "2026-11-10", kcal_in: 2100, protein_g: 150, burn_kcal: 2600 },
    { date: "2026-11-09", kcal_in: 2500, protein_g: 170 },
    { date: "2026-11-04", kcal_in: 1900, burn_kcal: 2500 },
    { date: "2026-11-03", kcal_in: 3000 },                                        // 8 days ago — not counted
  ];
  const w = lastSeven({ days, sessions: [], today: "2026-11-11", target: 2200, proteinTarget: 170 });
  assert.equal(w.from, "2026-11-04"); assert.equal(w.to, "2026-11-10");
  assert.equal(w.logged, 3); assert.equal(w.total, 6500); assert.equal(w.avg, 2167); assert.equal(w.vsTarget, -33);
  assert.equal(w.protein, 160);                                                  // days without protein don't pull it down
  assert.equal(w.burn, 2550); assert.equal(w.balance, -550); assert.equal(w.kgPerWeek, -0.5);
  assert.equal(w.rows.length, 7); assert.equal(w.rows[0].date, "2026-11-04");
});

// ── The day's calorie target follows the day's burn ──
test("today's target = today's burn (body + movement so far) − your goal's deficit, never below the safe minimum", () => {
  const targets = { kcal: 2150, maintenance: 2387, goalAdjust: -240 };
  assert.deepEqual(dayTarget({ targets, burn: null, bmr: 1822, sex: "m" }), { kcal: 2150, live: false });    // nothing from the watch yet: the plan
  const d = dayTarget({ targets, burn: 2510, bmr: 1822, sex: "m" });                                          // 1,822 + 688 so far
  assert.deepEqual([d.kcal, d.live, d.burn, d.adjust, d.floor], [2270, true, 2510, -240, null]);
  const morning = dayTarget({ targets, burn: 1872, bmr: 1822, sex: "m" });
  assert.deepEqual([morning.kcal, morning.floor], [2000, 2000]);                                               // 1,822 × 1.1
  assert.equal(kcalFloor(1822, "m"), 2000); assert.equal(kcalFloor(1000, "f"), 1200);
  // A check-in you applied takes 150 more off; "use it now" (shift 0) starts again from the goal.
  const locked = { ...targets, kcal: 2000, lock: { kcal: 2000, shift: -150 } };
  assert.equal(liveAdjust(locked), -390); assert.equal(dayTarget({ targets: locked, burn: 2510, bmr: 1822, sex: "m" }).kcal, 2120);
  assert.equal(liveAdjust({ ...locked, lock: { kcal: 2150, shift: 0 } }), -240);
  // Gaining: the surplus goes on top. No plan yet (no profile): no target.
  assert.equal(dayTarget({ targets: { kcal: 2700, maintenance: 2400, goalAdjust: 300 }, burn: 2500, bmr: 1700, sex: "m" }).kcal, 2800);
  assert.equal(dayTarget({ targets: null, burn: 2500 }).kcal, null);
  // The plan carries the goal's own deficit, before the safe minimum.
  const tg = dailyTargets({ goal: { target_weight: 80, target_date: "2027-03-01" }, body: { weight: 86 }, maint: { kcal: 2400, bmr: { kcal: 1800 } }, profile: { sex: "m" }, now: Date.UTC(2026, 10, 12) });
  assert.ok(tg.goalAdjust < 0 && tg.kcal === Math.max(Math.round((2400 + tg.goalAdjust) / 10) * 10, 1980), JSON.stringify(tg));
});
test("the line under today's calories shows the sum, in both languages", () => {
  const en = makeT("en"), ar = makeT("ar");
  const plain = (s) => s.replace(/[⁦-⁩]/g, "");
  assert.equal(plain(burnLine({ live: true, kcal: 2270, burn: 2510, adjust: -240, floor: null }, en)), "burned 2,510 − 240 for your goal");
  assert.equal(plain(burnLine({ live: true, kcal: 2000, burn: 1872, adjust: -240, floor: 2000 }, en)), "burned 1,872 − 240 for your goal · never below 2,000");
  assert.equal(plain(burnLine({ live: true, kcal: 2800, burn: 2500, adjust: 300, floor: null }, en)), "burned 2,500 + 300 for your goal");
  assert.equal(plain(burnLine({ live: true, kcal: 2510, burn: 2510, adjust: 0, floor: null }, en)), "your burn so far: 2,510");
  assert.equal(burnLine({ live: false, kcal: 2150 }, en), "");
  const a = burnLine({ live: true, kcal: 2270, burn: 2510, adjust: -240, floor: null }, ar);
  assert.ok(a.includes("⁦2,510 − 240⁩"), a);                    // the sum stays in one left-to-right piece
  assert.equal(plain(a), "حرقت 2,510 − 240 عشان هدفك");
});
test("food log: each day against its own target (its burn − the deficit, or the plan)", () => {
  const targetFor = (burn) => (burn ? { kcal: burn - 240, live: true } : { kcal: 2150, live: false });
  const days = [{ date: "2026-11-10", kcal_in: 2300, burn_kcal: 2600 }, { date: "2026-11-09", kcal_in: 2200 }];
  const rows = dayRows({ days, sessions: [], today: "2026-11-11", n: 3, target: 2150, targetFor });
  assert.deepEqual(rows.map((r) => [r.date, r.target, r.diff, r.live]), [["2026-11-11", 2150, null, false], ["2026-11-10", 2360, -60, true], ["2026-11-09", 2150, 50, false]]);
  const w = lastSeven({ days, sessions: [], today: "2026-11-11", target: 2150, targetFor });
  assert.equal(w.vsTarget, -5); assert.equal(w.target, 2255);           // (−60 + 50) / 2 · (2,360 + 2,150) / 2
});
test("weekly report: food against each day's target; the check-in against what you were asked to eat", () => {
  const days = [];
  for (let i = 0; i < 28; i++) {
    const burn = 2500 + (i % 3) * 100;
    days.push({ date: new Date(Date.UTC(2026, 10, 14) - i * 864e5).toISOString().slice(0, 10), kcal_in: burn - 240, protein_g: 160, burn_kcal: burn, burn_source: "watch" });
  }
  const weights = [{ date: "2026-10-18", weight: 86 }, { date: "2026-10-25", weight: 85.95 }, { date: "2026-11-01", weight: 85.9 }, { date: "2026-11-08", weight: 85.85 }, { date: "2026-11-14", weight: 85.8 }];
  const data = { days, weights, inbody: [], sessions: [], logs: [], goal: ciGoal };
  const targetFor = (burn) => (burn ? { kcal: burn - 240, live: true, adjust: -240 } : { kcal: 2150, live: false });
  const args = { week: reportPeriod("2026-11-15"), data, profile: ciProfile, body: { weight: 85.8 }, current: 2150, protein: 170 };
  const r = weeklyReport({ ...args, targetFor, adjust: -240 });
  assert.equal(r.food.liveDays, 14);
  assert.equal(r.food.target, r.food.kcal);                              // you ate each day's target
  assert.ok(!r.recs.some((x) => x.k === "recEatOver" || x.k === "recEatUnder"), r.recs.map((x) => x.k).join());
  assert.deepEqual([r.checkin.live, r.checkin.adjust, r.checkin.current], [true, -240, r.food.target]);   // not the 2,150 plan
  const text = docText(reportDoc(r, { t: makeT("en"), lang: "en", name: "" }));
  assert.ok(/your target (becomes your burn|\(your burn) −/.test(text), text.slice(text.indexOf("## Calorie")));
  const plan = weeklyReport(args);                                       // no watch: the plan, as before
  assert.deepEqual([plan.food.target, plan.checkin.live, plan.checkin.current ?? 2150], [2150, false, 2150]);
});
test("rest beep mixes with your music (never pauses it) and lets go of the audio after", () => {
  const calls = [];
  class FakeAC {
    constructor() { this.state = "running"; this.currentTime = 0; this.destination = {}; }
    resume() { this.state = "running"; calls.push("resume"); }
    suspend() { this.state = "suspended"; calls.push("suspend"); }
    createOscillator() { return { type: "", frequency: {}, connect: (g) => g, start() {}, stop() {} }; }
    createGain() { return { gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect: (d) => d }; }
  }
  const session = { type: "auto" };
  Object.defineProperty(globalThis.navigator, "audioSession", { value: session, configurable: true });
  globalThis.window = { AudioContext: FakeAC };
  try {
    primeSound();
    assert.equal(session.type, "ambient");            // "playback" would stop the music
    scheduleBeep(Date.now() + 60000);
    assert.equal(session.type, "ambient");
    cancelBeep();
    assert.deepEqual(calls, ["suspend"]);             // audio off again once nothing is waiting
    primeSound();
    assert.equal(calls.at(-1), "resume");             // the next ✓ tap wakes it
    cancelBeep();
  } finally {
    delete globalThis.window;
    delete globalThis.navigator.audioSession;
  }
});
test("no text field under 16px (iPhone zooms the whole page into smaller ones)", () => {
  const css = readFileSync("src/styles.css", "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  const bad = [...css.matchAll(/([^{}]*\b(?:input|textarea|select)\b[^{}]*)\{([^}]*)\}/g)]
    .filter(([, , body]) => { const m = body.match(/font-size:\s*(\d+(?:\.\d+)?)px/); return m && +m[1] < 16; })
    .map(([, sel]) => sel.trim());
  assert.deepEqual(bad, []);
  for (const f of ["src/screens/Train.jsx", "src/sheets/AddExercise.jsx", "src/sheets/Sheets.jsx"]) {
    const src = readFileSync(f, "utf8");
    assert.ok(!/<input[^>]*fontSize:\s*1[0-5]\b/.test(src), f);
  }
});

// ── Goals in the report, and the realistic-date check ──
test("realistic check: no training experience saved counts as 6 months–2 years; muscle counts in the realistic date", () => {
  assert.equal(typicalMuscleRate({ experience: null, sex: "m", losing: true }), typicalMuscleRate({ experience: "mid", sex: "m", losing: true }));
  assert.ok(typicalMuscleRate({ experience: undefined }) > 0);
  const f = feasibility({ goal: { target_weight: 83, target_body_fat: 18.5, target_muscle_kg: 65, target_date: "2027-01-05" },
    body: { weight: 84, bodyFat: 20.1, muscleKg: 63.7 }, profile: { sex: "m", experience: null }, now: Date.UTC(2026, 10, 17) });
  assert.ok(f.muscle.typical > 0 && f.muscle.kind === "bad", JSON.stringify(f.muscle));   // was NaN → "Typical: about —"
  assert.equal(f.earliest, f.byTarget.muscle);              // the slowest target sets the date
  assert.ok(f.earliest > "2027-01-05", f.earliest);           // later than the date picked, never earlier
});
test("two-week report, led by the goals: needed vs actual pace, status, the deficit it takes, what to do", () => {
  const goal = { id: "g", start_date: "2026-10-01", target_date: "2027-01-05", target_weight: 83, target_body_fat: 18.5, target_muscle_kg: 65 };
  const weights = [["2026-10-12", 85.0], ["2026-10-19", 84.95], ["2026-10-26", 84.85], ["2026-11-02", 84.8], ["2026-11-09", 84.7], ["2026-11-13", 84.6]]
    .map(([date, weight], i) => ({ id: `w${i}`, date, weight }));
  const inbody = [{ date: "2026-10-13", weight: 85, body_fat: 20.6, smm_kg: 38.4 }, { date: "2026-11-11", weight: 84.6, body_fat: 20.2, smm_kg: 38.2 }];
  const days = Array.from({ length: 14 }, (_, i) => ({ date: new Date(Date.UTC(2026, 10, 1 + i)).toISOString().slice(0, 10), kcal_in: 2300, protein_g: 150, burn_kcal: 2450, burn_source: "watch" }));
  const set = (date, id, muscle, kg, reps) => ({ date, exercise_id: id, exercise: BY_ID[id].name[0], muscle_group: muscle, weight_kg: kg, reps });
  const logs = [set("2026-11-03", "bench_press", "Chest", 80, 8), set("2026-11-05", "lat_pulldown", "Back", 60, 10), set("2026-11-10", "bench_press", "Chest", 80, 8)];
  const data = { days, weights, inbody, logs, sessions: [], goal };
  const targetFor = (burn) => (burn ? { kcal: burn - 300, live: true, adjust: -300 } : { kcal: 2150, live: false });
  const r = weeklyReport({ week: reportPeriod("2026-11-17"), data, profile: { sex: "m" }, body: { weight: 84.6 }, current: 2150, protein: 175, targetFor, adjust: -300 });
  const G = r.goals;
  const by = Object.fromEntries(G.rows.map((x) => [x.key, x]));
  assert.equal(G.daysLeft, 51);                                  // from the report day, 15 Nov, to 5 Jan
  assert.equal(by.weight.status, "behind", JSON.stringify(by.weight));
  assert.ok(by.weight.need < -0.2 && by.weight.pace > by.weight.need && by.weight.pace < 0, JSON.stringify(by.weight));
  assert.equal(by.bodyFat.status, "behind", JSON.stringify(by.bodyFat));
  assert.equal(by.muscle.status, "wrong", JSON.stringify(by.muscle));
  assert.deepEqual([G.deficitNeed, G.deficitNow], [300, 150]);   // the goal takes 300 off; you ran 150
  assert.ok(G.muscle && G.muscle.needWeek > G.muscle.typicalWeek * 1.5 && G.muscle.realistic > "2027-01-05", JSON.stringify(G.muscle));
  const ks = r.recs.map((x) => x.k);
  assert.equal(ks[0], "recDeficitUp", ks.join());
  assert.equal(r.recs[0].p.x, 150);
  assert.ok(ks.includes("recMuscleLow") && ks.includes("recMuscleDate"), ks.join());
  assert.ok(!ks.includes("recEatOver") && !ks.includes("recEatUnder"), ks.join());   // said once, by the goal advice
  for (const lang of ["en", "ar"]) {
    const text = docText(reportDoc(r, { t: makeT(lang), lang, name: "" }));
    assert.ok(!/\{[a-z0-9]+\}/i.test(text), `${lang}: an unfilled {placeholder}`);
    if (lang === "en") {
      assert.ok(text.includes("## Your goals") && text.includes("| Goal | Now → target | Needed a week | Your pace a week | Status |"), text.slice(0, 900));
      assert.ok(text.includes("Behind") && text.includes("Wrong way"));
      assert.ok(text.includes("about 300 kcal a day off your burn; these two weeks you averaged a 150 kcal deficit"));
      assert.ok(text.includes("eat about 150 kcal a day less"));
    } else assert.ok(text.includes("## أهدافك") && text.includes("متأخر"));
  }
});

test("two-week report: a goal's first weeks are not judged, the same as on the Goal page", () => {
  const goal = { id: "g", start_date: "2026-12-22", created_at: "2026-12-22T18:40:00Z", target_date: "2027-03-10", target_weight: 82.4, target_body_fat: 18, target_muscle_kg: 65 };
  const scan = (date, weight, body_fat, smm_kg, created_at) => ({ id: `s${date}`, date, weight, body_fat, smm_kg, created_at });
  const inbody = [scan("2026-11-25", 83.7, 19.9, 63.7, "2026-11-25T18:00:00Z"), scan("2026-12-20", 84, 20.1, 63.8, "2026-12-23T06:30:00Z"), scan("2026-12-23", 85.1, 20.7, 64.1, "2026-12-23T06:15:00Z")];
  const data = { days: [], weights: [], inbody, logs: [], sessions: [], goal };
  const at = (today) => weeklyReport({ week: reportPeriod(today), data, profile: { sex: "m" }, body: { weight: 85.1 }, current: 2400, protein: 175, targetFor: () => ({ kcal: 2400, live: false }), adjust: -280 });
  const T = (r, lang = "en") => docText(reportDoc(r, { t: makeT(lang), lang, name: "" }));
  // The two weeks it began in (13–26 Dec): weight and fat went up, and nothing is called wrong yet.
  const now = at("2026-12-27");
  assert.deepEqual(now.goals.rows.map((x) => x.status), ["early", "early", "early"]);
  assert.deepEqual([now.goals.before, now.goals.judge], [null, "2027-01-03"]);
  assert.ok(T(now).includes("your pace is judged from 3 Jan") && T(now).includes("Too early") && !/Wrong way|Behind|At your current pace/.test(T(now)), T(now).slice(0, 900));
  assert.ok(!now.recs.some((x) => ["recWrongWay", "recMuscleLow", "recMuscleGoal"].includes(x.k)), now.recs.map((x) => x.k).join());
  // The two weeks before it (29 Nov – 12 Dec).
  const old = at("2026-12-23");
  assert.equal(old.goals.before, "2026-12-20"); assert.equal(old.goals.judge, null);
  assert.ok(T(old).includes("Your goal began on 20 Dec, after these two weeks") && !/Wrong way|Behind|On track|Too early|At your current pace/.test(T(old)), T(old).slice(0, 900));
  assert.ok(T(old, "ar").includes("الهدف بدأ 20 ديسمبر"));
  // A new goal that has no readings of its own yet: the report says so too, and none of the old ones count.
  const empty = weeklyReport({ week: reportPeriod("2026-12-27"), data: { ...data, goal: { ...goal, start_date: "2026-12-14" }, mine: { weights: [], inbody: [] } }, profile: { sex: "m" }, body: { weight: 85.1 }, current: 2400, protein: 175, targetFor: () => ({ kcal: 2400, live: false }), adjust: -280 });
  assert.deepEqual(empty.goals.rows.map((x) => [x.status, x.now]), [["nodata", undefined], ["nodata", undefined], ["nodata", undefined]]);
  assert.ok(!/85\.1 →|84 →/.test(T(empty)) && !/undefined|NaN/.test(T(empty) + T(empty, "ar")), T(empty).slice(0, 900));
  // Four weeks later there is a pace to judge.
  const later = weeklyReport({ week: reportPeriod("2027-01-24"), data: { ...data, inbody: [...inbody, scan("2027-01-20", 85.6, 20.9, 64.2, "2027-01-20T18:00:00Z")] }, profile: { sex: "m" }, body: { weight: 85.6 }, current: 2400, protein: 175, targetFor: () => ({ kcal: 2400, live: false }), adjust: -280 });
  assert.deepEqual(later.goals.rows.map((x) => x.status), ["wrong", "wrong", "behind"], JSON.stringify(later.goals.rows)); assert.equal(later.goals.judge, null);
});

// ── Every text exists in both languages ──
test("every t(\"key\") used in the app exists in English and Arabic", () => {
  const files = [];
  const walk = (d) => readdirSync(d).forEach((f) => { const p = join(d, f); statSync(p).isDirectory() ? walk(p) : /\.(jsx?|mjs)$/.test(f) && files.push(p); });
  walk("src");
  files.splice(files.findIndex((f) => f.endsWith("i18n.js")), 1);
  const keys = new Set();
  files.forEach((f) => { for (const m of readFileSync(f, "utf8").matchAll(/\bt\("([A-Za-z0-9_]+)"/g)) keys.add(m[1]); });
  // Keys built at runtime
  ["plStep1", "plStep2", "plStep3", "plNext1", "plNext2", "plNext3", "plFoot1", "plFoot2", "plFoot3",
   "rec_up", "rec_set", "rec_swap", ...["up", "easy", "set", "setBody", "jump", "swap"].map((k) => `recT_${k}`), "recTaken", "recSkip",
   ...["onTrack", "slower", "notLosing", "faster", "gainSlow", "gainFast", "muscleDown", "protein", "logFood", "rescan"].map((k) => `tip_${k}`),
   "painShoulder", "painBack", "painKnee", "painWrist", "pr_weight", "pr_e1rm", "pr_reps", "sumMore", "sumLess", "ph_front", "ph_side", "ph_back", "ciWhyDown", "ciWhyUp", "ciNeedFood", "ciNeedWeight", "ciEarly", "ciNoGoal", "easy", "ok", "hard", "waist", "chest", "hips", "arms", "thighs",
   "mWeight", "mFat", "mMuscle", "goalLose", "goalGain", "goalRecomp", "goalMaintain", "tagOk", "tagWarn", "tagBad", "tagDone",
  ].forEach((k) => keys.add(k));
  const missing = [...keys].filter((k) => STR.en[k] === undefined || STR.ar[k] === undefined);
  assert.deepEqual(missing, []);
});
test("English and Arabic have the same keys and placeholders", () => {
  const en = Object.keys(STR.en), ar = Object.keys(STR.ar);
  assert.deepEqual(en.filter((k) => !ar.includes(k)), []);
  assert.deepEqual(ar.filter((k) => !en.includes(k)), []);
  const ph = (s) => (typeof s === "string" ? [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(",") : "");
  const bad = en.filter((k) => ph(STR.en[k]) !== ph(STR.ar[k]));
  assert.deepEqual(bad, []);
});

test("two-week report: weights that stood still for four weeks get a suggestion", () => {
  const logs = [], put = (ex, m, kg, reps, sets = 3) => { for (let d = 1; d <= 37; d += 4) for (let i = 0; i < sets; i++) logs.push({ date: addDays("2026-11-14", -d), exercise_id: ex, exercise: ex, muscle_group: m, weight_kg: kg, reps, set_no: i + 1 }); };
  put("bench_press", "Chest", 80, 12); put("seated_cable_row", "Back", 60, 10); put("db_curl", "Biceps", 12, 15);
  const data = { profile: { sex: "m", birth_year: 1990, height_cm: 178 }, plan: null, logs, sessions: [], days: [], weights: [], inbody: [], goal: null };
  const rep = weeklyReport({ week: reportPeriod("2026-11-15"), data, current: 2200, protein: 170, resting: 1900 });
  const get = (k) => rep.recs.find((x) => x.k === k)?.p;
  assert.deepEqual([get("recUp").name[0], get("recUp").from, get("recUp").to, get("recUp").wk[1]], ["Bench press", 80, 82.5, "5 أسابيع"]);
  assert.ok(get("recSet").wk[0].endsWith(" weeks"));
  assert.equal(get("recStall"), undefined);
});

// ── The 3D body on Home ──
test("3D body: shape and shaders are the prototype's, untouched", () => {
  const print = createHash("sha256").update(sculpt.toString() + VERTEX + FRAGMENT).digest("hex").slice(0, 16);
  assert.equal(print, "173c0673fa76ec9d");
  assert.equal(LOOKS.original.frag, FRAGMENT);
  assert.equal(LOOKS.original.helper, 0);
  assert.equal(["vec3(.07,.80,.38)", "vec3(.30,1.,.60)", "vec3(.05,.19,.10)"].filter((c) => LOOKS.app.frag.includes(c)).length, 3);
});
test("3D body: every muscle we train has a part that lights up", () => {
  const m = sculpt(), names = partNames(m.M);
  assert.ok(m.P.length / 3 <= 65536);   // the drawing uses 16-bit indexes
  assert.equal(m.P.length / 3, names.length);
  m.M.forEach((k, i) => { if (k) assert.equal(names[i], k); });   // naming two more parts renames none of the original's
  const none = Object.keys(MUSCLE_LABELS).filter((k) => !names.includes(partFor(k)));
  assert.deepEqual(none, ["adductors"]);   // the model has no inner-thigh piece
});
test("3D body: turns to the side and framing that show the day's muscles", () => {
  const look = (primary, secondary) => { const s = sceneFor({ primary, secondary }); return [s.back, s.zoom]; };
  assert.deepEqual(look(["upperChest", "midChest", "triceps"]), [false, 0]);
  assert.deepEqual(look(["lats", "midBack", "biceps"]), [true, 0]);
  assert.deepEqual(look(["quads", "hamstrings", "glutes"]), [false, 1]);
  assert.deepEqual(look(["hamstrings", "glutes"]), [true, 1]);
  assert.deepEqual(look(["quads", "midChest"]), [false, 2]);
  assert.deepEqual(look([]), [false, 2]);
  assert.deepEqual(sceneFor({ primary: ["triceps"], secondary: ["tricepsLong", "midChest"] }).helpers, ["chestMid"]);
});

test("leg days: head and shoes stay in view and clear of the text, from every side", () => {
  const { P } = sculpt();
  for (const [W, H, top, foot] of [[356, 359, 11, 90], [406, 392, 11, 90], [286, 320, 11, 135], [812, 784, 22, 180]]) {
    const { scale, offset } = fitWhole(W, H, top, foot);
    let hi = Infinity, lo = -Infinity, side = 0;
    for (let a = 0; a < 6.28; a += 0.26) for (let i = 0; i < P.length; i += 3) {
      const x = P[i] * Math.cos(a) + P[i + 2] * Math.sin(a), z = P[i + 2] * Math.cos(a) - P[i] * Math.sin(a), k = scale * 410 / (410 - z);
      const y = H / 2 - (offset - P[i + 1]) * k; hi = Math.min(hi, y); lo = Math.max(lo, y); side = Math.max(side, Math.abs(x * k));
    }
    assert.ok(hi >= top - 0.5 && hi < top + 8, `head ${hi}`); assert.ok(lo <= H - foot + 0.5 && lo > H - foot - 8, `shoes ${lo}`); assert.ok(side < W / 2, `hands ${side}`);
  }
});

test("app icon: every file the page, the manifest and the logo name is there, at its size", () => {
  const at = (f) => new URL(`../${f}`, import.meta.url), read = (f) => readFileSync(at(f), "utf8");
  const side = (f) => { const b = readFileSync(at(`public/${f}`)); assert.equal(b.toString("latin1", 1, 4), "PNG", f); assert.equal(b.readUInt32BE(16), b.readUInt32BE(20), f); return b.readUInt32BE(16); };
  const links = [...read("index.html").matchAll(/<link rel="(?:apple-touch-)?icon"[^>]*>/g)].map(([l]) => [/href="\/([^"]+)"/.exec(l)[1], +/sizes="(\d+)x/.exec(l)[1]]);
  const listed = JSON.parse(read("public/manifest.webmanifest")).icons.map((i) => [i.src, parseInt(i.sizes, 10)]);
  assert.equal(links.length, 3); assert.equal(listed.length, 3);
  for (const [f, s] of [...links, ...listed]) assert.equal(side(f), s, f);
  assert.ok(existsSync(at(`public/${/BASE_URL\}([\w.-]+)/.exec(read("src/ui.jsx"))[1]}`)));
});

test("food entries: one can be corrected in place, and deleting a set total brings back what it replaced", () => {
  const was = globalThis.localStorage, m = new Map(); globalThis.localStorage = { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
  try {
    const d = "2026-12-24", kcal = () => itemsFor(d).map((x) => x.kcal);
    const a = addItem(d, { kcal: 400, protein: 20, name: "Oats" }), b = addItem(d, { kcal: 7000, protein: 45 }), at = itemsFor(d)[1].at;
    updateItem(d, b, { kcal: 700, protein: 45, name: " Lunch " });
    assert.deepEqual(itemsFor(d).map((x) => [x.id, x.kcal, x.protein, x.name]), [[a, 400, 20, "Oats"], [b, 700, 45, "Lunch"]]); assert.equal(itemsFor(d)[1].at, at);
    const set = addItem(d, { kcal: 1500, protein: 90, kind: "set", was: { kcal: 1100, protein: 65 } }); addItem(d, { kcal: 200 });
    assert.deepEqual(kcal(), [1500, 200]); assert.equal(itemsFor(d)[0].was.kcal, 1100);
    updateItem(d, set, { kcal: 1600, protein: 90 }); removeItem(d, set);
    assert.deepEqual(kcal(), [400, 700, 200]);
    removeItem(d, "nothing"); assert.equal(kcal().length, 3);
    // a total set before 1.26 has nothing to bring back
    const e = "2026-12-20", old = addItem(e, { kcal: 1000, kind: "set" }); removeItem(e, old); assert.deepEqual(itemsFor(e), []);
  } finally { globalThis.localStorage = was; }
});
test("numbers typed on an Arabic keyboard are read", () => {
  assert.equal(coerceNumber("٨٥٫٥"), 85.5); assert.equal(coerceNumber("٦٥٠"), 650); assert.equal(coerceNumber("١٬٢٠٠"), 1200); assert.equal(coerceNumber("1,200"), 1200); assert.equal(coerceNumber("85,5"), 85.5);
});
test("a new icon: what is only on the phone goes into a file and comes back whole", async () => {
  const phone = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => m.delete(k), m }; };
  const was = globalThis.localStorage, get = (k) => JSON.parse(localStorage.getItem(k)), set = (k, v) => localStorage.setItem(k, typeof v === "string" ? v : JSON.stringify(v));
  const today = localISO(), pics = new Map(), shot = (n) => new Blob([Uint8Array.from({ length: 70000 }, (_, i) => (i * n) % 256)], { type: "image/jpeg" });
  try {
    const old = globalThis.localStorage = phone(), session = { date: today, slots: [], done: { a: [{ kg: 60, reps: 8 }] } };
    set("evolve_token", "secret-token"); set("evolve_refresh", "secret-refresh"); set("evolve_sync_key_u1", "secret-key"); set("evolve_cache_u1", { big: 1 }); set("evolve_meals_u2", [{ name: "hers" }]);
    set("evolve_meals_u1", [{ name: "Oats", kcal: 400, protein: 20, uses: 9 }, { name: "Rice", kcal: 600, protein: 40, uses: 2 }]);
    set("evolve_food_items_u1", { [today]: [{ id: "f1", kcal: 400, kind: "add", at: 5 }], "2026-12-01": [{ id: "f0", kcal: 90, kind: "add", at: 1 }] });
    set("evolve_myex_u1", [{ name: "Sled", photo: "data:x" }]); set("evolve_train_u1", session); set("evolve_kcal_lock_u1", { kcal: 2100, goalKey: "g", since: "2026-12-14" });
    set("evolve_week_seen_u1", "w51"); set("evolve_plan_choice", "no");
    const photos = [{ date: "2026-12-01", angle: "front", at: 7, blob: shot(3) }, { date: "2026-12-15", angle: "back", at: 8, blob: shot(7) }];
    const made = await makeCopy("u1", { list: async () => photos });
    assert.deepEqual(made.count, { photos: 2, meals: 2, own: 1, food: 2 }); assert.equal(made.photosLost, false);
    const text = await made.blob.text(); assert.ok(!/secret|hers|"big"/.test(text));
    // no photos to be read: said, never left out quietly
    assert.equal((await makeCopy("u1", { list: async () => { throw new Error("x"); } })).photosLost, true);
    // the wrong file, a cut one, someone else's
    assert.equal(readCopy("hello", "u1").error, "carryNotCopy"); assert.equal(readCopy('{"a":1}', "u1").error, "carryNotCopy");
    assert.equal(readCopy(text.slice(0, -400), "u1").error, "carryCut"); assert.equal(readCopy(text, "u2").error, "carryOther");
    // the new icon has been used a little already
    globalThis.localStorage = phone(); set("evolve_token", "new");
    set("evolve_meals_u1", [{ name: "oats", kcal: 420, protein: 21, uses: 1 }, { name: "Eggs", kcal: 200, protein: 18, uses: 0 }]);
    set("evolve_food_items_u1", { [today]: [{ id: "f9", kcal: 200, kind: "add", at: 9 }] }); set("evolve_kcal_lock_u1", { kcal: 2180, goalKey: "g", since: today });
    const io = { list: async () => [...pics.values()], put: async (p) => { pics.set(p.date + p.angle, p); } };
    for (let again = 0; again < 2; again++) {   // twice changes nothing more
      assert.deepEqual(await bringBack(readCopy(text, "u1").copy, "u1", io), { count: made.count, lost: { photos: 0, other: 0 } });
      assert.deepEqual(get("evolve_meals_u1").map((m) => [m.name, m.kcal, m.uses]), [["oats", 420, 9], ["Rice", 600, 2], ["Eggs", 200, 0]]);
      assert.deepEqual(get("evolve_food_items_u1")[today].map((x) => x.id), ["f1", "f9"]); assert.equal(get("evolve_food_items_u1")["2026-12-01"].length, 1);
      assert.equal(get("evolve_kcal_lock_u1").kcal, 2100); assert.deepEqual(get("evolve_train_u1"), session); assert.equal(get("evolve_myex_u1")[0].photo, "data:x");
      assert.equal(localStorage.getItem("evolve_week_seen_u1"), "w51"); assert.equal(localStorage.getItem("evolve_plan_choice"), "no"); assert.equal(localStorage.getItem("evolve_token"), "new");
      assert.equal(pics.size, 2);
    }
    for (const p of photos) { const q = pics.get(p.date + p.angle); assert.equal(q.at, p.at); assert.deepEqual(new Uint8Array(await q.blob.arrayBuffer()), new Uint8Array(await p.blob.arrayBuffer())); }
    // "the day's total" set later replaces what the file has for that day; a later calorie change and logged sets stay
    set("evolve_food_items_u1", { [today]: [{ id: "f10", kcal: 1500, kind: "set", at: 20 }] }); const later = { kcal: 1990, goalKey: "g", since: "2099-01-01" }, mine = { date: today, done: { b: [{ kg: 5 }] } };
    set("evolve_kcal_lock_u1", later); set("evolve_train_u1", mine);
    await bringBack(readCopy(text, "u1").copy, "u1", io);
    assert.deepEqual(get("evolve_food_items_u1")[today].map((x) => x.id), ["f10"]); assert.deepEqual(get("evolve_kcal_lock_u1"), later); assert.deepEqual(get("evolve_train_u1"), mine);
    // no room: counted, so the old icon isn't deleted
    globalThis.localStorage = phone(); localStorage.setItem = () => { throw new Error("full"); };
    const full = await bringBack(readCopy(text, "u1").copy, "u1", { list: async () => [], put: async () => { throw new Error("full"); } });
    assert.equal(full.lost.photos, 2); assert.ok(full.lost.other >= 4); assert.equal(full.count.photos, 0);
    assert.ok(old.m.get("evolve_meals_u1"));
  } finally { globalThis.localStorage = was; }
});

await Promise.all(pending);
console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
