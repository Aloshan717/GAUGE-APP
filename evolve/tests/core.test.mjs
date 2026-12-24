// Core logic tests carried over from Gauge.
import assert from "node:assert/strict";
import { countsFrom, countOnce, dayReadings,
  coerceNumber, normalizeDate, extractJSON, parseScanResponse,
  mergeWeightSeries, chartLabels, computePace, analyseMetric, calcCalories,
  averageDailyBurn, weekSummary,
  tokenExpiry, tokenNeedsRefresh, isJwtError, isFatalRefreshFailure,
  EMPTY_DATA, mergeLoadedData, parseCachedData,
  SESSION_MUSCLES, WORKOUT_MUSCLES, workoutMuscleTabs,
  proteinRange, directionFor, goalStartDate, baselineAt, startReading, newestGoal, goalsToDelete, movedFrom, bornAt, savedSince, startsEmpty, newGoalTime, goalTime, lastSaved, composition,
  weightTrend, coachAnalysis, averageDayBurn, RATE_BANDS, SOURCES,
  parseScanReading, musclePercent, scanHttpError, fitWithin,
  ewmaTrend, filterRange, weightDirection, weekStrip,
  exerciseNames, exerciseHistory, personalBestIds, greeting, dailyVolume, scanMuscleKg, withMuscleKg, goalMuscleKg, goalTracks, pickMuscleReading, muscleKind,
} from "../src/lib/core.js";

let passed = 0, failed = 0;
const test = (name, fn) => {
  try { fn(); passed++; }
  catch (e) { failed++; console.error(`✗ ${name}\n   ${e.message}`); }
};

// helper: build an unsigned JWT with a given payload (base64url, no padding)
const b64url = (obj) => Buffer.from(JSON.stringify(obj)).toString("base64")
  .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const jwt = (payload) => `${b64url({ alg: "HS256", typ: "JWT" })}.${b64url(payload)}.sig`;

const DAY = 86400000;
const NOW = Date.UTC(2026, 8, 26, 12, 0, 0);

// ─── existing behaviour (regression) ─────────────────────────────────────────
test("coerceNumber strips units", () => {
  assert.equal(coerceNumber("88.45 kg"), 88.45);
  assert.equal(coerceNumber("21,5%"), 21.5);
  assert.equal(coerceNumber({ value: "40" }), 40);
  assert.equal(coerceNumber("n/a"), null);
  assert.equal(coerceNumber(null), null);
  assert.equal(coerceNumber(true), null);
});

test("normalizeDate handles common formats", () => {
  assert.equal(normalizeDate("2026-03-04"), "2026-03-04");
  assert.equal(normalizeDate("04/03/2026"), "2026-03-04");
  assert.equal(normalizeDate("2026/03/04"), "2026-03-04");
  assert.equal(normalizeDate("garbage"), null);
});

test("extractJSON finds JSON inside prose and fences", () => {
  assert.deepEqual(extractJSON('```json\n{"a":1}\n```'), { a: 1 });
  assert.deepEqual(extractJSON('Here you go: {"a":{"b":2}} thanks'), { a: { b: 2 } });
  assert.equal(extractJSON("no json"), null);
});

test("parseScanResponse tolerates camelCase + units", () => {
  const r = parseScanResponse({ content: [{ text: '{"bodyWeight":"88.4 kg","bodyFat":"22%","skeletalMuscleMass":"40.1"}' }] }, "2026-01-01");
  assert.equal(r.ok, true);
  assert.equal(r.data.weight, 88.4);
  assert.equal(r.data.body_fat, 22);
  assert.equal(r.data.muscle_mass, 40.1);
  assert.equal(r.data.date, "2026-01-01");
  assert.equal(parseScanResponse({ error: "boom" }).ok, false);
  assert.equal(parseScanResponse({ content: [{ text: '{"weight":null}' }] }).ok, false);
});

test("mergeWeightSeries prefers manual on same date and sorts", () => {
  const s = mergeWeightSeries(
    [{ id: 1, date: "2026-01-03", weight: 90 }],
    [{ date: "2026-01-03", weight: 91 }, { date: "2026-01-01", weight: "92 kg" }],
  );
  assert.deepEqual(s.map((x) => [x.date, x.weight, x.source]), [
    ["2026-01-01", 92, "scan"], ["2026-01-03", 90, "manual"],
  ]);
});

test("chartLabels: day labels for short spans, months for long", () => {
  const a = Date.UTC(2026, 0, 1), b = a + 10 * DAY;
  const short = chartLabels(a, b, [a, a + 5 * DAY, b]);
  assert.ok(short.length >= 2 && /\d+ JAN/.test(short[0].text));
  const long = chartLabels(a, a + 200 * DAY, [a]);
  assert.ok(long.every((l) => /^[A-Z]{3}$/.test(l.text)));
  assert.deepEqual(chartLabels(b, a), []);
});

test("computePace: reached / just started / on track", () => {
  assert.equal(computePace({ curr: 80, start: 90, target: 80, startDate: "2026-01-01", targetDate: "2026-12-01", goodDirection: -1, now: NOW }).status, "Target reached");
  assert.equal(computePace({ curr: 89, start: 90, target: 80, startDate: "2026-09-20", targetDate: "2026-12-01", goodDirection: -1, now: NOW }).status, "Just started");
  const p = computePace({ curr: 83, start: 90, target: 80, startDate: "2026-07-01", targetDate: "2026-11-15", goodDirection: -1, now: NOW });
  assert.equal(p.status, "On track");
  assert.equal(computePace({ curr: null, target: 1, targetDate: "2026-12-01" }), null);
});

test("analyseMetric describes direction", () => {
  const a = analyseMetric({ label: "Body fat", curr: 20, prev: 21, first: 24, target: 18, targetDate: "2026-12-26", goodDirection: -1, unit: "%", now: NOW });
  assert.match(a.lines[0], /right way/);
  assert.equal(a.delta, -1);
});

test("calcCalories: recomp uses 250 deficit and protein in the 1.6–2.2 g/kg range", () => {
  const c = calcCalories({ weight: 90, height: 180, age: 40, gender: "male", activity: "moderate", goalDirection: "recomp" });
  assert.equal(c.adjustment, -250);
  assert.equal(c.protein, 171); // midpoint of 144–198 g
  assert.deepEqual([c.proteinRange.low, c.proteinRange.high], [144, 198]);
  assert.equal(calcCalories({ weight: 90 }), null);
});

test("sessions: averageDailyBurn + weekSummary", () => {
  const sessions = [
    { date: new Date(NOW - 1 * DAY).toISOString(), kcal: 700, duration_min: 60 },
    { date: new Date(NOW - 3 * DAY).toISOString(), kcal: "700 kcal", duration_min: 30 },
    { date: new Date(NOW - 30 * DAY).toISOString(), kcal: 999 },
  ];
  assert.equal(averageDailyBurn(sessions, 14, NOW), 100);
  assert.deepEqual(weekSummary(sessions, NOW), { count: 2, minutes: 90, kcal: 1400, dayBurnAvg: null });
});

// ─── NEW: session never silently dies ────────────────────────────────────────
test("tokenExpiry decodes base64url payloads (incl. - and _)", () => {
  const exp = Math.floor(NOW / 1000) + 3600;
  // a payload that encodes to base64 containing + and / (→ - and _ in base64url)
  const tok = jwt({ exp, sub: "???>>>~~~", email: "a?b>c@x.io" });
  assert.ok(/[-_]/.test(tok.split(".")[1]), "fixture should contain base64url chars");
  assert.equal(tokenExpiry(tok), exp * 1000);
  assert.equal(tokenExpiry("not.a.jwt"), null);
  assert.equal(tokenExpiry(null), null);
  assert.equal(tokenExpiry(jwt({ sub: "x" })), null);
});

test("tokenNeedsRefresh: fresh vs near-expiry vs unknown", () => {
  const exp = (s) => jwt({ exp: Math.floor(NOW / 1000) + s });
  assert.equal(tokenNeedsRefresh(exp(3600), NOW), false);
  assert.equal(tokenNeedsRefresh(exp(60), NOW), true);      // within 2-minute margin
  assert.equal(tokenNeedsRefresh(exp(-10), NOW), true);     // already expired
  assert.equal(tokenNeedsRefresh("garbage", NOW), true);
  assert.equal(tokenNeedsRefresh(exp(60), NOW, 0), false);  // margin 0 → still valid
});

test("isJwtError recognises PostgREST and GoTrue JWT failures only", () => {
  assert.equal(isJwtError(401, { code: "PGRST303", message: "JWT expired" }), true);
  assert.equal(isJwtError(401, { message: "JWT issued at future" }), true);
  assert.equal(isJwtError(403, { code: 403, error_code: "bad_jwt", msg: "invalid JWT: token is expired" }), true);
  assert.equal(isJwtError(400, { code: "42703", message: "column goals.date does not exist" }), false);
  assert.equal(isJwtError(409, { code: "23505", message: "duplicate key value" }), false);
});

test("isFatalRefreshFailure: only a rejected refresh token ends the session", () => {
  // temporary — keep the user signed in
  assert.equal(isFatalRefreshFailure(null, null), false);            // offline
  assert.equal(isFatalRefreshFailure(500, {}), false);
  assert.equal(isFatalRefreshFailure(503, { message: "project paused" }), false);
  assert.equal(isFatalRefreshFailure(540, {}), false);
  assert.equal(isFatalRefreshFailure(429, { msg: "rate limited" }), false);
  assert.equal(isFatalRefreshFailure(403, { message: "forbidden by WAF" }), false);
  // real end of session
  assert.equal(isFatalRefreshFailure(400, { code: 400, error_code: "refresh_token_not_found", msg: "Invalid Refresh Token: Refresh Token Not Found" }), true);
  assert.equal(isFatalRefreshFailure(400, { error: "invalid_grant", error_description: "Invalid Refresh Token: Already Used" }), true);
  assert.equal(isFatalRefreshFailure(403, { error_code: "session_not_found" }), true);
});

test("mergeLoadedData: failed tables keep what was on screen", () => {
  const prev = { ...EMPTY_DATA, weights: [{ id: 1 }], sessions: [{ id: 9 }], goal: { id: "g1" } };
  const next = mergeLoadedData(prev, {
    weights: { message: "JWT expired" },          // failed
    inbody: [{ id: 2 }],                          // ok
    measurements: [], logs: [],
    sessions: { network: true },                  // failed
    goals: { message: "timeout" },                // failed
  });
  assert.deepEqual(next.weights, [{ id: 1 }]);
  assert.deepEqual(next.sessions, [{ id: 9 }]);
  assert.deepEqual(next.inbody, [{ id: 2 }]);
  assert.deepEqual(next.goal, { id: "g1" });
});

test("mergeLoadedData: successful empty results do replace (real deletions show)", () => {
  const prev = { ...EMPTY_DATA, weights: [{ id: 1 }], goal: { id: "g1" } };
  const next = mergeLoadedData(prev, { weights: [], goals: [] });
  assert.deepEqual(next.weights, []);
  assert.equal(next.goal, null);
  assert.equal(mergeLoadedData(prev, { goals: [{ id: "g2" }, { id: "g1" }] }).goal.id, "g2");
});

test("mergeLoadedData: total failure changes nothing", () => {
  const prev = { weights: [{ id: 1 }], inbody: [{ id: 2 }], measurements: [{ id: 3 }], logs: [{ id: 4 }], sessions: [{ id: 5 }], goal: { id: 6 } };
  const fail = { network: true, message: "No connection" };
  const next = mergeLoadedData(prev, { weights: fail, inbody: fail, measurements: fail, logs: fail, sessions: fail, goals: fail });
  assert.deepEqual(next, prev);
});

test("parseCachedData: round-trips and survives corruption", () => {
  const data = { weights: [{ id: 1, weight: 88 }], inbody: [], measurements: [], logs: [], sessions: [{ id: 3 }], goal: { id: "g" } };
  assert.deepEqual(parseCachedData(JSON.stringify(data)), data);
  assert.equal(parseCachedData("{broken"), null);
  assert.equal(parseCachedData(null), null);
  assert.deepEqual(parseCachedData(JSON.stringify({ weights: "nope" })), { ...EMPTY_DATA });
});

// ─── NEW: Biceps / Triceps ───────────────────────────────────────────────────
test("session muscle list has Biceps + Triceps and no Arms", () => {
  assert.ok(SESSION_MUSCLES.includes("Biceps"));
  assert.ok(SESSION_MUSCLES.includes("Triceps"));
  assert.ok(!SESSION_MUSCLES.includes("Arms"));
  assert.ok(SESSION_MUSCLES.includes("Cardio"));
  assert.equal(new Set(SESSION_MUSCLES).size, SESSION_MUSCLES.length);
});

test("workout tabs: Biceps/Triceps; legacy Arms only while old sets exist", () => {
  assert.deepEqual(workoutMuscleTabs([]), WORKOUT_MUSCLES);
  assert.ok(!workoutMuscleTabs([{ muscle_group: "Chest" }]).includes("Arms"));
  const withLegacy = workoutMuscleTabs([{ muscle_group: "Arms" }]);
  assert.equal(withLegacy[withLegacy.length - 1], "Arms");
  assert.ok(withLegacy.includes("Biceps") && withLegacy.includes("Triceps"));
  assert.ok(!WORKOUT_MUSCLES.includes("Arms"));
  // Traps sets from Evolve get their own tab, right after Shoulders — only once there are some.
  const withTraps = workoutMuscleTabs([{ muscle_group: "Traps" }, { muscle_group: "Arms" }]);
  assert.equal(withTraps[withTraps.indexOf("Shoulders") + 1], "Traps");
  assert.equal(withTraps[withTraps.length - 1], "Arms");
  assert.ok(!workoutMuscleTabs([{ muscle_group: "Shoulders" }]).includes("Traps"));
});

// ─── NEW: goal start date + baseline (pace fix) ──────────────────────────────
const iso = (ms) => new Date(ms).toISOString().slice(0, 10);
const daysAgo = (n) => iso(NOW - n * DAY);
// weigh-ins every `every` days from `fromDaysAgo` to today, changing `perWeek` kg/week
const series = (fromDaysAgo, startW, perWeek, every = 2) => {
  const out = [];
  for (let d = fromDaysAgo; d >= 0; d -= every) {
    out.push({ date: daysAgo(d), weight: +(startW + perWeek * ((fromDaysAgo - d) / 7)).toFixed(2) });
  }
  return out;
};

test("goalStartDate: start_date, else created_at, else null", () => {
  assert.equal(goalStartDate({ start_date: "2026-09-01", created_at: "2026-08-01T10:00:00Z" }), "2026-09-01");
  assert.equal(goalStartDate({ created_at: "2026-08-15T22:10:00+00:00" }), "2026-08-15");
  assert.equal(goalStartDate({}), null);
  assert.equal(goalStartDate(null), null);
});

test("baselineAt: reading closest to the goal start, not the first ever", () => {
  const s = [
    { date: "2026-05-01", weight: 95 }, // months before the goal — must NOT be the baseline
    { date: "2026-08-28", weight: 90 },
    { date: "2026-09-04", weight: 89.4 },
  ];
  assert.deepEqual(baselineAt(s, "weight", "2026-08-30"), { date: "2026-08-28", value: 90 });
  assert.deepEqual(baselineAt(s, "weight", "2026-09-03"), { date: "2026-09-04", value: 89.4 });
  assert.deepEqual(baselineAt(s, "weight", null), { date: "2026-05-01", value: 95 });
  assert.equal(baselineAt([], "weight", "2026-09-01"), null);
  // tie → earlier reading
  assert.equal(baselineAt([{ date: "2026-09-01", weight: 1 }, { date: "2026-09-05", weight: 2 }], "weight", "2026-09-03").value, 1);
});

test("pace uses the goal's clock: old history no longer inflates elapsed time", () => {
  // Goal set 10 days ago with a 60-day window; old readings from months ago exist.
  const start = daysAgo(10), end = iso(NOW + 50 * DAY);
  const p = computePace({ curr: 89, start: 90, target: 85, startDate: start, targetDate: end, goodDirection: -1, now: NOW });
  assert.equal(p.status, "Just started"); // 10 days in — not "Behind"
  assert.ok(p.elapsed > 15 && p.elapsed < 20, `elapsed ${p.elapsed}`); // ~10 of 60 days
});

// ─── NEW: InBody-driven coach ────────────────────────────────────────────────
test("composition: fat, fat-free and muscle in kg", () => {
  assert.deepEqual(composition({ date: "2026-09-01", weight: 90, body_fat: 25, muscle_mass: 40 }),
    { date: "2026-09-01", weight: 90, bf: 25, smmPct: 40, fm: 22.5, ffm: 67.5, smmKg: 36, muscleKind: "skeletal" });
  assert.equal(composition({ date: "2026-09-01" }), null);
});

test("weightTrend: regression over recent weigh-ins; needs 3+ points over 10+ days", () => {
  const t = weightTrend(series(28, 92, -0.9), NOW);
  assert.ok(Math.abs(t.kgPerWeek + 0.9) < 0.05, `got ${t.kgPerWeek}`);
  assert.equal(weightTrend(series(6, 92, -0.9), NOW), null); // span < 10 days
  assert.equal(weightTrend([{ date: daysAgo(20), weight: 90 }, { date: daysAgo(0), weight: 89 }], NOW), null);
});

test("proteinRange follows the sources", () => {
  assert.deepEqual(proteinRange("cut", 90, 67.5), { low: 155, high: 209, basis: "2.3–3.1 g/kg fat-free mass", source: "helms2014" });
  assert.deepEqual([proteinRange("build", 90).low, proteinRange("build", 90).high], [144, 198]);
  assert.equal(proteinRange("build", 90).source, "iraki2019");
  assert.equal(directionFor("cut"), "lose");
  assert.equal(directionFor("build"), "gain");
});

const scan = (dAgo, weight, body_fat, muscle_mass) => ({ date: daysAgo(dAgo), weight, body_fat, muscle_mass });

test("coach · cut losing too slowly → eat less", () => {
  const weights = series(28, 90.8, -0.2);
  const r = coachAnalysis({ goalType: "cut", scans: [scan(28, 90.8, 25, 40), scan(0, 90, 24.8, 40.3)], weights, now: NOW });
  assert.ok(r.kcalAdjust < 0 && r.kcalAdjust >= -300, `kcal ${r.kcalAdjust}`);
  assert.ok(r.actions.some((a) => a.kind === "calories" && /less/.test(a.text)));
  assert.equal(r.status, "warn");
  assert.ok(r.sourcesUsed.includes("helms2014"));
});

test("coach · cut inside 0.5–1%/wk → no calorie change", () => {
  const weights = series(28, 92.8, -0.7);
  const r = coachAnalysis({ goalType: "cut", scans: [scan(28, 92.8, 25, 40), scan(0, 90, 23.6, 41.1)], weights, now: NOW });
  assert.equal(r.kcalAdjust, 0);
  assert.ok(r.findings.some((f) => f.tone === "ok"));
});

test("coach · cut too fast → add calories", () => {
  const weights = series(28, 94.8, -1.2);
  const r = coachAnalysis({ goalType: "cut", scans: [scan(0, 90, 24, 40)], weights, now: NOW });
  assert.equal(r.kcalAdjust, 150);
});

test("coach · cut target date too aggressive → suggests a realistic date", () => {
  const weights = series(28, 91, -0.7);
  const goal = { goal_type: "cut", target_weight: 80, target_date: iso(NOW + 21 * DAY) };
  const r = coachAnalysis({ goal, scans: [scan(0, 90, 24, 40)], weights, now: NOW });
  assert.ok(r.actions.some((a) => a.kind === "goal"));
});

test("coach · cut with muscle loss beyond noise → protein to the top of range", () => {
  const weights = series(28, 92.8, -0.7);
  // 40% of 92.8 = 37.12 kg → 39% of 90 = 35.1 kg : −2 kg muscle
  const r = coachAnalysis({ goalType: "cut", scans: [scan(28, 92.8, 25, 40), scan(0, 90, 24.5, 39)], weights, now: NOW });
  assert.equal(r.status, "bad");
  assert.ok(r.actions.some((a) => a.kind === "protein" && /top/.test(a.text)));
  assert.ok(r.actions.some((a) => a.kind === "training"));
  assert.ok(r.kcalAdjust > 0);
});

test("coach · build not gaining + muscle flat 35 days → more protein and calories", () => {
  const weights = series(35, 80, 0, 3);
  const r = coachAnalysis({ goalType: "build", scans: [scan(35, 80, 15, 45), scan(0, 80, 15, 45.1)], weights, now: NOW });
  assert.ok(r.kcalAdjust > 0);
  assert.ok(r.actions.some((a) => a.kind === "protein" && /1\.6–2\.2/.test(a.text)));
  assert.ok(r.findings.some((f) => /hasn't moved/.test(f.text)));
});

test("coach · build gaining too fast → trim", () => {
  const weights = series(28, 78, 0.8);
  const r = coachAnalysis({ goalType: "build", scans: [scan(0, 81.2, 16, 44)], weights, now: NOW });
  assert.ok(r.kcalAdjust < 0);
});

test("coach · recomposition working → keep going", () => {
  const weights = series(35, 85, 0);
  // fat 85*0.22=18.7 → 85*0.20=17.0 (−1.7 kg); muscle 85*0.42=35.7 → 85*0.43=36.55 (+0.85 kg)
  const r = coachAnalysis({ goalType: "recomp", scans: [scan(35, 85, 22, 42), scan(0, 85, 20, 43)], weights, now: NOW });
  assert.equal(r.kcalAdjust, 0);
  assert.ok(r.findings.some((f) => /recomposition is working/.test(f.text)));
});

test("coach · no goal type / no scans / scans too close", () => {
  assert.equal(coachAnalysis({ scans: [scan(0, 90, 24, 40)], weights: [], now: NOW }).status, "no-goal");
  assert.equal(coachAnalysis({ goalType: "cut", scans: [], weights: [], now: NOW }).status, "no-data");
  const r = coachAnalysis({ goalType: "cut", scans: [scan(5, 90.5, 24, 40), scan(0, 90, 24, 40)], weights: [], now: NOW });
  assert.equal(r.prev, null);
  assert.ok(r.findings.some((f) => /2 weeks apart/.test(f.text)));
});

test("coach bands match the cited ranges", () => {
  assert.deepEqual([RATE_BANDS.cut.min, RATE_BANDS.cut.max], [-1.0, -0.5]);
  assert.deepEqual([RATE_BANDS.build.min, RATE_BANDS.build.max], [0.25, 0.5]);
  assert.ok(SOURCES.helms2014 && SOURCES.iraki2019 && SOURCES.morton2018);
});

test("coach · cut too slow AND losing muscle → hold calories, fix protein/training first", () => {
  const weights = series(28, 92, -0.2);
  const r = coachAnalysis({ goalType: "cut", scans: [scan(28, 92, 25, 40), scan(0, 91.2, 24.8, 39.2)], weights, now: NOW });
  assert.equal(r.kcalAdjust, 0);
  const cal = r.actions.filter((a) => a.kind === "calories");
  assert.equal(cal.length, 1);
  assert.match(cal[0].text, /Hold calories/);
});

test("coach · never gives two calorie instructions", () => {
  const cases = [
    ["cut", series(28, 92, -0.2), [scan(28, 92, 25, 40), scan(0, 91.2, 24.8, 39.2)]],
    ["build", series(28, 78, 0.8), [scan(35, 78, 15, 45), scan(0, 81.2, 18, 44)]],
    ["recomp", series(35, 84, 0.5), [scan(35, 84, 22, 42), scan(0, 86.5, 23.5, 40.5)]],
    ["recomp", series(35, 88, -1.0), [scan(35, 88, 22, 42), scan(0, 83, 21, 41)]],
  ];
  for (const [goalType, weights, scans] of cases) {
    const r = coachAnalysis({ goalType, scans, weights, now: NOW });
    assert.equal(r.actions.filter((a) => a.kind === "calories").length, 1, goalType);
  }
});

// ─── NEW: whole-day burn ─────────────────────────────────────────────────────
test("averageDayBurn: one value per day, recent only, ignores empty", () => {
  const s = [
    { date: daysAgo(1), day_kcal: 2800 },
    { date: daysAgo(1), day_kcal: 2900 }, // same day → latest wins
    { date: daysAgo(3), day_kcal: "2500 kcal" },
    { date: daysAgo(4), day_kcal: 0 },
    { date: daysAgo(4), kcal: 600 }, // old per-session field is not a day total
    { date: daysAgo(30), day_kcal: 4000 }, // outside window
  ];
  assert.deepEqual(averageDayBurn(s, 14, NOW), { avg: 2700, days: 2 });
  assert.equal(averageDayBurn([], 14, NOW), null);
});

test("calcCalories: InBody fat-free mass → Katch–McArdle, no age/height needed", () => {
  const c = calcCalories({ weight: 90, ffm: 67.5, activity: "moderate", goalDirection: "lose" });
  assert.equal(c.bmr, Math.round(370 + 21.6 * 67.5));
  assert.match(c.bmrMethod, /Katch/);
  assert.equal(c.adjustment, -750); // 0.75%/wk of 90 kg ≈ 743 → 750
  assert.deepEqual([c.proteinRange.low, c.proteinRange.high], [155, 209]);
  const withBurn = calcCalories({ weight: 90, ffm: 67.5, activity: "moderate", dayBurn: 3000, goalDirection: "maintain" });
  assert.equal(withBurn.tdee, Math.round((370 + 21.6 * 67.5) * 1.55 * 0.6 + 3000 * 0.4));
  assert.equal(calcCalories({ weight: 90, activity: "moderate" }), null);
});

// ─── scan reading (api/scan → parseScanReading) ──────────────────────────────
const reading = (o) => ({
  is_body_composition_report: true, scan_date: "2026-10-10", weight_unit: "kg",
  weight: 84.2, percent_body_fat: 21.4, body_fat_mass: 18.0, skeletal_muscle_mass: 37.9, notes: "", ...o,
});

test("parseScanReading: SMM kg → muscle % of body weight", () => {
  const r = parseScanReading(reading(), "2026-01-01");
  assert.equal(r.ok, true);
  assert.deepEqual(r.data, { date: "2026-10-10", weight: 84.2, body_fat: 21.4, muscle_mass: 45, muscle_kg: 37.9 });
  assert.equal(r.smmKg, 37.9);
  assert.ok(r.notes.some((n) => /Muscle Mass 37.9 kg \(printed as "Skeletal Muscle Mass"\)/.test(n)));
});

test("parseScanReading: lb sheets are converted to kg", () => {
  const r = parseScanReading(reading({ weight_unit: "lb", weight: 185.6, skeletal_muscle_mass: 83.6, body_fat_mass: 39.7 }), "2026-01-01");
  assert.equal(r.data.weight, 84.2);
  assert.equal(r.data.muscle_mass, 45);
  assert.ok(r.notes.some((n) => /lb/.test(n)));
});

test("parseScanReading: PBF missing → from fat mass; date missing → fallback", () => {
  const r = parseScanReading(reading({ percent_body_fat: null, scan_date: null }), "2026-01-01");
  assert.equal(r.data.body_fat, 21.4); // 18.0 / 84.2
  assert.equal(r.data.date, "2026-01-01");
  assert.ok(r.notes.some((n) => /using today/.test(n)));
});

test("parseScanReading: InBody dotted dates, string numbers, misreads dropped", () => {
  const r = parseScanReading(reading({ scan_date: "2026.10.10", weight: "84.2", percent_body_fat: 214 }), "x");
  assert.equal(r.data.date, "2026-10-10");
  assert.equal(r.data.weight, 84.2);
  assert.equal(r.data.body_fat, 21.4); // 214 % ignored, rebuilt from fat mass
});

test("parseScanReading: not a scan / nothing readable / empty", () => {
  assert.equal(parseScanReading(reading({ is_body_composition_report: false }), "x").ok, false);
  assert.equal(parseScanReading(reading({ weight: null, percent_body_fat: null, body_fat_mass: null, skeletal_muscle_mass: null }), "x").ok, false);
  assert.equal(parseScanReading(null, "x").ok, false);
  const onlySmm = parseScanReading(reading({ weight: null, percent_body_fat: 20, body_fat_mass: null }), "x");
  assert.equal(onlySmm.data.muscle_mass, null);
  assert.equal(onlySmm.data.body_fat, 20);
});

test("musclePercent: kg needs a weight; % passes through", () => {
  assert.equal(musclePercent("37.9", "kg", "84.2"), 45);
  assert.equal(musclePercent("45", "%", ""), 45);
  assert.equal(musclePercent("37.9", "kg", ""), null);
  assert.equal(musclePercent("", "kg", "80"), null);
});

test("scanHttpError: JSON error first, then the HTTP status", () => {
  assert.equal(scanHttpError(500, { error: "ANTHROPIC_API_KEY is not set" }), "ANTHROPIC_API_KEY is not set");
  assert.match(scanHttpError(413, null), /too large/);
  assert.match(scanHttpError(504, null), /too long/);
  assert.match(scanHttpError(404, null), /isn't available/);
  assert.match(scanHttpError(null, null), /network/);
});

test("fitWithin: downscales the long side only, never upscales", () => {
  assert.deepEqual(fitWithin(4032, 3024, 2400), { width: 2400, height: 1800 });
  assert.deepEqual(fitWithin(3024, 4032, 2400), { width: 1800, height: 2400 });
  assert.deepEqual(fitWithin(1200, 900, 2400), { width: 1200, height: 900 });
  assert.deepEqual(fitWithin(0, 900, 2400), { width: 0, height: 0 });
});

// ─── redesign helpers ────────────────────────────────────────────────────────
test("ewmaTrend: smooths noise, respects gaps, keeps rows", () => {
  const t = ewmaTrend([
    { date: "2026-09-01", weight: 90 }, { date: "2026-09-02", weight: 91 },
    { date: "2026-09-12", weight: 88 },
  ]);
  assert.equal(t.length, 3);
  assert.equal(t[0].trend, 90);
  assert.equal(t[1].trend, 90.1);                 // 10% of the way
  assert.ok(t[2].trend < 89.5 && t[2].trend > 88); // 10-day gap moves it much further
});

test("filterRange: keeps the window, falls back to the latest point", () => {
  const s = [{ date: "2026-01-01" }, { date: "2026-09-20" }, { date: "2026-09-25" }];
  assert.equal(filterRange(s, "1M", NOW).length, 2);
  assert.equal(filterRange(s, "ALL", NOW).length, 3);
  assert.deepEqual(filterRange([{ date: "2025-01-01" }], "1M", NOW), [{ date: "2025-01-01" }]);
});

test("weightDirection: from target vs start, else goal type", () => {
  assert.equal(weightDirection({ target_weight: 80 }, 90), -1);
  assert.equal(weightDirection({ target_weight: 80 }, 72), 1);
  assert.equal(weightDirection({ goal_type: "build" }, null), 1);
  assert.equal(weightDirection(null, null), -1);
});

test("weekStrip: 7 days ending today, trained days marked", () => {
  const w = weekStrip([{ date: "2026-09-26" }, { date: "2026-09-21" }, { date: "2026-09-01" }], NOW);
  assert.equal(w.length, 7);
  assert.equal(w[6].date, "2026-09-26");
  assert.equal(w[6].today, true);
  assert.deepEqual(w.filter((d) => d.trained).map((d) => d.date), ["2026-09-21", "2026-09-26"]);
  assert.equal(w[6].label, "S"); // 26 Sep 2026 is a Saturday
});

test("exercise history: names by recency, last session, best set, PR ids", () => {
  const logs = [
    { id: 1, muscle_group: "Chest", exercise: "Bench press", weight_kg: 70, reps: 8, date: "2026-09-10" },
    { id: 2, muscle_group: "Chest", exercise: "bench press ", weight_kg: 75, reps: 5, date: "2026-09-17" },
    { id: 3, muscle_group: "Chest", exercise: "Bench press", weight_kg: 72.5, reps: 6, date: "2026-09-17" },
    { id: 4, muscle_group: "Chest", exercise: "Incline DB", weight_kg: 26, reps: 10, date: "2026-09-12" },
    { id: 5, muscle_group: "Back", exercise: "Row", weight_kg: 60, reps: 10, date: "2026-09-20" },
  ];
  assert.deepEqual(exerciseNames(logs, "Chest"), ["bench press", "Incline DB"]);
  const h = exerciseHistory(logs, "Bench Press");
  assert.equal(h.lastDate, "2026-09-17");
  assert.equal(h.last.length, 2);
  assert.deepEqual([h.best.weight_kg, h.best.reps], [75, 5]);
  assert.equal(exerciseHistory(logs, "Bench press", "2026-09-17").lastDate, "2026-09-10");
  assert.equal(exerciseHistory(logs, "Squat"), null);
  assert.deepEqual([...personalBestIds(logs)].sort(), [2, 4, 5]);
});

test("dailyVolume: one point per day, summed over sets, filtered by muscle", () => {
  const logs = [
    { muscle_group: "Chest", weight_kg: 70, reps: 8, date: "2026-09-10" },
    { muscle_group: "Chest", weight_kg: 72.5, reps: 6, date: "2026-09-10" },
    { muscle_group: "Back", weight_kg: 60, reps: 10, date: "2026-09-10" },
    { muscle_group: "Chest", weight_kg: 75, reps: 5, date: "2026-09-03" },
  ];
  assert.deepEqual(dailyVolume(logs, "Chest"), [{ date: "2026-09-03", volume: 375 }, { date: "2026-09-10", volume: 995 }]);
  assert.deepEqual(dailyVolume([], "Chest"), []);
});

test("Muscle Mass kg: stored kg first, else rebuilt from the old %", () => {
  assert.equal(scanMuscleKg({ smm_kg: 37.9, muscle_mass: 45, weight: 84.2 }), 37.9);
  assert.equal(scanMuscleKg({ muscle_mass: 45, weight: 84.2 }), 37.9);
  assert.equal(scanMuscleKg({ muscle_mass: 45, weight: null }), null);
  assert.deepEqual(withMuscleKg([{ muscle_mass: 50, weight: 80 }]).map((s) => s.muscle_kg), [40]);
  assert.equal(goalMuscleKg({ target_muscle_kg: 39 }, 80), 39);
  assert.equal(goalMuscleKg({ target_muscle: 45, target_weight: 82 }, 90), 36.9);
  assert.equal(goalMuscleKg({ target_muscle: 45 }, 84.2), 37.9);
  assert.equal(goalMuscleKg({ target_muscle: 45 }, null), null);
  // the coach uses the stored kg when there is one
  assert.equal(composition({ date: "2026-10-01", weight: 84.2, body_fat: 20, muscle_mass: 45, smm_kg: 38.4 }).smmKg, 38.4);
});

test("greeting by hour", () => {
  assert.equal(greeting(8), "Good morning");
  assert.equal(greeting(14), "Good afternoon");
  assert.equal(greeting(21), "Good evening");
});

// ─── Muscle Mass reading: labels other than "Skeletal Muscle Mass" ───────────
test("scan: muscle printed as 'Muscle Mass' (no SMM field) is read", () => {
  const r = parseScanReading(reading({ skeletal_muscle_mass: null, weight: 85.15, muscle_readings: [
    { label: "Soft Lean Mass", value: 63.9, unit: "kg" },
    { label: "Muscle Mass", value: 43.7, unit: "kg" },
  ] }), "x");
  assert.equal(r.data.muscle_kg, 43.7);
  assert.equal(r.data.muscle_mass, 51.3);
  assert.ok(r.notes.some((n) => /"Muscle Mass"/.test(n)));
});

test("scan: Arabic label, lb unit, and % only sheets", () => {
  const ar = parseScanReading(reading({ skeletal_muscle_mass: null, muscle_readings: [{ label: "كتلة العضلات الهيكلية", value: 37.9, unit: "kg" }] }), "x");
  assert.equal(ar.data.muscle_kg, 37.9);
  const lb = parseScanReading(reading({ weight_unit: "lb", weight: 185.6, body_fat_mass: 39.7, skeletal_muscle_mass: null, muscle_readings: [{ label: "SMM", value: 83.6, unit: "lb" }] }), "x");
  assert.equal(lb.data.muscle_kg, 37.9);
  const pct = parseScanReading(reading({ skeletal_muscle_mass: null, muscle_readings: [{ label: "Muscle %", value: 45, unit: "%" }] }), "x");
  assert.equal(pct.data.muscle_kg, 37.9);   // 45% of 84.2 kg
  assert.equal(pct.data.muscle_mass, 45);
});

test("scan: never takes lean / fat-free mass as muscle; says so when missing", () => {
  assert.equal(pickMuscleReading({ skeletal_muscle_mass: null, muscle_readings: [{ label: "Fat Free Mass", value: 66, unit: "kg" }, { label: "Lean Body Mass", value: 66, unit: "kg" }] }), null);
  const r = parseScanReading(reading({ skeletal_muscle_mass: null, muscle_readings: [] }), "x");
  assert.equal(r.ok, true);
  assert.equal(r.data.muscle_kg, null);
  assert.ok(r.notes.some((n) => /wasn't found/.test(n)));
  // A value printed as "Muscle Mass" wins over Skeletal Muscle Mass (it's what the user tracks)
  assert.equal(pickMuscleReading({ skeletal_muscle_mass: 37.9, muscle_readings: [{ label: "Muscle Mass", value: 60, unit: "kg" }] }).value, 60);
  assert.equal(pickMuscleReading({ muscle_mass: 64, skeletal_muscle_mass: 43.7, muscle_readings: [] }).value, 64);
  assert.equal(pickMuscleReading({ skeletal_muscle_mass: 37.9, muscle_readings: [{ label: "Soft Lean Mass", value: 63, unit: "kg" }] }).value, 37.9);
});

test("scan: muscle kept on the confirm screen even if weight wasn't read", () => {
  const r = parseScanReading(reading({ weight: null, body_fat_mass: null }), "x");
  assert.equal(r.data.muscle_kg, 37.9);
  assert.equal(r.data.muscle_mass, null);
});

// ─── Goal progress ──────────────────────────────────────────────────────────
test("pace: early noise the wrong way is 'Just started', not 'Wrong direction'", () => {
  const p = computePace({ curr: 85.3, start: 85.15, target: 84, startDate: "2026-09-24", targetDate: "2026-12-03", goodDirection: -1, now: NOW });
  assert.equal(p.status, "Just started");
  const later = computePace({ curr: 86, start: 85, target: 82, startDate: "2026-08-01", targetDate: "2026-12-01", goodDirection: -1, now: NOW });
  assert.equal(later.status, "Wrong direction");
});

test("pace: judged at the reading's date, not today", () => {
  // 60-day goal; scan 15 days in shows 25% done; today is day 30.
  const start = "2026-08-27", end = "2026-10-26", scan = "2026-09-11";
  const asToday = computePace({ curr: 89, start: 90, target: 86, startDate: start, targetDate: end, goodDirection: -1, now: NOW });
  const asScan = computePace({ curr: 89, start: 90, target: 86, startDate: start, targetDate: end, goodDirection: -1, now: NOW, currDate: scan });
  assert.equal(asToday.status, "Behind");           // 25% vs 50% of the time
  assert.equal(asScan.status, "On track");          // 25% vs 25% at the scan date
  assert.match(asScan.note, /as of your Sep 11 reading/);
  // last reading before the goal started → never "-3 days in"
  const old = computePace({ curr: 89, start: 89, target: 86, startDate: "2026-09-20", targetDate: "2026-12-01", goodDirection: -1, now: NOW, currDate: "2026-09-17" });
  assert.match(old.note, /^0 days in/);
});

test("analyseMetric: moving away from the target is 0%, not progress", () => {
  const a = analyseMetric({ label: "Body fat", curr: 23, prev: 22, first: 22, target: 18, goodDirection: -1, unit: "%", now: NOW });
  assert.equal(a.progress, 0);
  const b = analyseMetric({ label: "Body fat", curr: 20, prev: 21, first: 22, start: 21, target: 18, goodDirection: -1, unit: "%", now: NOW });
  assert.equal(Math.round(b.progress), 33);       // from the goal start (21), not the first scan (22)
});

test("goalTracks: one baseline for every screen (the user's case)", () => {
  const scans = [
    { date: "2026-08-01", weight: 87.0, body_fat: 22.4, muscle_mass: 50.1 },
    { date: "2026-09-21", weight: 85.6, body_fat: 21.1, muscle_mass: 50.9 },
    { date: "2026-09-25", weight: 85.15, body_fat: 20.7, muscle_mass: 51.3 },
  ];
  const goal = { goal_type: "cut", start_date: "2026-09-24", target_date: "2026-12-03", target_weight: 84, target_body_fat: 18.5, target_muscle: 52.5 };
  const t = goalTracks({ goal, weights: [], scans, now: NOW });
  // Baseline = where things stood when the goal began (Sep 21), not Aug 1
  assert.equal(t.bodyFat.start, 21.1);
  assert.equal(Math.round(t.bodyFat.pace.progress), 15);
  assert.equal(t.bodyFat.pace.status, "Just started");
  // Saved after the Sep 25 scan: that one is the closest to its start date.
  const after = goalTracks({ goal: { ...goal, created_at: "2026-09-26T08:00:00Z" }, weights: [], scans, now: NOW });
  assert.equal(after.bodyFat.start, 20.7); assert.equal(after.bodyFat.pace.progress, 0);
  // Muscle Mass in kg, target from 52.5% of the 84 kg target weight
  assert.equal(t.muscle.curr, 43.7);
  assert.equal(t.muscle.target, 44.1);
  assert.equal(t.muscle.direction, 1);
  assert.equal(t.weight.direction, -1);
  // pace clock starts with the goal, or at its first reading if that came later
  assert.equal(t.weight.startDate, "2026-09-24"); assert.equal(after.weight.startDate, "2026-09-25");
  // no goal → no pace, values still there
  const none = goalTracks({ goal: null, weights: [], scans, now: NOW });
  assert.equal(none.muscle.pace, null);
  assert.equal(none.bodyFat.curr, 20.7);
});

// ─── "Muscle Mass" (≈75% of weight) vs Skeletal Muscle Mass (≈45%) ──────────
test("scan: a 64 kg 'Muscle Mass' at 85 kg is read, not dropped as a misread", () => {
  const r = parseScanReading(reading({ weight: 85.2, percent_body_fat: 20.4, skeletal_muscle_mass: 43.9, muscle_mass: 64.1, muscle_readings: [] }), "x");
  assert.equal(r.data.muscle_kg, 64.1);
  assert.equal(r.data.muscle_mass, 75.2);
  assert.ok(r.notes.some((n) => /printed as "Muscle Mass"/.test(n)));
  assert.equal(parseScanReading(reading({ weight: 85, skeletal_muscle_mass: 90, muscle_readings: [] }), "x").data.muscle_kg, null); // > body weight
});

test("muscleKind: tells total Muscle Mass from Skeletal Muscle Mass", () => {
  assert.equal(muscleKind({ weight: 85.15, body_fat: 20.7, muscle_mass: 51.3 }), "skeletal");   // 43.7 kg
  assert.equal(muscleKind({ weight: 85.15, body_fat: 20.7, smm_kg: 64 }), "total");
  assert.equal(muscleKind({ weight: 110, body_fat: 38, smm_kg: 64 }), "total");                  // high fat: still total
  assert.equal(muscleKind({ weight: 80, smm_kg: 36 }), "skeletal");                              // no body fat → weight ratio
  assert.equal(muscleKind({ weight: 80 }), null);
});

test("goalTracks: a new goal leaves out everything from before its start", () => {
  const scans = [
    { date: "2026-10-05", weight: 85.2, body_fat: 20.7, muscle_kg: 64 }, { date: "2026-11-20", weight: 84.4, body_fat: 20.1, muscle_kg: 63.6 },
    { date: "2026-12-18", weight: 83.8, body_fat: 19.9, muscle_kg: 63.7 },
  ].map((s) => ({ ...s, smm_kg: s.muscle_kg }));
  const weights = [{ date: "2026-12-10", weight: 84 }, { date: "2026-12-21", weight: 83.7 }];
  const goal = { start_date: "2026-12-22", created_at: "2026-12-22T08:00:00Z", target_date: "2027-03-20", target_weight: 82.4, target_body_fat: 18 };
  const now = new Date("2026-12-22T12:00:00Z").getTime();
  const t = goalTracks({ goal, weights, scans, now });
  assert.equal(t.weight.start, 83.7); assert.equal(t.bodyFat.start, 19.9);
  assert.equal(t.weight.points.length, 1); assert.equal(t.weight.prev, null); assert.equal(t.weight.pace.progress, 0); assert.equal(t.weight.pace.status, "Just started");
  assert.equal(t.weight.history.length, 5);   // the report still sees every reading
  // A scan a few days later is progress, not a new starting point.
  const later = goalTracks({ goal, weights, scans: [...scans, { date: "2027-01-04", weight: 83, body_fat: 19.4, smm_kg: 63.8 }], now: new Date("2027-01-04T12:00:00Z").getTime() });
  assert.equal(later.bodyFat.start, 19.9); assert.equal(later.bodyFat.prev, 19.9); assert.ok(later.bodyFat.pace.progress > 20);
  // An earlier start date brings its own readings back.
  const back = goalTracks({ goal: { ...goal, start_date: "2026-11-20" }, weights, scans, now });
  assert.equal(back.bodyFat.start, 20.1); assert.equal(back.bodyFat.points.length, 2);
});
test("newestGoal: the goal saved last is the one in use, whatever order the rows come in", () => {
  const old = { id: 1, start_date: "2026-10-29", created_at: "2026-10-29T08:00:00.5+00:00" };
  const now = { id: 2, start_date: "2026-11-25", created_at: "2026-11-25T18:06:00+00:00" };
  assert.equal(newestGoal([old, now]).id, 2); assert.equal(newestGoal([now, old]).id, 2);
  // A new goal that starts in the past is still the newest one.
  assert.equal(newestGoal([old, { ...now, start_date: "2026-10-01" }]).id, 2);
  // Rows without a save time go by their start date.
  const bare = ({ created_at, ...g }) => ({ ...g, created_at: null });
  assert.equal(newestGoal([bare(old), bare(now)]).id, 2); assert.equal(newestGoal([bare(old), now]).id, 2); assert.equal(newestGoal([old, bare(now)]).id, 2);
  assert.equal(newestGoal([]), null); assert.equal(newestGoal(null), null);
});
test("new goal: the ones before it are deleted, and only once it is on the server", () => {
  const g = (id, created_at, more = {}) => ({ id, created_at, start_date: created_at.slice(0, 10), target_weight: 82.4, target_date: "2027-03-10", ...more });
  const rows = [g(1, "2026-10-29T10:00:00Z", { target_weight: 80 }), g(2, "2026-12-22T18:00:00Z"), g(3, "2026-12-23T18:00:00Z", { target_weight: 81 })];
  assert.deepEqual(goalsToDelete(rows, 3), [1, 2]); assert.deepEqual(goalsToDelete(rows, "3"), [1, 2]);
  assert.equal(goalsToDelete(rows.slice(0, 2), 3), null); assert.equal(goalsToDelete(rows, null), null); assert.equal(goalsToDelete(null, 3), null);
  // edited before the old ones could be deleted: the edit stays, and so does the new goal it changes (it says since when readings count)
  assert.deepEqual(goalsToDelete([...rows, g(4, "2026-12-24T18:00:00Z", { target_weight: 81.5 })], 3), [1, 2]);
  assert.deepEqual(goalsToDelete([rows[2]], 3), []);
});
test("a new goal starts empty: only what is saved with it or after it counts, whatever its start date", () => {
  const scan = (id, date, weight, body_fat, smm_kg, created_at) => ({ id, date, weight, body_fat, smm_kg, created_at });
  // The user's account on 23 Dec: a new goal from 14 Dec, saved at 14:48, after the scans of 20 and 23 Dec.
  const inbody = [scan(1, "2026-11-25", 83.7, 19.9, 63.7, "2026-11-25T17:00:00Z"), scan(2, "2026-12-23", 85.1, 20.7, 64.1, "2026-12-23T03:15:00Z"), scan(3, "2026-12-20", 84, 20.1, 63.8, "2026-12-23T03:30:00Z")];
  const weights = inbody.map((s) => ({ id: s.id, date: s.date, weight: s.weight, created_at: s.created_at }));
  const old = { id: 7, start_date: "2026-12-22", target_date: "2027-03-10", target_weight: 82.4, target_body_fat: 18, target_muscle_kg: 65, created_at: "2026-12-22T18:40:00+00:00" };
  const goal = { id: 8, start_date: "2026-12-14", target_date: "2027-03-12", target_weight: 82.6, target_body_fat: 18, target_muscle_kg: 64.8, created_at: "2026-12-23T14:48:05.123+00:00" };
  const see = (goals, g, more = [], kept) => { const born = bornAt(goals, g, kept), all = [...inbody, ...more]; return goalTracks({ goal: g, weights: savedSince([...weights, ...more], born), scans: savedSince(all, born), now: Date.parse("2026-12-23T15:00:00Z") }); };
  const dates = (t) => ["weight", "bodyFat", "muscle"].map((k) => t[k].points.map((p) => p.date.slice(5)).join("+"));
  // as 1.23.0 saved it, whether or not the database let the old one be deleted
  for (const goals of [[goal], [goal, old]]) { assert.deepEqual(dates(see(goals, goal)), ["", "", ""]); assert.equal(see(goals, goal).weight.curr, null); assert.equal(see(goals, goal).weight.target, 82.6); }
  // the goal it had before keeps its readings, and so does one that is only changed
  assert.deepEqual(dates(see([old], old)), ["12-20+12-23", "12-20+12-23", "12-20+12-23"]);
  const changed = { ...old, id: 9, target_weight: 82, created_at: "2026-12-23T14:50:00Z" };
  assert.equal(bornAt([old, changed], changed), null);
  // a change saved by this version is never taken for a new goal, whatever it changes
  const both = { ...old, id: 9, target_weight: 82, target_date: "2027-04-01", created_at: "2026-12-23T19:50:00.418+00:00" };
  assert.equal(bornAt([old, both], both), null); assert.equal(bornAt([both], both), null);
  // as it is saved now: the time says so, in every way the server may write it
  for (const at of ["2026-12-28T10:00:02.417Z", "2026-12-28T10:00:02.417+00:00", "2026-12-28T10:00:02.417000+00:00"]) assert.ok(startsEmpty({ created_at: at }), at);
  for (const at of ["2026-12-28T10:00:02.4171+00:00", "2026-12-28T10:00:02.41+00:00", "2026-12-28T10:04:17+00:00", null]) assert.ok(!startsEmpty({ created_at: at }), String(at));
  const neu = { ...goal, id: 10, start_date: "2026-12-14", created_at: "2026-12-28T10:00:02.417+00:00" }, now = [neu, changed, old];
  assert.deepEqual(dates(see(now, neu)), ["", "", ""]);
  // its first reading, dated before others that aren't its own; then a later one; then a change to the goal
  const a = scan(20, "2026-12-14", 84.4, 20.3, 63.6, "2026-12-28T10:00:03.417Z"), b = scan(21, "2026-12-28", 84.1, 20.1, 63.8, "2026-12-28T10:05:00Z");
  assert.deepEqual(dates(see(now, neu, [a])), ["12-14", "12-14", "12-14"]); assert.equal(see(now, neu, [a]).weight.start, 84.4);
  assert.deepEqual(dates(see(now, neu, [a, b])), ["12-14+12-28", "12-14+12-28", "12-14+12-28"]);
  const edited = { ...neu, id: 11, target_weight: 82, target_date: "2027-04-01", created_at: "2026-12-29T10:00:00Z" };
  assert.deepEqual(dates(see([edited, ...now], edited, [a, b])), ["12-14+12-28", "12-14+12-28", "12-14+12-28"]);
  assert.deepEqual(dates(see(now, edited, [a, b])), ["12-14+12-28", "12-14+12-28", "12-14+12-28"]);   // shown before the list is loaded again
  // a database that puts its own time: noted on the phone
  const own = { ...neu, id: 12, created_at: "2026-12-28T10:00:01.9+00:00" };
  assert.deepEqual(dates(see([own, old], own, [a], { id: 12, at: Date.parse("2026-12-28T09:59:59Z") })), ["12-14", "12-14", "12-14"]);
  assert.equal(bornAt([own, old], old, { id: 12, at: 1 }), null); assert.equal(bornAt([], null), null); assert.equal(bornAt(undefined, old), null);
  assert.deepEqual(savedSince([{ date: "2026-12-27" }, { date: "2026-12-28" }], Date.parse("2026-12-28T10:00:00Z")).map((r) => r.date), ["2026-12-28"]);
});
test("the time a goal is saved at: always after what is there, and only a new one is marked as empty", () => {
  const ahead = Date.now() + 5 * 60000;   // the phone's clock is behind
  for (const after of [0, ahead, ahead + 999, Date.parse("2026-12-28T10:00:02.417Z")]) {
    const n = newGoalTime(after), c = goalTime(after);
    assert.ok(Date.parse(n) > after && Date.parse(n) > Date.now() - 5 && startsEmpty({ created_at: n }), n); assert.ok(Date.parse(c) > after && !startsEmpty({ created_at: c }), c);
  }
  assert.equal(lastSaved([{ created_at: "2026-12-20T10:00:00Z" }, {}], [], [{ created_at: "2026-12-21T10:00:00Z" }]), Date.parse("2026-12-21T10:00:00Z")); assert.equal(lastSaved([], []), 0);
});
test("movedFrom: only the same goal with another start, never the goal before it", () => {
  const g = (id, start_date, more = {}) => ({ id, start_date, created_at: `2026-12-2${id}T10:00:00Z`, target_weight: 82.4, target_body_fat: 18, target_muscle_kg: 65, target_date: "2027-03-10", ...more });
  const old = g(1, "2026-12-01", { target_weight: 80 }), was = g(2, "2026-12-20"), now = g(3, "2026-12-23");
  assert.equal(movedFrom([old, was, now], now, []), "2026-12-20");
  assert.equal(movedFrom([old, now], now, []), null); assert.equal(movedFrom([now], now, []), null);
  assert.equal(movedFrom(undefined, now, []), null); assert.equal(movedFrom([old], null, []), null);
});
test("goalTracks: whatever is entered for a goal shows in it (the 20 Dec scan)", () => {
  const goal = { start_date: "2026-12-22", created_at: "2026-12-22T18:40:00Z", target_date: "2027-03-10", target_weight: 82.4, target_body_fat: 18, target_muscle_kg: 65 };
  const row = (date, weight, body_fat, smm_kg, created_at) => ({ date, weight, body_fat, smm_kg, created_at });
  const old = row("2026-12-14", 83.8, 19.9, 63.7, "2026-12-14T09:00:00Z"), first = row("2026-12-22", 84, 20.1, 63.8, "2026-12-22T17:00:00Z"), next = row("2026-12-23", 85.1, 20.7, 64.1, "2026-12-23T05:00:00Z");
  const late = row("2026-12-20", 84.6, 20.4, 63.9, "2026-12-23T09:00:00Z");
  const run = (scans, g = goal) => goalTracks({ goal: g, scans, weights: scans.map((s) => ({ date: s.date, weight: s.weight, created_at: s.created_at })), now: Date.parse("2026-12-23T12:00:00Z") });
  const starts = (t) => [t.weight.start, t.bodyFat.start, t.muscle.start], days = (t) => t.weight.points.map((p) => p.date.slice(8)).join(" ");

  // The next day's scan never hides the start day's reading.
  const t = run([old, first, next]);
  assert.deepEqual(starts(t), [84, 20.1, 63.8]); assert.equal(days(t), "22 23"); assert.equal(t.weight.pace.away, 1.1);
  // Entered later, taken two days before the start: the goal counts from it, and the ones after it stay.
  for (const scans of [[old, first, next, late], [late, next, first, old]]) {
    const u = run(scans); assert.deepEqual(starts(u), [84.6, 20.4, 63.9]); assert.equal(days(u), "20 22 23"); assert.equal(u.weight.startDate, "2026-12-20"); assert.equal(u.weight.pace.away, 0.5);
  }
  assert.equal(countsFrom(goal, [old, first, next, late]), "2026-12-20");
  // From before the goal was saved, or older than two weeks: left out, as asked for when a goal changes.
  assert.equal(countsFrom(goal, [old, first, next]), "2026-12-22"); assert.equal(countsFrom(goal, [{ ...late, date: "2026-12-07" }]), "2026-12-22"); assert.equal(countsFrom(goal, [{ ...late, date: "2026-12-08" }]), "2026-12-08");
  // Choosing the start date again (a goal saved after the scan) decides.
  const again = { ...goal, created_at: "2026-12-23T10:00:00Z" };
  assert.equal(countsFrom(again, [late]), "2026-12-22"); assert.equal(countsFrom({ ...again, start_date: "2026-12-20" }, [late]), "2026-12-20");
  assert.deepEqual(starts(run([old, first, next, late], { ...again, start_date: "2026-12-20" })), [84.6, 20.4, 63.9]);
  // Without save times nothing is guessed.
  assert.equal(countsFrom(goal, [{ ...late, created_at: undefined }]), "2026-12-22");
  assert.equal(countsFrom(null, [late]), null);
  // No reading on the start day itself: the last one before it is the start, and the next day's doesn't replace it.
  assert.equal(run([old, next]).weight.start, 83.8); assert.equal(days(run([old, next])), "14 23");
  // Entered again to correct it: the one saved last.
  const fixed = row("2026-12-22", 84.9, 20.5, 64, "2026-12-23T06:00:00Z");
  assert.deepEqual(starts(run([fixed, next, first])), [84.9, 20.5, 64]); assert.equal(days(run([fixed, next, first])), "22 23");
  // A start date in the past, with the numbers of that day typed afterwards.
  assert.deepEqual(starts(run([old, first, row("2026-12-01", 86, 21.5, 63.2, "2026-12-23T05:00:00Z")], { ...goal, start_date: "2026-12-01" })), [86, 21.5, 63.2]);
});
test("pace: moving away from the target has a size", () => {
  const p = (curr, now = "2026-12-24", start = 84, target = 82.4) => computePace({ curr, start, target, startDate: "2026-12-22", targetDate: "2027-03-10", goodDirection: Math.sign(target - start), now: Date.parse(`${now}T12:00:00Z`) });
  assert.equal(p(85.1).away, 1.1); assert.equal(Math.round(p(85.1).awayPct), 69); assert.equal(p(85.1).progress, 0); assert.equal(p(85.1).status, "Just started");
  assert.equal(p(85.1, "2027-01-20").status, "Wrong direction");
  assert.equal(p(83.6).away, 0); assert.equal(p(83.6).awayPct, 0); assert.equal(p(82).away, 0); assert.equal(p(84).away, 0);
  assert.equal(p(63.3, "2026-12-24", 63.8, 65).away, 0.5);   // muscle: up is the way
  // a number to hold: all of the way while it holds, none of it once it has moved off
  const hold = (curr) => computePace({ curr, start: 84, target: 84, startDate: "2026-12-22", targetDate: "2027-03-10", goodDirection: -1, now: Date.parse("2026-12-24T12:00:00Z") });
  assert.deepEqual([hold(84).progress, hold(83.5).progress, hold(85.1).progress, hold(85.1).away], [100, 100, 0, 1.1]);
});
// The user's own rows on 23 Dec: one InBody scan typed in twice (first under the day it was
// entered, 22 Dec, then under its real day), and that morning's scan.
const twice = (times = true) => {
  const T = (x) => (times ? { created_at: x } : {});
  const scan = (id, date, weight, body_fat, smm_kg, at) => ({ id, date, weight, body_fat, smm_kg, ...T(at) }), weigh = (id, date, weight, at) => ({ id, date, weight, ...T(at) });
  return {
    scans: [scan("s23", "2026-12-23", 85.1, 20.7, 64.1, "2026-12-23T06:15:00Z"), scan("s22", "2026-12-22", 84, 20.1, 63.8, "2026-12-22T18:20:00Z"), scan("s20", "2026-12-20", 84, 20.1, 63.8, "2026-12-23T06:30:00Z"), scan("s11", "2026-11-25", 83.7, 19.9, 63.7, "2026-11-25T18:00:00Z")],
    weights: [weigh("w23", "2026-12-23", 85.1, "2026-12-23T06:15:01Z"), weigh("w22", "2026-12-22", 84, "2026-12-22T18:20:01Z"), weigh("w20", "2026-12-20", 84, "2026-12-23T06:30:01Z"), weigh("w11", "2026-11-25", 83.7, "2026-11-25T18:00:01Z")],
  };
};
test("countOnce: a scan entered again under its real day is one scan", () => {
  for (const times of [true, false]) {   // with and without save times
    const { scans, weights } = twice(times), r = countOnce(weights, scans);
    assert.deepEqual(r.inbody.map((s) => s.id), ["s23", "s20", "s11"]); assert.deepEqual(r.weights.map((w) => w.id), ["w23", "w20", "w11"]);
    assert.deepEqual(r.inbody[1].copies.map((c) => c.id), ["s22", "w22"]); assert.equal(r.inbody[0].copies, undefined);
    // Its goal, whether the start date is still 22 Dec or was moved to 20 Dec: 84 → 85.1, two readings.
    for (const start_date of ["2026-12-22", "2026-12-20"]) {
      const t = goalTracks({ goal: { start_date, created_at: "2026-12-22T18:40:00Z", target_date: "2027-03-10", target_weight: 82.4, target_body_fat: 18, target_muscle_kg: 65 }, weights: r.weights, scans: r.inbody, now: Date.parse("2026-12-23T12:00:00Z") });
      assert.deepEqual([t.weight, t.bodyFat, t.muscle].map((x) => [x.start, x.curr, x.points.map((p) => p.date.slice(8)).join(" ")]), [[84, 85.1, "20 23"], [20.1, 20.7, "20 23"], [63.8, 64.1, "20 23"]]);
    }
  }
  // Nothing is lost when nothing was entered twice.
  const { scans, weights } = twice(), once = scans.filter((s) => s.id !== "s22"), same = countOnce(weights, once);
  assert.equal(same.inbody, once); assert.equal(same.weights, weights);
});
test("countOnce: only a corrected day is a copy", () => {
  const at = (id, date, created_at, n = {}) => ({ id, date, weight: 84, body_fat: 20.1, smm_kg: 63.8, created_at, ...n }), ids = (...rows) => countOnce([], rows).inbody.map((s) => s.id).sort().join(" ");
  const a = at("a", "2026-12-20", "2026-12-20T08:00:00Z");
  assert.equal(ids(a, at("b", "2026-12-27", "2026-12-27T08:00:00Z")), "a b");            // the same numbers a week later: measured again
  assert.equal(ids(a, at("b", "2026-12-22", "2026-12-22T08:00:00Z")), "a b");            // or two days later
  assert.equal(ids(a, at("b", "2026-12-23", "2026-12-20T08:05:00Z")), "a b");            // entered again under a later day: both stay in sight
  assert.equal(ids(a, at("b", "2026-12-18", "2026-12-29T08:00:00Z")), "b");              // entered later, an earlier day
  assert.equal(ids(a, at("b", "2026-12-05", "2026-12-29T08:00:00Z")), "a b");            // over two weeks apart
  assert.equal(ids(a, at("b", "2026-12-18", "2026-12-29T08:00:00Z", { smm_kg: 63.7 })), "a b");
  assert.equal(ids(a, at("b", "2026-12-19", "2026-12-21T08:00:00Z"), at("c", "2026-12-18", "2026-12-22T08:00:00Z")), "c");   // corrected twice
  const bare = (id, date) => ({ id, date, weight: 84 });
  assert.equal(countOnce([], [bare("a", "2026-12-20"), bare("b", "2026-12-18")]).inbody.length, 2);   // a weight alone isn't enough to tell
  // A weigh-in of that day saved on its own stays; the one saved with the scan goes with it.
  const w = [{ id: "own", date: "2026-12-20", weight: 84, created_at: "2026-12-20T05:00:00Z" }, { id: "twin", date: "2026-12-20", weight: 84, created_at: "2026-12-20T08:00:01Z" }];
  assert.deepEqual(countOnce(w, [a, at("b", "2026-12-18", "2026-12-29T08:00:00Z")]).weights.map((x) => x.id), ["own"]);
  assert.deepEqual(countOnce(undefined, undefined), { weights: undefined, inbody: undefined });
});
test("dayReadings: one a day, with every row behind it", () => {
  const { scans, weights } = twice(), c = countOnce([...weights, { id: "w21", date: "2026-12-21", weight: 84.3, created_at: "2026-12-21T05:00:00Z" }], scans), r = dayReadings(c.weights, c.inbody);
  assert.deepEqual(r.map((x) => [x.date.slice(5), x.weight, x.bodyFat, x.muscle, x.scan]), [["12-23", 85.1, 20.7, 64.1, true], ["12-21", 84.3, null, null, false], ["12-20", 84, 20.1, 63.8, true], ["11-25", 83.7, 19.9, 63.7, true]]);
  assert.deepEqual(r[2].rows.map((x) => x.id).sort(), ["s20", "s22", "w20", "w22"]); assert.deepEqual(r[2].copyOf, ["2026-12-22"]); assert.equal(r[2].savedAt, Date.parse("2026-12-23T06:30:01Z"));
  assert.deepEqual(dayReadings([], []), []); assert.deepEqual(dayReadings(null, null), []);
  // Two scans on one day: the last one's numbers, and both rows.
  const two = dayReadings([], [scans[0], { ...scans[0], id: "again", weight: 85.3, created_at: "2026-12-23T09:00:00Z" }]);
  assert.equal(two.length, 1); assert.equal(two[0].weight, 85.3); assert.equal(two[0].rows.length, 2);
  // A weigh-in later on a scan's day: the day's weight is the weigh-in's, the scan keeps its own.
  const [d] = dayReadings([{ id: "w", date: "2026-12-23", weight: 84.9, created_at: "2026-12-23T20:00:00Z" }], [scans[0]]);
  assert.deepEqual([d.weight, d.source, d.scanWeight, d.bodyFat, d.rows.length], [84.9, "manual", 85.1, 20.7, 2]);
});
test("mergeWeightSeries: on the same day the one saved last counts", () => {
  assert.deepEqual(mergeWeightSeries([{ id: 1, date: "2026-12-23", weight: 85.1 }], [{ date: "2026-12-23", weight: 85.1 }]).map((p) => p.source), ["scan"]);   // the weigh-in saved with a scan
  const scan = { date: "2026-12-23", weight: 85.1, created_at: "2026-12-23T18:00:00Z" }, early = { id: 1, date: "2026-12-23", weight: 84.2, created_at: "2026-12-23T06:00:00Z" }, late = { id: 2, date: "2026-12-23", weight: 84.8, created_at: "2026-12-23T20:00:00Z" };
  const one = (w, s) => { const r = mergeWeightSeries(w, s); assert.equal(r.length, 1); return r[0].weight; };
  assert.equal(one([early], [scan]), 85.1); assert.equal(one([late, early], [scan]), 84.8); assert.equal(one([early, late], [scan]), 84.8);
  assert.equal(one([{ date: "2026-12-23", weight: 84.2 }], [{ date: "2026-12-23", weight: 85.1 }]), 84.2);   // without save times, the weigh-in
});
test("startReading: a stale reading never stands in for the start", () => {
  const goal = { start_date: "2026-12-22", created_at: "2026-12-22T08:00:00Z" };
  assert.equal(startReading([{ date: "2026-10-01", weight: 90 }, { date: "2026-12-29", weight: 84 }], "weight", goal).value, 84);
  assert.equal(startReading([{ date: "2026-12-12", weight: 85 }, { date: "2026-12-24", weight: 84 }], "weight", goal).value, 85);   // the one from two days later doesn't take its place
  assert.equal(startReading([{ date: "2026-12-07", weight: 85 }, { date: "2026-12-24", weight: 84 }], "weight", goal).value, 84);   // unless the last one was over two weeks old
  assert.equal(startReading([{ date: "2026-11-20", weight: 85 }, { date: "2026-12-02", weight: 84 }], "weight", { start_date: "2026-12-01", created_at: "2026-12-22T08:00:00Z" }).value, 84);   // a start date in the past: the closest one
  assert.equal(startReading([], "weight", goal), null);
  assert.equal(startReading([{ date: "2026-10-01", weight: 90 }], "weight", null).value, 90);
});
test("goalTracks: never compares Muscle Mass with older Skeletal Muscle readings (the 64 kg case)", () => {
  const scans = [
    { date: "2026-08-01", weight: 87.0, body_fat: 22.4, muscle_mass: 50.1 },
    { date: "2026-09-21", weight: 85.6, body_fat: 21.1, muscle_mass: 50.9 },
    { date: "2026-09-25", weight: 85.2, body_fat: 20.6, smm_kg: 64 },
  ];
  const goal = { goal_type: "cut", start_date: "2026-09-10", target_date: "2026-12-03", target_muscle_kg: 65 };
  const t = goalTracks({ goal, weights: [], scans, now: NOW });
  assert.equal(t.muscle.curr, 64);
  assert.equal(t.muscle.prev, null);           // no "+20.3 kg"
  assert.equal(t.muscle.start, 64);            // baseline from the same kind of reading
  assert.equal(t.muscle.otherKind, 2);
  assert.equal(t.muscle.pace.progress, 0);     // not 95%
  // coach doesn't read the switch as muscle gained
  const c = coachAnalysis({ goal, scans: [...scans.slice(0, 2), { date: "2026-10-20", weight: 85, body_fat: 20.5, smm_kg: 64 }], weights: [], now: NOW + 30 * DAY });
  assert.ok(!c.findings.some((f) => /Muscle \+/.test(f.text)));
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
