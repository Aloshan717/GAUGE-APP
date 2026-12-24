// EVOLVE — core logic carried over from Gauge (same tests). Pure functions only.
// Every decision the app makes lives here as a pure function, so tests can
// exercise it directly and a change to one feature can't silently break another.

export const MONTHS = ["JAN","FEB","MAR","APR","MAY","JUN","JUL","AUG","SEP","OCT","NOV","DEC"];

export const todayISO = () => new Date().toISOString().slice(0, 10);

export const fmt = (d) => {
  if (!d) return "—";
  const dt = new Date(d + "T00:00:00");
  if (isNaN(dt.getTime())) return "—";
  return dt.toLocaleDateString("en-US", { month: "short", day: "numeric" });
};

export const pct = (done, total) =>
  Math.min(100, Math.max(0, (done / total) * 100)).toFixed(1) + "%";

// ─── SCAN PARSING ────────────────────────────────────────────────────────────

// Models don't always return exactly the JSON shape we asked for. They may wrap
// it in prose, use camelCase, attach units, or nest it. Being strict here means
// a perfectly good reading gets thrown away, which is what "it didn't read the
// weight" looks like from the outside.
export function coerceNumber(v) {
  if (v === null || v === undefined) return null;
  if (typeof v === "number") return isFinite(v) ? v : null;
  if (typeof v === "boolean") return null;

  if (typeof v === "object") {
    if ("value" in v) return coerceNumber(v.value);
    return null;
  }

  if (typeof v === "string") {
    // An Arabic keyboard types ٨٥٫٥
    const s = v.trim().replace(/[٠-٩]/g, (d) => d.charCodeAt(0) - 0x660).replace(/٫/g, ".").replace(/٬/g, "");
    if (!s || /^(null|n\/?a|none|-|—)$/i.test(s)) return null;
    const cleaned = s.replace(/,(\d{1,2})\b/, ".$1").replace(/[^0-9.-]/g, "");
    if (!cleaned || cleaned === "-" || cleaned === ".") return null;
    const n = parseFloat(cleaned);
    return isFinite(n) ? n : null;
  }
  return null;
}

export function normalizeDate(v) {
  if (!v || typeof v !== "string") return null;
  const s = v.trim();
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = s.match(/^(\d{2})[/.](\d{2})[/.](\d{4})/);
  if (m) return `${m[3]}-${m[2]}-${m[1]}`;
  m = s.match(/^(\d{4})[/.](\d{2})[/.](\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  return null;
}

const KEY_ALIASES = {
  weight:      ["weight", "bodyweight", "body_weight", "bodyWeight", "wt", "mass"],
  body_fat:    ["body_fat", "bodyFat", "bodyfat", "body_fat_percentage", "bodyFatPercentage",
                "pbf", "percent_body_fat", "fat_percent", "fatPercent", "body_fat_percent"],
  muscle_mass: ["muscle_mass", "muscleMass", "musclemass", "skeletal_muscle_mass", "skeletalMuscleMass",
                "smm", "muscle", "muscle_percentage", "musclePercentage", "lean_body_mass", "leanBodyMass"],
  date:        ["date", "scan_date", "scanDate", "test_date", "testDate", "measured_at"],
};

function pick(obj, aliases) {
  for (const k of aliases) {
    if (obj[k] !== undefined) return obj[k];
  }
  const lower = {};
  for (const k of Object.keys(obj)) lower[k.toLowerCase().replace(/[^a-z]/g, "")] = obj[k];
  for (const k of aliases) {
    const norm = k.toLowerCase().replace(/[^a-z]/g, "");
    if (lower[norm] !== undefined) return lower[norm];
  }
  return undefined;
}

export function extractJSON(text) {
  if (!text || typeof text !== "string") return null;
  let s = text.trim();
  s = s.replace(/```(?:json)?/gi, "").trim();

  try { return JSON.parse(s); } catch { /* fall through */ }

  const start = s.indexOf("{");
  if (start === -1) return null;
  let depth = 0;
  for (let i = start; i < s.length; i++) {
    if (s[i] === "{") depth++;
    else if (s[i] === "}") {
      depth--;
      if (depth === 0) {
        try { return JSON.parse(s.slice(start, i + 1)); } catch { return null; }
      }
    }
  }
  return null;
}

export function parseScanResponse(apiResponse, fallbackDate) {
  if (!apiResponse) return { ok: false, error: "No response from the reader." };
  if (apiResponse.error) {
    const e = apiResponse.error;
    return { ok: false, error: typeof e === "string" ? e : (e.message || "Reader failed.") };
  }

  const blocks = Array.isArray(apiResponse.content) ? apiResponse.content : [];
  const text = blocks.map((c) => (c && typeof c.text === "string" ? c.text : "")).join("").trim();
  if (!text) return { ok: false, error: "The reader returned an empty response." };

  let obj = extractJSON(text);
  if (!obj || typeof obj !== "object") {
    return { ok: false, error: `Could not read the numbers: ${text.slice(0, 100)}` };
  }

  if (!pick(obj, KEY_ALIASES.weight) && !pick(obj, KEY_ALIASES.body_fat)) {
    const nested = Object.values(obj).find((v) => v && typeof v === "object" && !Array.isArray(v));
    if (nested) obj = nested;
  }

  const data = {
    date:        normalizeDate(pick(obj, KEY_ALIASES.date)) || fallbackDate,
    weight:      coerceNumber(pick(obj, KEY_ALIASES.weight)),
    body_fat:    coerceNumber(pick(obj, KEY_ALIASES.body_fat)),
    muscle_mass: coerceNumber(pick(obj, KEY_ALIASES.muscle_mass)),
  };

  if (data.weight == null && data.body_fat == null && data.muscle_mass == null) {
    return { ok: false, error: "No readable values found in that image. Try a clearer photo." };
  }

  return { ok: true, data };
}

// /api/scan returns the numbers exactly as printed on the sheet. Units and the
// muscle percentage are worked out here, not by the model: the old prompt asked
// the model for "muscle as a % of body weight", which made it guess between the
// printed SMM in kg and its own arithmetic.
const LB_TO_KG = 0.45359237;
const round1 = (n) => Math.round(n * 10) / 10;

export function parseScanReading(reading, fallbackDate) {
  if (!reading || typeof reading !== "object") {
    return { ok: false, error: "The reader returned nothing. Try again, or enter the numbers manually." };
  }
  if (reading.is_body_composition_report === false) {
    return { ok: false, error: "That doesn't look like an InBody result sheet. Upload the printed result page (or its PDF), or enter the numbers manually." };
  }

  const notes = [];
  const lb = reading.weight_unit === "lb";
  const mass = (v) => {
    const n = coerceNumber(v);
    if (n == null || n <= 0) return null;
    return lb ? round1(n * LB_TO_KG) : n;
  };

  let weight = mass(reading.weight);
  const fatMass = mass(reading.body_fat_mass);
  const pickedMuscle = pickMuscleReading(reading);
  let smmKg = pickedMuscle?.unit === "%" ? null
    : pickedMuscle ? (pickedMuscle.unit === "lb" ? round1(pickedMuscle.value * LB_TO_KG) : pickedMuscle.value) : null;
  let bodyFat = coerceNumber(reading.percent_body_fat);
  if (lb && (weight != null || smmKg != null)) notes.push("Converted from lb to kg.");

  // Readings outside these ranges are misreads, not people.
  if (weight != null && (weight < 25 || weight > 350)) { notes.push(`Ignored weight ${weight} kg — doesn't look right.`); weight = null; }
  if (bodyFat != null && (bodyFat < 2 || bodyFat > 75)) { notes.push(`Ignored body fat ${bodyFat}% — doesn't look right.`); bodyFat = null; }

  if (bodyFat == null && fatMass != null && weight) {
    bodyFat = round1((fatMass / weight) * 100);
    notes.push(`Body fat % worked out from fat mass ${fatMass} kg ÷ ${weight} kg.`);
  }

  // A muscle % on the sheet (some devices print only that) → kg via the weight.
  if (pickedMuscle?.unit === "%" && weight) smmKg = round1((weight * pickedMuscle.value) / 100);
  let muscle = null;
  if (smmKg != null && weight) {
    muscle = round1((smmKg / weight) * 100);
    // "Muscle Mass" (total muscle, ~75% of weight) and Skeletal Muscle Mass
    // (~45%) are both valid; only a value that can't be part of the body is a misread.
    if (muscle < 10 || muscle > 95) { notes.push(`Ignored muscle ${smmKg} kg — doesn't fit a ${weight} kg body weight.`); muscle = null; }
    else notes.push(`Muscle Mass ${smmKg} kg (printed as "${pickedMuscle.label}").`);
  } else if (smmKg != null) {
    notes.push(`Muscle Mass ${smmKg} kg found, but no weight was read — add the weight to keep it.`);
  } else {
    notes.push("Muscle Mass wasn't found on the sheet — type it in below (kg, as printed).");
  }

  const date = normalizeDate(reading.scan_date);
  if (!date) notes.push("No scan date found — using today. Change it below if needed.");

  const data = {
    date: date || fallbackDate,
    weight,
    body_fat: bodyFat != null ? round1(bodyFat) : null,
    muscle_mass: muscle,
    // Kept even without a weight so the confirm screen shows what was read.
    muscle_kg: smmKg != null && (muscle != null || !weight) ? smmKg : null,
  };
  if (typeof reading.notes === "string" && reading.notes.trim()) notes.push(reading.notes.trim());

  if (data.weight == null && data.body_fat == null && data.muscle_mass == null && data.muscle_kg == null) {
    return { ok: false, error: "Couldn't read the numbers on that sheet. Try a sharper, straight-on photo of the whole page, or enter them manually." };
  }
  return { ok: true, data, smmKg, notes };
}

// ─── MUSCLE MASS (kg) ────────────────────────────────────────────────────────
// Muscle is shown as Muscle Mass in kg, exactly as InBody prints it. Scans saved
// before the smm_kg column existed only have muscle_mass (% of body weight),
// so their kg is rebuilt from that % and the scan's own weight.
export function scanMuscleKg(scan) {
  const kg = coerceNumber(scan?.smm_kg);
  if (kg != null) return kg;
  const pct = coerceNumber(scan?.muscle_mass), w = coerceNumber(scan?.weight);
  return pct != null && w ? round1((w * pct) / 100) : null;
}

// Two different numbers get called "muscle": total Muscle Mass (≈ 0.94 × fat-free
// mass, what many sheets print as "Muscle Mass") and Skeletal Muscle Mass (≈ 0.57 ×
// fat-free mass). They must never be compared with each other — a switch from one
// to the other looked like +20 kg of muscle. Told apart by their share of
// fat-free mass (or of body weight when body fat is missing).
export function muscleKind(scan) {
  const kg = scanMuscleKg(scan), w = coerceNumber(scan?.weight), bf = coerceNumber(scan?.body_fat);
  if (kg == null || !w) return null;
  const ffm = bf != null ? w * (1 - bf / 100) : null;
  if (ffm) return kg / ffm >= 0.75 ? "total" : "skeletal";
  return kg / w >= 0.6 ? "total" : "skeletal";
}

// Scans with muscle_kg / muscle_kind added, for charts and baselines.
export const withMuscleKg = (scans) => (scans || []).map((s) => ({ ...s, muscle_kg: scanMuscleKg(s), muscle_kind: muscleKind(s) }));

// Goal muscle target in kg. Older goals stored a % target; it is turned into kg
// against the goal's target weight, else the latest weight.
export function goalMuscleKg(goal, refWeight) {
  const kg = coerceNumber(goal?.target_muscle_kg);
  if (kg != null) return kg;
  const pct = coerceNumber(goal?.target_muscle);
  const w = coerceNumber(goal?.target_weight) ?? coerceNumber(refWeight);
  return pct != null && w ? round1((w * pct) / 100) : null;
}

// Which printed number is the Muscle Mass. The value printed as "Muscle Mass"
// comes first — that is the number the person tracks. Skeletal Muscle Mass is
// the fallback for sheets without it. Lean / fat-free mass is never used.
const NOT_MUSCLE = /soft|lean|fat.?free|ffm|slm|lbm|dry|water|protein|segment|arm|leg|trunk|خال|الرخو|ماء/i;
const IS_MUSCLE_MASS = (l) => /^(total\s+)?muscle\s*mass$/i.test(l) || (/كتلة\s*العضل/.test(l) && !/هيكل/.test(l));
export function pickMuscleReading(reading) {
  const unit = reading?.weight_unit === "lb" ? "lb" : "kg";
  const list = (Array.isArray(reading?.muscle_readings) ? reading.muscle_readings : [])
    .map((r) => ({ label: String(r?.label || "").trim(), value: coerceNumber(r?.value), unit: ["kg", "lb", "%"].includes(r?.unit) ? r.unit : unit }))
    .filter((r) => r.value != null && r.value > 0 && r.label && !NOT_MUSCLE.test(r.label));
  const direct = (v, label) => { const n = coerceNumber(v); return n != null && n > 0 ? { value: n, unit, label } : null; };
  const rank = (r) => (IS_MUSCLE_MASS(r.label) ? 0 : /skeletal|smm|هيكل/i.test(r.label) ? 1 : /muscle|عضل/i.test(r.label) ? 2 : 9)
    + (r.unit === "%" ? 0.5 : 0);   // prefer a mass over a % with the same label
  const byRank = (k) => list.filter((r) => Math.floor(rank(r)) === k).sort((a, b) => rank(a) - rank(b))[0];
  return direct(reading?.muscle_mass, "Muscle Mass") || byRank(0)
    || direct(reading?.skeletal_muscle_mass, "Skeletal Muscle Mass") || byRank(1) || byRank(2) || null;
}

// Manual entry: InBody prints skeletal muscle in kg, the app stores % of weight.
export function musclePercent(value, unit, weight) {
  const v = coerceNumber(value);
  if (v == null) return null;
  if (unit !== "kg") return v;
  const w = coerceNumber(weight);
  if (!w) return null;
  return round1((v / w) * 100);
}

// What the person sees when /api/scan fails. Vercel answers some failures
// (too large, timed out) with plain text, not JSON, so the status matters.
export function scanHttpError(status, body) {
  const msg = body && typeof body === "object" ? body.error : null;
  if (msg) return typeof msg === "string" ? msg : (msg.message || "Reader failed.");
  if (status === 413) return "That file is too large to send. Use a photo of the page instead of the PDF.";
  if (status === 504 || status === 408) return "Reading the scan took too long. Try again.";
  if (status === 404) return "The scan reader isn't available on this deployment (api/scan is missing).";
  if (status === 401) return "You're signed out. Sign in again, then retry.";
  return `The scan reader failed (error ${status ?? "network"}). Try again, or enter the numbers manually.`;
}

// Downscale target that keeps the aspect ratio and never upscales.
export function fitWithin(width, height, maxSide) {
  if (!(width > 0) || !(height > 0)) return { width: 0, height: 0 };
  const scale = Math.min(1, maxSide / Math.max(width, height));
  return { width: Math.round(width * scale), height: Math.round(height * scale) };
}

// ─── WEIGHT SERIES ───────────────────────────────────────────────────────────

// A weigh-in is a weigh-in, whether typed in or read off a scan. Merging both
// sources means Home can never claim "no weight" while a scan is showing one.
// Two on the same day: the one saved last counts.
export function mergeWeightSeries(weights, inbody) {
  const byDate = new Map(), savedAt = new Map();
  const add = (row, point) => {
    const at = Date.parse(row.created_at || ""), had = savedAt.get(row.date);
    if (at < had) return;   // (without save times, the later one in the list)
    byDate.set(row.date, point); savedAt.set(row.date, at);
  };
  (inbody || []).forEach((s) => {
    const w = coerceNumber(s?.weight);
    if (w != null && s.date) add(s, { date: s.date, weight: w, source: "scan" });
  });
  const scanned = new Map(byDate);   // a scan's weight is also saved as a weigh-in: still a scan
  (weights || []).forEach((w) => {
    const v = coerceNumber(w?.weight);
    if (v != null && w.date) add(w, { date: w.date, weight: v, source: scanned.get(w.date)?.weight === v ? "scan" : "manual", id: w.id });
  });
  return [...byDate.values()].sort((a, b) => new Date(a.date) - new Date(b.date));
}

// Trend weight: an exponentially weighted average that accounts for uneven
// gaps between weigh-ins (10% per day). It shows the direction under the
// day-to-day water swings, the way MacroFactor / Hacker's Diet trend lines do.
export function ewmaTrend(series, field = "weight", alphaPerDay = 0.1) {
  let trend = null, lastT = null;
  return (series || []).map((p) => {
    const v = coerceNumber(p?.[field]);
    const t = new Date((normalizeDate(p?.date) || "") + "T00:00:00Z").getTime();
    if (v == null || !isFinite(t)) return { ...p, trend: trend };
    if (trend == null) trend = v;
    else {
      const days = Math.max(0, (t - lastT) / 86400000);
      const a = 1 - Math.pow(1 - alphaPerDay, Math.max(1, days));
      trend = trend + a * (v - trend);
    }
    lastT = t;
    return { ...p, trend: Math.round(trend * 100) / 100 };
  });
}

export const RANGES = [
  { id: "1M", days: 31 }, { id: "3M", days: 92 }, { id: "6M", days: 183 }, { id: "ALL", days: null },
];

// Points inside a time range ending today. Always keeps at least the latest point.
export function filterRange(series, rangeId, now = Date.now()) {
  const r = RANGES.find((x) => x.id === rangeId);
  const list = series || [];
  if (!r || r.days == null) return list;
  const since = now - r.days * 86400000;
  const inRange = list.filter((p) => new Date(p.date + "T00:00:00").getTime() >= since);
  return inRange.length ? inRange : list.slice(-1);
}

// Weight's good direction comes from the goal: down for a cut, up for a build.
// It used to be "down" for everyone, so a build goal read as "Target reached".
export function weightDirection(goal, start) {
  const target = coerceNumber(goal?.target_weight);
  const s = coerceNumber(start);
  if (target != null && s != null && target !== s) return target > s ? 1 : -1;
  return goal?.goal_type === "build" ? 1 : -1;
}

// ─── CHART AXIS ──────────────────────────────────────────────────────────────

// Month names are wrong for a 7-day span and day labels are wrong for a year.
export function chartLabels(tMin, tMax, stamps = [], targetT = null) {
  if (!isFinite(tMin) || !isFinite(tMax) || tMax <= tMin) return [];
  const spanDays = (tMax - tMin) / 86400000;
  const dayLabel = (d) => `${d.getDate()} ${MONTHS[d.getMonth()]}`;

  if (spanDays <= 70) {
    const all = [...new Set([...stamps, ...(targetT ? [targetT] : [])])]
      .filter((t) => t >= tMin && t <= tMax)
      .sort((a, b) => a - b);
    if (!all.length) return [{ t: tMin, text: dayLabel(new Date(tMin)) }];
    const maxN = 4;
    const stride = all.length > maxN ? Math.ceil(all.length / maxN) : 1;
    const picked = all.filter((_, i) => i % stride === 0);
    if (picked[picked.length - 1] !== all[all.length - 1]) picked.push(all[all.length - 1]);
    return picked.map((t) => ({ t, text: dayLabel(new Date(t)) }));
  }

  const s = new Date(tMin);
  let cur = new Date(s.getFullYear(), s.getMonth(), 1).getTime();
  const months = [];
  while (cur <= tMax) {
    if (cur >= tMin) months.push(cur);
    const d = new Date(cur);
    cur = new Date(d.getFullYear(), d.getMonth() + 1, 1).getTime();
  }
  if (!months.length || months[0] > tMin + 86400000 * 5) months.unshift(tMin);
  const stride = months.length > 6 ? Math.ceil(months.length / 5) : 1;
  return months.filter((_, i) => i % stride === 0)
               .map((t) => ({ t, text: MONTHS[new Date(t).getMonth()] }));
}

// ─── GOAL PACE ───────────────────────────────────────────────────────────────

// Progress only means something against time. 30% done is good at week 2 and
// bad at week 10, so we compare progress made against time elapsed.
// currDate: the date of the `curr` reading. Progress is compared with the time
// that had passed by THAT date, so a scan from two weeks ago isn't judged
// against today's clock (which made you look behind between scans).
export function computePace({ curr, start, target, startDate, targetDate, goodDirection, now, currDate }) {
  if (curr == null || target == null || !targetDate) return null;

  const nowMs = now ?? Date.now();
  const tEnd = new Date(targetDate + "T00:00:00").getTime();
  const tStart = startDate ? new Date(startDate + "T00:00:00").getTime() : null;
  if (!isFinite(tEnd)) return null;

  const base = start != null ? start : curr;
  const span = target - base;
  const moved = curr - base;
  const reached = (target - curr) * goodDirection <= 0;

  let progress = span === 0 ? 0 : (moved / span) * 100;   // a number to hold (start = target): 100% while it holds, see `reached`
  if (reached) progress = 100;
  // How far it moved the wrong way since the start: in units, and as a share of the way to the target.
  const away = !reached && moved * goodDirection < 0 ? +Math.abs(moved).toFixed(1) : 0;
  const awayPct = away && span ? Math.abs(moved / span) * 100 : 0;
  progress = Math.max(0, Math.min(100, progress));

  const tRead = currDate ? new Date(currDate + "T00:00:00").getTime() : NaN;
  const asOf = isFinite(tRead) ? Math.min(nowMs, tRead) : nowMs;

  // The share of the time gone: by the latest reading, which is what the pace is judged by, and
  // by today, which is where the plan's mark stands.
  const gone = (at) => (tStart != null && tEnd > tStart ? Math.max(0, Math.min(100, ((at - tStart) / (tEnd - tStart)) * 100)) : null);
  const elapsed = gone(asOf), planned = gone(nowMs);

  const daysLeft = Math.ceil((tEnd - nowMs) / 86400000);
  const daysElapsed = tStart != null ? Math.max(0, Math.floor((asOf - tStart) / 86400000)) : 0;
  const stale = isFinite(tRead) && nowMs - tRead >= 2 * 86400000;
  const asOfTxt = stale ? ` (as of your ${fmt(currDate)} reading)` : "";
  const remaining = Math.abs(+(target - curr).toFixed(1));
  const perWeek = daysLeft > 0 ? +(remaining / (daysLeft / 7)).toFixed(2) : null;

  let status, color, note;
  if (reached) {
    status = "Target reached"; color = "ok";
    note = `Hit ${target}. Nothing left to chase on this one.`;
  } else if (daysLeft < 0) {
    status = "Date passed"; color = "bad";
    note = `Target date has passed with ${remaining} still to go — worth setting a new date.`;
  } else if (elapsed == null || elapsed < 15 || daysElapsed < 14) {
    // Judging pace off a fortnight or less means judging measurement noise.
    // InBody readings swing up to a full point on hydration alone — so a small
    // move the wrong way here is not called "Wrong direction".
    status = "Just started"; color = "neutral";
    note = daysElapsed < 14
      ? `${daysElapsed} days in — too early to read a trend. ${daysLeft} days to go.`
      : `Too early to judge pace reliably. ${daysLeft} days to go.`;
  } else if (moved * goodDirection < 0) {
    status = "Wrong direction"; color = "bad";
    note = `Moved away from the target since you started${asOfTxt}. ${daysLeft} days left.`;
  } else {
    const ratio = progress / elapsed;
    if (ratio >= 0.95) {
      status = "On track"; color = "ok";
      note = `${progress.toFixed(0)}% done with ${elapsed.toFixed(0)}% of the time used${asOfTxt}.${perWeek ? ` ${perWeek}/wk keeps you on pace.` : ""}`;
    } else if (ratio >= 0.75) {
      status = "Slightly behind"; color = "warn";
      note = `${progress.toFixed(0)}% done but ${elapsed.toFixed(0)}% of the time is gone${asOfTxt}.${perWeek ? ` Needs ${perWeek}/wk to catch up.` : ""}`;
    } else {
      status = "Behind"; color = "bad";
      note = `Only ${progress.toFixed(0)}% done with ${elapsed.toFixed(0)}% of the time used${asOfTxt}.${perWeek ? ` Would need ${perWeek}/wk from here.` : ""}`;
    }
  }

  return { progress, away, awayPct, elapsed, planned, status, color, note, daysLeft, reached, perWeek, remaining };
}

// ─── METRIC ANALYSIS ─────────────────────────────────────────────────────────

export function analyseMetric({ label, curr, prev, first, start, target, targetDate, goodDirection, unit, now }) {
  if (curr == null) return null;

  const lines = [];
  const delta = prev != null ? +(curr - prev).toFixed(1) : null;
  const total = first != null ? +(curr - first).toFixed(1) : null;

  if (delta === null) {
    lines.push(`First recorded ${label.toLowerCase()} reading. The next scan will show movement.`);
  } else if (delta === 0) {
    lines.push(`No change since the last scan — holding at ${curr}${unit}.`);
  } else {
    const dir = delta > 0 ? "up" : "down";
    const helping = delta * goodDirection > 0;
    lines.push(`${helping ? "Moving the right way" : "Moving against your goal"} — ${dir} ${Math.abs(delta)}${unit} since the last scan.`);
  }

  if (total !== null && total !== 0 && first !== prev) {
    lines.push(`${total > 0 ? "Up" : "Down"} ${Math.abs(total)}${unit} in total since your first scan.`);
  }

  let progress = null;
  if (target != null) {
    const remaining = +(target - curr).toFixed(1);
    const reached = remaining * goodDirection <= 0;

    if (reached) {
      lines.push(`Target of ${target}${unit} reached.`);
      progress = 100;
    } else {
      lines.push(`${Math.abs(remaining)}${unit} to go to reach ${target}${unit}.`);
      // Signed: moving away from the target is 0%, not progress. Measured from
      // the goal's starting value when given, else the first reading.
      const base = start != null ? start : first;
      if (base != null && target !== base) {
        progress = Math.max(0, Math.min(100, ((curr - base) / (target - base)) * 100));
      }
      if (targetDate) {
        const weeksLeft = (new Date(targetDate).getTime() - (now ?? Date.now())) / (86400000 * 7);
        if (weeksLeft > 0.5) {
          lines.push(`Needs about ${(Math.abs(remaining) / weeksLeft).toFixed(2)}${unit} per week to land on time.`);
        } else if (weeksLeft > 0) {
          lines.push(`Target date is this week.`);
        } else {
          lines.push(`Target date has passed — worth resetting it.`);
        }
      }
    }
  }

  return { lines, delta, total, progress };
}

// ─── EVIDENCE BASE ───────────────────────────────────────────────────────────
// Every number the coach uses comes from one of these. Shown in the app too.
export const SOURCES = {
  helms2014: "Helms, Aragon & Fitschen (2014). Evidence-based recommendations for natural bodybuilding contest preparation. J Int Soc Sports Nutr 11:20",
  iraki2019: "Iraki et al. (2019). Nutrition recommendations for bodybuilders in the off-season. Sports 7(7):154",
  morton2018: "Morton et al. (2018). Protein supplementation and resistance training gains: meta-analysis. Br J Sports Med 52:376–384",
  barakat2020: "Barakat et al. (2020). Body recomposition: can trained individuals build muscle and lose fat at the same time? Strength Cond J 42(5)",
  katch: "Katch–McArdle resting energy equation (370 + 21.6 × fat-free mass)",
  energy7700: "~7,700 kcal per kg of body-mass change (classic approximation; real-world adjustment is iterative)",
};

// Goal types the user picks in the goal form.
export const GOAL_TYPES = [
  { value: "cut", label: "Lose fat" },
  { value: "build", label: "Build muscle" },
  { value: "recomp", label: "Recomposition (lose fat + build muscle)" },
];

// Weekly body-weight change bands, % of body weight per week.
// cut: 0.5–1.0 %/wk loss to retain muscle (Helms 2014)
// build: 0.25–0.5 %/wk gain for novice–intermediate lifters (Iraki 2019)
// recomp: roughly stable weight — maintenance to a small deficit (Barakat 2020)
export const RATE_BANDS = {
  cut: { min: -1.0, max: -0.5, source: "helms2014" },
  build: { min: 0.25, max: 0.5, source: "iraki2019" },
  recomp: { min: -0.5, max: 0.1, source: "barakat2020" },
};

// Changes smaller than these, between two InBody scans, are treated as
// measurement noise (hydration, food, time of day move BIA readings).
export const NOISE = { smmKg: 0.5, fmKg: 1.0 };

const KCAL_PER_KG = 7700;
const DAY_MS = 86400000;
const round50 = (n) => Math.round(n / 50) * 50;
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
const dayMs = (d) => new Date(d + "T00:00:00Z").getTime();

// Protein range in grams/day for a goal type.
// cut / recomp with a known fat-free mass: 2.3–3.1 g/kg FFM (Helms 2014, energy deficit)
// otherwise: 1.6–2.2 g/kg body weight (Morton 2018; Iraki 2019)
export function proteinRange(goalType, weight, ffm) {
  if (!weight) return null;
  if ((goalType === "cut" || goalType === "recomp") && ffm) {
    return { low: Math.round(ffm * 2.3), high: Math.round(ffm * 3.1), basis: "2.3–3.1 g/kg fat-free mass", source: "helms2014" };
  }
  return { low: Math.round(weight * 1.6), high: Math.round(weight * 2.2), basis: "1.6–2.2 g/kg body weight", source: goalType === "build" ? "iraki2019" : "morton2018" };
}

// Map goal type → calorie direction used by the calculator.
export const directionFor = (goalType) =>
  goalType === "cut" ? "lose" : goalType === "build" ? "gain" : goalType === "recomp" ? "recomp" : "maintain";

// Starting-point calorie estimate. The coach then corrects it from real results.
export function calcCalories({ weight, height, age, gender, activity, dayBurn, burnKcal, ffm, goalDirection, targetWeight, targetDate, now }) {
  if (!weight) return null;

  let bmr, bmrMethod;
  if (ffm) {
    bmr = 370 + 21.6 * ffm; // Katch–McArdle, uses InBody fat-free mass
    bmrMethod = "Katch–McArdle (from your InBody fat-free mass)";
  } else if (height && age) {
    bmr = gender === "female"
      ? 10 * weight + 6.25 * height - 5 * age - 161
      : 10 * weight + 6.25 * height - 5 * age + 5;
    bmrMethod = "Mifflin–St Jeor";
  } else {
    return null;
  }

  const activityMap = { sedentary: 1.2, light: 1.375, moderate: 1.55, active: 1.725, veryActive: 1.9 };
  const tdeeFormula = bmr * (activityMap[activity] || 1.55);

  // dayBurn = your logged whole-day total (Apple Watch active + resting).
  // Wrist devices misjudge energy, so it is blended with the formula rather than trusted alone.
  const measured = dayBurn || null;
  const tdee = measured
    ? Math.round(tdeeFormula * 0.6 + measured * 0.4)
    : burnKcal
      ? Math.round(tdeeFormula * 0.6 + (bmr * 1.2 + burnKcal) * 0.4)
      : Math.round(tdeeFormula);

  // Deficit / surplus sized from the evidence-based weekly rate, not a fixed number.
  let adjustment = 0;
  let ratePct = 0;
  if (goalDirection === "lose") {
    ratePct = 0.75; // middle of 0.5–1.0 %/wk
    if (targetWeight && targetDate) {
      const weeksLeft = Math.max(1, (new Date(targetDate).getTime() - (now ?? Date.now())) / (DAY_MS * 7));
      const needed = ((weight - targetWeight) / weeksLeft / weight) * 100;
      if (needed > 0) ratePct = clamp(needed, 0.5, 1.0);
    }
    adjustment = -round50((weight * ratePct / 100) * KCAL_PER_KG / 7);
  } else if (goalDirection === "gain") {
    ratePct = 0.375; // middle of 0.25–0.5 %/wk
    adjustment = round50((weight * ratePct / 100) * KCAL_PER_KG / 7);
  } else if (goalDirection === "recomp") {
    adjustment = -250; // small deficit; large deficits blunt muscle gain
  }

  const goalType = goalDirection === "lose" ? "cut" : goalDirection === "gain" ? "build" : goalDirection === "recomp" ? "recomp" : null;
  const pr = proteinRange(goalType, weight, ffm) || { low: Math.round(weight * 1.6), high: Math.round(weight * 2.2) };
  const target = tdee + adjustment;
  const protein = Math.round((pr.low + pr.high) / 2);
  const fat = Math.round(weight * 0.9); // inside 0.5–1.5 g/kg (Iraki 2019)
  const carbs = Math.max(0, Math.round((target - protein * 4 - fat * 9) / 4));

  return { tdee, target, adjustment, ratePct, protein, proteinRange: pr, fat, carbs, bmr: Math.round(bmr), bmrMethod };
}

// ─── GOAL BASELINE ───────────────────────────────────────────────────────────

// The goal's own start date. Older goals have none, so fall back to when the
// goal was saved — never to the first reading ever logged, which is what made
// pace compare months of old progress against the new goal's clock.
export function goalStartDate(goal) {
  if (!goal) return null;
  return normalizeDate(goal.start_date) || normalizeDate(goal.created_at) || null;
}

// The goal in use: the one saved last. A row without a save time counts from the
// end of the day it starts on.
export function newestGoal(rows) {
  const at = (g) => Date.parse(g.created_at || "") || Date.parse(`${normalizeDate(g.start_date)}T23:59:59Z`) || 0;
  return (rows || []).filter(Boolean).reduce((best, g) => {
    if (!best) return g;
    const d = at(g) - at(best);
    return d > 0 || (d === 0 && String(g.start_date || "") > String(best.start_date || "")) ? g : best;
  }, null);
}

const savedAt = (r) => Date.parse(r?.created_at || "") || 0;

// The ids to delete once a new goal is in use: every one saved before it. null while the new
// one isn't there: then the goal before it is still the one in use and nothing may be deleted.
export function goalsToDelete(rows, newId) {
  const now = newId != null && (rows || []).find((g) => String(g.id) === String(newId));
  return now ? rows.filter((g) => g.id != null && g !== now && savedAt(g) <= savedAt(now)).map((g) => g.id) : null;
}

// ── A new goal starts empty ──
// It counts only the readings saved with it or after it, whatever their dates: readings of the
// goal before it can be from after its start date, and still aren't its own. The database has no
// column to say so; the time the goal is saved at says it, in its thousandths of a second:
// EMPTY for a new goal, SAME for a change to the one in use.
const EMPTY = 417, SAME = 418;
const marked = (goal, ms) => new RegExp(`\\.${ms}0*(?!\\d)`).test(String(goal?.created_at || ""));
const markedTime = (after, ms) => new Date(Math.floor(Math.max(Date.now(), after) / 1000) * 1000 + 1000 + ms).toISOString();
export const startsEmpty = (goal) => marked(goal, EMPTY);
// A time to save a goal at, later than now and than `after` (ms): for a new one, and for a change to the one in use.
export const newGoalTime = (after = 0) => markedTime(after, EMPTY);
export const goalTime = (after = 0) => markedTime(after, SAME);

// 1.23.0 had "New goal" without this: the old goal's readings from after the start date came
// back. What it saved (no mark, that day or night) is a new goal when nothing is left of the one
// before it, or when both the date and the numbers are others.
const FIRST_NEW = [Date.parse("2026-12-23T07:50:00Z"), Date.parse("2026-12-24T12:00:00Z")];
const wants = (g) => String([coerceNumber(g.target_weight), coerceNumber(g.target_body_fat), coerceNumber(g.target_muscle_kg)]);

// Since when readings count for the goal in use (ms), or null for all of them. Changes to a goal
// are saved as rows of their own, so it is the last new one up to it. `kept` { id, at }: noted
// on this phone when the database didn't take the time it was given.
export function bornAt(goals, goal, kept) {
  if (!goal) return null;
  const line = [...(goals || []).filter((g) => g.id !== goal.id && savedAt(g) <= savedAt(goal)), goal].sort((a, b) => savedAt(a) - savedAt(b));
  const born = line.map((g, i) => {
    const at = savedAt(g), was = line[i - 1];
    if (kept && g.id != null && String(kept.id) === String(g.id)) return kept.at;
    if (startsEmpty(g)) return at;
    return !marked(g, SAME) && at >= FIRST_NEW[0] && at < FIRST_NEW[1] && (!was || (wants(was) !== wants(g) && normalizeDate(was.target_date) !== normalizeDate(g.target_date))) ? at - 20000 : 0;
  });
  return Math.max(0, ...born) || null;
}
// The rows saved since then. One without a save time counts from that day on.
export const savedSince = (rows, born) => (!born ? rows || [] : (rows || []).filter((r) => (savedAt(r) ? savedAt(r) > born : normalizeDate(r?.date) >= new Date(born).toISOString().slice(0, 10))));
// When the last of these rows was saved (ms).
export const lastSaved = (...lists) => lists.flat().reduce((t, r) => Math.max(t, savedAt(r)), 0);

// "Start my goal from this reading" saves the same goal again with another start. The earliest
// day it counted from before that, or null. Another goal's readings are never this one's.
export function movedFrom(goals, goal, scans) {
  const what = (g) => `${wants(g)} ${normalizeDate(g.target_date)}`;
  return (goal && (goals || []).filter((g) => g.id !== goal.id && what(g) === what(goal)).map((g) => countsFrom(g, scans)).filter(Boolean).sort()[0]) || null;
}

// The reading closest to a date (ties → the earlier one). That value is the
// goal's starting point for pace.
export function baselineAt(series, field, date) {
  const pts = (series || [])
    .filter((p) => p && normalizeDate(p.date) && coerceNumber(p[field]) != null)
    .map((p) => ({ date: normalizeDate(p.date), value: coerceNumber(p[field]) }))
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  if (!pts.length) return null;
  if (!date) return pts[0];
  const target = dayMs(date);
  let best = pts[0], bestGap = Infinity;
  for (const p of pts) {
    const gap = Math.abs(dayMs(p.date) - target);
    if (gap < bestGap || (gap === bestGap && p.date < best.date)) { best = p; bestGap = gap; }
  }
  return best;
}

// Oldest first; on the same day, the one saved last comes last.
export const byDay = (a, b) => {
  const x = normalizeDate(a.date), y = normalizeDate(b.date);
  return x < y ? -1 : x > y ? 1 : (Date.parse(a.created_at || "") || 0) - (Date.parse(b.created_at || "") || 0);
};

// The day a goal counts from: its start date. A scan entered after the goal was saved,
// but taken up to two weeks before that date, belongs to it too: the goal then counts
// from that scan. Whatever is entered for a goal shows in it.
const BEFORE_START = 14;
export function countsFrom(goal, scans) {
  const start = goalStartDate(goal), saved = Date.parse(goal?.created_at || "");
  if (!start || !saved) return start;
  return (scans || []).reduce((from, s) => {
    const d = normalizeDate(s?.date);
    return d && d < from && dayMs(start) - dayMs(d) <= BEFORE_START * DAY_MS && Date.parse(s.created_at || "") > saved ? d : from;
  }, start);
}

// The same scan entered twice is one scan: first under the day it was entered, then again
// under the earlier day it was taken. It counts on that earlier day. (The same numbers under
// a later day stay a reading of their own: nobody's entry disappears on a guess.)
// The first one and its weigh-in are left out everywhere; `copies` on the scan that stays
// names their rows, so they are removed together with it.
export function countOnce(weights, scans) {
  const at = (r) => Date.parse(r.created_at || ""), day = (r) => normalizeDate(r?.date), nums = (s) => [coerceNumber(s.weight), coerceNumber(s.body_fat), scanMuscleKg(s)];
  const list = (scans || []).filter((s) => day(s) && nums(s)[0] != null && (nums(s)[1] != null || nums(s)[2] != null))
    .sort((a, b) => at(a) - at(b) || (day(a) < day(b) ? 1 : -1));   // as they were saved; not known: the earlier date last
  const over = new Map();   // a scan → the one entered in its place
  list.forEach((s, i) => {
    const first = list.slice(0, i).reverse().find((x) => !over.has(x) && day(x) > day(s) && String(nums(x)) === String(nums(s)) && dayMs(day(x)) - dayMs(day(s)) <= BEFORE_START * DAY_MS);
    if (first) over.set(first, s);
  });
  if (!over.size) return { weights, inbody: scans };
  const twins = new Map();   // the weigh-in saved with each of them
  for (const [s] of over) twins.set(s, (weights || []).filter((w) => day(w) === day(s) && coerceNumber(w.weight) === nums(s)[0] && !(Math.abs(at(w) - at(s)) > 10 * 60000)));
  const gone = new Set([...twins.values()].flat());
  const copies = (s) => [...over].filter(([, by]) => by === s).flatMap(([x]) => [{ table: "inbody_scans", id: x.id, date: day(x) }, ...twins.get(x).map((w) => ({ table: "weight_entries", id: w.id, date: day(w) })), ...copies(x)]);
  return {
    weights: (weights || []).filter((w) => !gone.has(w)),
    inbody: scans.filter((s) => !over.has(s)).map((s) => { const c = copies(s); return c.length ? { ...s, copies: c } : s; }),
  };
}

// The readings as they are thought of: one a day, newest first, with the day's weight (from a
// weigh-in or the scan, whichever was saved last) and its scan's body fat and muscle. `rows`
// is everything saved for that day (copies too).
export function dayReadings(weights, scans) {
  const days = new Map();
  const on = (date) => { if (!days.has(date)) days.set(date, { date, weight: null, source: null, bodyFat: null, muscle: null, scan: false, scanWeight: null, copyOf: [], rows: [], savedAt: null }); return days.get(date); };
  const saved = (r, table, row) => {
    if (row.id != null) r.rows.push({ table, id: row.id });
    const at = Date.parse(row.created_at || ""); if (at > (r.savedAt || 0)) r.savedAt = at;
  };
  mergeWeightSeries(weights, scans).forEach((p) => { Object.assign(on(normalizeDate(p.date)), { weight: p.weight, source: p.source }); });
  withMuscleKg(scans).filter((s) => normalizeDate(s?.date)).sort(byDay).forEach((s) => {
    const r = on(normalizeDate(s.date));
    Object.assign(r, { scan: true, scanWeight: coerceNumber(s.weight), bodyFat: coerceNumber(s.body_fat), muscle: coerceNumber(s.muscle_kg) });
    saved(r, "inbody_scans", s);
    (s.copies || []).forEach(({ table, id, date }) => { r.rows.push({ table, id }); if (!r.copyOf.includes(date)) r.copyOf.push(date); });
  });
  (weights || []).forEach((w) => { const d = normalizeDate(w?.date); if (d && days.has(d)) saved(days.get(d), "weight_entries", w); });
  return [...days.values()].sort((a, b) => (a.date < b.date ? 1 : -1));
}

// The reading a goal starts from: of those there were when it was saved, the one closest to
// its start date. A reading taken later never takes its place, not even a day later: that
// would hide what the goal began with. Only when the last one was over two weeks old does
// the next reading become the start.
export function startReading(series, field, goal) {
  const start = goalStartDate(goal);
  const near = baselineAt(series, field, start);
  if (!near || !start) return near;
  const saved = normalizeDate(goal?.created_at);
  const until = saved && saved > start ? saved : start;
  if (near.date <= until) return near;
  const before = baselineAt(series.filter((p) => normalizeDate(p?.date) <= until), field, start);
  return before && dayMs(start) - dayMs(before.date) <= BEFORE_START * DAY_MS ? before : near;
}

// ─── GOAL PROGRESS (one source for every screen) ────────────────────────────
// Weight, body fat and Muscle Mass progress against the goal. Today's rings and
// pace bars and the InBody tab all read this, so they can never disagree.
// - Start value: the reading closest to the day it counts from (see countsFrom, startReading).
// - `points` holds that reading and the ones after it: nothing from before the goal
//   counts. `history` holds every reading, for the two-week report.
// - Pace clock starts at the goal start, or at that first reading if it came later.
// - Progress is judged at the date of the latest reading (see computePace).
// - The Muscle Mass target is converted with the same weight everywhere.
export function goalTracks({ goal, weights, scans, now = Date.now() }) {
  const weightSeries = mergeWeightSeries(weights, scans);
  const scanSeries = withMuscleKg(scans)
    .filter((s) => normalizeDate(s?.date))
    .sort(byDay);
  const goalStart = countsFrom(goal, scans), counted = goal && { ...goal, start_date: goalStart };
  const latestWeight = weightSeries.length ? weightSeries[weightSeries.length - 1].weight : null;

  const track = (key, label, unit, series, field, target, direction) => {
    let pts = series.filter((p) => coerceNumber(p[field]) != null);
    let otherKind = 0;
    if (field === "muscle_kg" && pts.length) {
      const kind = pts[pts.length - 1].muscle_kind;
      const same = pts.filter((p) => p.muscle_kind === kind);
      otherKind = pts.length - same.length;
      pts = same;
    }
    pts = pts.filter((p, i) => normalizeDate(pts[i + 1]?.date) !== normalizeDate(p.date));   // one a day: the last saved
    const base = startReading(pts, field, counted);
    const history = pts;
    if (base && goalStart) pts = pts.filter((p) => normalizeDate(p.date) >= base.date);
    const last = pts[pts.length - 1], prev = pts[pts.length - 2];
    const curr = last ? coerceNumber(last[field]) : null;
    const dir = typeof direction === "function" ? direction(base?.value) : direction;
    const startDate = base && goalStart && base.date > goalStart ? base.date : goalStart;
    const pace = curr != null && target != null && goal?.target_date
      ? computePace({ curr, start: base?.value, target, startDate, targetDate: goal.target_date, goodDirection: dir, currDate: last.date, now })
      : null;
    return {
      key, label, unit, field, points: pts, history, otherKind, curr, currDate: last?.date || null,
      prev: prev ? coerceNumber(prev[field]) : null,
      start: base?.value ?? null, startDate, target, targetDate: goal?.target_date || null, direction: dir, pace,
    };
  };

  return {
    goalStart,
    weight: track("weight", "Weight", "kg", weightSeries, "weight", coerceNumber(goal?.target_weight), (s) => weightDirection(goal, s)),
    bodyFat: track("bodyFat", "Body fat", "%", scanSeries, "body_fat", coerceNumber(goal?.target_body_fat), -1),
    muscle: track("muscle", "Muscle Mass", "kg", scanSeries, "muscle_kg", goalMuscleKg(goal, latestWeight), 1),
  };
}

// ─── INBODY-DRIVEN COACH ─────────────────────────────────────────────────────

// Absolute tissue masses. Muscle % rises when fat drops even if no muscle is
// gained, so the coach judges muscle in kg, not %.
export function composition(scan) {
  const weight = coerceNumber(scan?.weight);
  if (weight == null) return null;
  const bf = coerceNumber(scan?.body_fat);
  const smmPct = coerceNumber(scan?.muscle_mass);
  const storedKg = coerceNumber(scan?.smm_kg);
  const fm = bf != null ? +(weight * bf / 100).toFixed(2) : null;
  return {
    date: normalizeDate(scan.date),
    weight, bf, smmPct, fm,
    ffm: fm != null ? +(weight - fm).toFixed(2) : null,
    smmKg: storedKg != null ? storedKg : smmPct != null ? +(weight * smmPct / 100).toFixed(2) : null,
    muscleKind: muscleKind(scan),
  };
}

// Weekly weight trend from a least-squares line over recent weigh-ins —
// averages out day-to-day water swings (Iraki 2019: use weekly averages).
export function weightTrend(series, now = Date.now(), windowDays = 28) {
  const since = now - windowDays * DAY_MS;
  const pts = (series || [])
    .map((p) => ({ t: dayMs(normalizeDate(p?.date) || ""), w: coerceNumber(p?.weight) }))
    .filter((p) => isFinite(p.t) && p.w != null && p.t >= since && p.t <= now + DAY_MS);
  if (pts.length < 3) return null;
  const span = (Math.max(...pts.map((p) => p.t)) - Math.min(...pts.map((p) => p.t))) / DAY_MS;
  if (span < 10) return null;
  const n = pts.length;
  const mt = pts.reduce((a, p) => a + p.t, 0) / n;
  const mw = pts.reduce((a, p) => a + p.w, 0) / n;
  let num = 0, den = 0;
  for (const p of pts) { num += (p.t - mt) * (p.w - mw); den += (p.t - mt) ** 2; }
  if (!den) return null;
  const kgPerWeek = (num / den) * DAY_MS * 7;
  return { kgPerWeek: +kgPerWeek.toFixed(2), points: n, spanDays: Math.round(span) };
}

const step = (gapKgPerWeek) => clamp(round50(Math.abs(gapKgPerWeek) * KCAL_PER_KG / 7), 100, 300);

// Reads the scans + weigh-ins against the goal type and says what to change.
// Output is plain data; the UI renders it.
export function coachAnalysis({ goalType, goal, scans, weights, now = Date.now() }) {
  const type = goalType || goal?.goal_type || null;
  const sorted = (scans || [])
    .map(composition).filter(Boolean)
    .filter((c) => c.date)
    .sort((a, b) => (a.date < b.date ? -1 : 1));
  if (!sorted.length) return { status: "no-data", findings: [], actions: [], kcalAdjust: 0, sourcesUsed: [] };

  const L = sorted[sorted.length - 1];
  // Compare against a scan at least 2 weeks older — closer scans are mostly noise.
  const P = [...sorted].reverse().find((c) => dayMs(L.date) - dayMs(c.date) >= 14 * DAY_MS) || null;
  const days = P ? Math.round((dayMs(L.date) - dayMs(P.date)) / DAY_MS) : null;

  const findings = [];
  const actions = [];
  const used = new Set();
  let kcalAdjust = 0;

  if (!type) {
    return {
      status: "no-goal", findings: [{ tone: "info", text: "Pick a goal type in Weight → Set your targets so the analysis knows what to optimise for." }],
      actions: [], kcalAdjust: 0, latest: L, prev: P, sourcesUsed: [],
    };
  }

  const band = RATE_BANDS[type];
  used.add(band.source);

  // ── Weight trend vs the evidence band (and vs the goal date, for a cut) ──
  const series = mergeWeightSeries(weights, scans);
  let trend = weightTrend(series, now);
  let trendSource = "weigh-ins";
  if (!trend && P) {
    trend = { kgPerWeek: +((L.weight - P.weight) / (days / 7)).toFixed(2), points: 2, spanDays: days };
    trendSource = "scans";
  }
  const ratePct = trend ? +((trend.kgPerWeek / L.weight) * 100).toFixed(2) : null;

  let minPct = band.min, maxPct = band.max;
  if (type === "cut" && goal?.target_weight != null && goal?.target_date) {
    const weeksLeft = (dayMs(normalizeDate(goal.target_date)) - now) / (DAY_MS * 7);
    if (weeksLeft > 0) {
      const neededPct = ((goal.target_weight - L.weight) / weeksLeft / L.weight) * 100; // negative for loss
      if (neededPct < band.min) {
        const weeksAtMax = ((L.weight - goal.target_weight) / (L.weight * 0.0075));
        const d = new Date(now + weeksAtMax * 7 * DAY_MS).toISOString().slice(0, 10);
        findings.push({ tone: "warn", text: `Reaching ${goal.target_weight} kg by ${normalizeDate(goal.target_date)} needs ${Math.abs(neededPct).toFixed(1)}%/week — faster than the 1%/week ceiling for keeping muscle. A realistic date at 0.75%/week is around ${d}.` });
        actions.push({ kind: "goal", text: `Move the target date to around ${d} rather than cutting harder.` });
      } else if (neededPct < band.max) {
        maxPct = Math.max(band.min, neededPct); // needs faster than 0.5%/wk to land on time
      }
    }
  }

  const fmtPct = (x) => `${x > 0 ? "+" : ""}${x.toFixed(2)}%`;
  const kgWk = (pct) => (pct / 100) * L.weight;

  if (ratePct == null) {
    findings.push({ tone: "info", text: "Not enough weigh-ins to read a trend yet. Weigh in at least 3 times across 2 weeks (same time, morning, before food)." });
  } else {
    const bandTxt = `${band.min}% to ${band.max}% per week`;
    const where = `Weight is changing ${fmtPct(ratePct)} per week (${trend.kgPerWeek > 0 ? "+" : ""}${trend.kgPerWeek} kg, from ${trendSource}).`;

    if (type === "cut") {
      if (ratePct > maxPct) {
        const gap = kgWk(maxPct - ratePct); // kg/wk short of the slowest acceptable loss
        const s = step(gap);
        kcalAdjust = -s;
        findings.push({ tone: "warn", text: `${where} That is slower than the ${Math.abs(maxPct).toFixed(2)}%/week needed (evidence band ${bandTxt}).` });
        actions.push({ kind: "calories", text: `Eat about ${s} kcal/day less than you do now — preferably from carbs or fat, not protein. Re-check after 2 weeks.` });
      } else if (ratePct < band.min) {
        findings.push({ tone: "warn", text: `${where} That is faster than 1%/week, where muscle loss becomes likely.` });
        kcalAdjust = 150;
        actions.push({ kind: "calories", text: "Add about 150 kcal/day to slow the loss to under 1%/week." });
      } else {
        findings.push({ tone: "ok", text: `${where} Inside the evidence band for fat loss while keeping muscle (${bandTxt}).` });
      }
    } else if (type === "build") {
      if (ratePct < band.min) {
        const s = step(kgWk(band.min - ratePct));
        kcalAdjust = s;
        findings.push({ tone: "warn", text: `${where} Below the ${band.min}%/week gain that supports muscle growth (${bandTxt}).` });
        actions.push({ kind: "calories", text: `Eat about ${s} kcal/day more than you do now. Re-check after 2 weeks.` });
      } else if (ratePct > band.max) {
        const s = step(kgWk(ratePct - band.max));
        kcalAdjust = -s;
        findings.push({ tone: "warn", text: `${where} Faster than ${band.max}%/week — the extra is mostly fat.` });
        actions.push({ kind: "calories", text: `Trim about ${s} kcal/day to slow the gain.` });
      } else {
        findings.push({ tone: "ok", text: `${where} Inside the evidence band for lean gain (${bandTxt}).` });
      }
    } else if (type === "recomp") {
      if (ratePct < band.min) {
        findings.push({ tone: "warn", text: `${where} That is a real cut, not a recomposition — muscle gain stalls in larger deficits.` });
        kcalAdjust = 150;
        actions.push({ kind: "calories", text: "Add about 150 kcal/day to bring weight closer to stable." });
      } else if (ratePct > band.max) {
        findings.push({ tone: "warn", text: `${where} Weight is climbing — recomposition works best at maintenance or a small deficit.` });
        kcalAdjust = -150;
        actions.push({ kind: "calories", text: "Eat about 150 kcal/day less." });
      } else {
        findings.push({ tone: "ok", text: `${where} Roughly stable, which suits recomposition.` });
      }
    }
  }

  // ── Body composition between scans (kg, not %) ──
  // Muscle is only compared between readings of the same kind (see muscleKind).
  const dSmm = P && L.smmKg != null && P.smmKg != null && L.muscleKind === P.muscleKind ? +(L.smmKg - P.smmKg).toFixed(2) : null;
  const dFm = P && L.fm != null && P.fm != null ? +(L.fm - P.fm).toFixed(2) : null;

  if (!P) {
    const nextIn = 14 - Math.round((now - dayMs(L.date)) / DAY_MS);
    findings.push({ tone: "info", text: `Body-composition changes need two scans at least 2 weeks apart.${nextIn > 0 ? ` Next useful scan in about ${nextIn} days.` : " Your next scan will unlock this."}` });
  } else {
    const smmTxt = dSmm == null ? null : `Muscle ${dSmm > 0 ? "+" : ""}${dSmm} kg`;
    const fmTxt = dFm == null ? null : `fat ${dFm > 0 ? "+" : ""}${dFm} kg`;
    const summary = [smmTxt, fmTxt].filter(Boolean).join(", ");
    if (summary) findings.push({ tone: "info", text: `${summary} over ${days} days (since ${P.date}). Judged in kg — muscle % can rise just because fat fell.` });

    const pr = proteinRange(type, L.weight, L.ffm);
    used.add(pr.source);

    const muscleDown = dSmm != null && dSmm <= -NOISE.smmKg;
    const muscleFlat = dSmm != null && dSmm < 0.25 && !muscleDown;
    const fatUp = dFm != null && dFm >= NOISE.fmKg;
    const fatFlat = dFm != null && dFm > -NOISE.fmKg && !fatUp;

    if (muscleDown) {
      findings.push({ tone: "bad", text: `Muscle dropped ${Math.abs(dSmm)} kg — beyond normal scan noise (±${NOISE.smmKg} kg).` });
      actions.push({ kind: "protein", text: `Raise protein to the top of ${pr.low}–${pr.high} g/day (${pr.basis}).` });
      actions.push({ kind: "training", text: "Keep lifting heavy with the same weekly volume — cutting training while dieting is the fastest way to lose muscle." });
      if (type === "cut" && kcalAdjust < 0) {
        // Losing muscle while weight is barely moving points at protein/training,
        // not the deficit — cutting harder now would make it worse.
        kcalAdjust = 0;
        for (let i = actions.length - 1; i >= 0; i--) if (actions[i].kind === "calories") actions.splice(i, 1);
        actions.push({ kind: "calories", text: "Hold calories where they are for now. Fix protein and training first, re-scan in 2–4 weeks, then cut further if weight is still slow." });
      } else if (type === "cut" && kcalAdjust === 0) {
        kcalAdjust = 100;
        actions.push({ kind: "calories", text: "Ease the deficit by about 100 kcal/day." });
      }
      if (type === "recomp" && kcalAdjust <= 0) { kcalAdjust = 150; actions.push({ kind: "calories", text: "Move to maintenance: about 150 kcal/day more." }); }
    }

    if ((type === "build" || type === "recomp") && muscleFlat && days >= 28) {
      findings.push({ tone: "warn", text: `Muscle hasn't moved meaningfully in ${days} days.` });
      actions.push({ kind: "protein", text: `Make sure protein reaches ${pr.low}–${pr.high} g/day (${pr.basis}) — spread over 3–6 meals.` });
      actions.push({ kind: "training", text: "On your main lifts, once a weight has been the same for about 4 weeks, add load or one set (progressive overload)." });
      if (type === "build" && kcalAdjust === 0) { kcalAdjust = 150; actions.push({ kind: "calories", text: "If protein is already there, add about 150 kcal/day." }); }
    }

    if (fatUp && (type === "build" || type === "recomp")) {
      findings.push({ tone: "warn", text: `Fat up ${dFm} kg — more than the muscle gained.` });
      if (kcalAdjust >= 0) { kcalAdjust = -150; actions.push({ kind: "calories", text: "Cut about 150 kcal/day to limit fat gain." }); }
    }

    if (type === "cut" && fatFlat && !muscleDown && days >= 21 && kcalAdjust === 0) {
      findings.push({ tone: "warn", text: `Fat mass barely moved in ${days} days.` });
      kcalAdjust = -150;
      actions.push({ kind: "calories", text: "Eat about 150 kcal/day less, and keep protein high." });
    }

    if (type === "recomp" && dFm != null && dFm <= -NOISE.fmKg && dSmm != null && dSmm >= 0.25) {
      findings.push({ tone: "ok", text: "Fat down and muscle up at the same time — recomposition is working. Keep everything as it is." });
    }
  }

  // Later rules refine earlier ones: keep only the final calorie instruction so
  // the advice never says "eat less" and "eat more" at the same time.
  const calIdx = actions.map((a, i) => (a.kind === "calories" ? i : -1)).filter((i) => i >= 0);
  calIdx.slice(0, -1).reverse().forEach((i) => actions.splice(i, 1));

  // Protein target always shown.
  const pr = proteinRange(type, L.weight, L.ffm);
  used.add(pr.source);
  if (!actions.some((a) => a.kind === "protein")) {
    actions.push({ kind: "protein", text: `Protein: ${pr.low}–${pr.high} g/day (${pr.basis}).` });
  }
  if (!actions.some((a) => a.kind === "calories")) {
    actions.push({ kind: "calories", text: "Calories: no change — keep doing what you're doing." });
  }
  if (actions.some((a) => a.kind === "calories" && /kcal\/day/.test(a.text))) used.add("energy7700");

  const tones = findings.map((f) => f.tone);
  const status = tones.includes("bad") ? "bad" : tones.includes("warn") ? "warn" : tones.includes("ok") ? "ok" : "info";

  return {
    status, findings, actions, kcalAdjust,
    latest: L, prev: P, days, trend, ratePct, band: { min: minPct, max: maxPct },
    protein: pr, sourcesUsed: [...used],
  };
}

// ─── AUTH / SESSION ──────────────────────────────────────────────────────────

// JWT payloads are base64url (uses - and _ , no padding). Plain atob() throws on
// those characters, which used to make the expiry check silently fail.
export function tokenExpiry(token) {
  if (!token || typeof token !== "string") return null;
  const part = token.split(".")[1];
  if (!part) return null;
  try {
    let b64 = part.replace(/-/g, "+").replace(/_/g, "/");
    while (b64.length % 4) b64 += "=";
    const json = typeof atob === "function"
      ? atob(b64)
      : Buffer.from(b64, "base64").toString("binary");
    const payload = JSON.parse(json);
    return typeof payload.exp === "number" ? payload.exp * 1000 : null;
  } catch {
    return null;
  }
}

// Refresh a little before the token actually dies, so a request never goes out
// with a token that expires in flight. Unknown expiry → treat as needing refresh.
export function tokenNeedsRefresh(token, now = Date.now(), marginMs = 2 * 60 * 1000) {
  const exp = tokenExpiry(token);
  if (exp == null) return true;
  return exp - now <= marginMs;
}

// A PostgREST / GoTrue response that failed because of the JWT itself
// (expired, not yet valid, malformed) rather than because of the data.
export function isJwtError(status, body) {
  const msg = `${body?.message || ""} ${body?.msg || ""} ${body?.error || ""} ${body?.error_code || ""} ${body?.code || ""}`;
  if (/PGRST30[0-9]/.test(msg)) return true;
  if (/jwt|bad_jwt|token/i.test(msg)) return true;
  return status === 401;
}

// The ONLY refresh failures that should end the session. Everything else —
// no network, a 5xx, rate limiting, a paused project — is temporary, and
// signing the user out for it is what made the app look like it had lost
// everything after a period of inactivity.
export function isFatalRefreshFailure(status, body) {
  if (status == null) return false;               // network error
  if (status >= 500 || status === 429) return false;
  const code = `${body?.error_code || ""} ${body?.error || ""} ${body?.code || ""}`;
  const msg = `${body?.error_description || ""} ${body?.msg || ""} ${body?.message || ""}`;
  if (/refresh_token_not_found|refresh_token_already_used|session_not_found|session_expired|invalid_grant|user_not_found/i.test(code)) return true;
  if (/invalid refresh token|refresh token not found|already used|session.*(expired|not found)/i.test(msg)) return true;
  return status === 400 || status === 401;
}

// ─── DATA LOADING ────────────────────────────────────────────────────────────

export const EMPTY_DATA = Object.freeze({
  weights: [], inbody: [], measurements: [], logs: [], sessions: [], goal: null,
});

// Merge a fresh load into what is already on screen. A table that failed to
// load keeps its previous rows — a failed request must never blank the screen.
export function mergeLoadedData(prev, results) {
  const base = prev || EMPTY_DATA;
  const pickRows = (r, fallback) => (Array.isArray(r) ? r : fallback);
  const goals = results?.goals;
  return {
    weights:      pickRows(results?.weights,      base.weights),
    inbody:       pickRows(results?.inbody,       base.inbody),
    measurements: pickRows(results?.measurements, base.measurements),
    logs:         pickRows(results?.logs,         base.logs),
    sessions:     pickRows(results?.sessions,     base.sessions),
    goal: Array.isArray(goals) ? (goals.length ? goals[0] : null) : base.goal,
  };
}

// Read a cached snapshot back defensively — a corrupted or old-shape cache
// should degrade to "no cache", never crash the app on launch.
export function parseCachedData(raw) {
  if (!raw || typeof raw !== "string") return null;
  try {
    const obj = JSON.parse(raw);
    if (!obj || typeof obj !== "object") return null;
    return mergeLoadedData(EMPTY_DATA, {
      weights: obj.weights, inbody: obj.inbody, measurements: obj.measurements,
      logs: obj.logs, sessions: obj.sessions,
      goals: obj.goal ? [obj.goal] : [],
    });
  } catch {
    return null;
  }
}

// ─── MUSCLE GROUPS ───────────────────────────────────────────────────────────

// Arms is split: biceps and triceps are trained on different days and with
// different movements, so one "Arms" bucket hid what was actually worked.
export const SESSION_MUSCLES = ["Chest", "Back", "Legs", "Shoulders", "Biceps", "Triceps", "Core", "Cardio"];
export const WORKOUT_MUSCLES = ["Chest", "Back", "Legs", "Shoulders", "Biceps", "Triceps", "Core"];

// Older sets were logged under "Arms". Keep that tab visible only while such
// sets exist, so history is never hidden by the rename. Sets saved under
// "Traps" (Evolve trains the traps on their own) get a tab after Shoulders the
// same way.
export function workoutMuscleTabs(logs) {
  const has = (m) => (logs || []).some((l) => l && l.muscle_group === m);
  const tabs = [...WORKOUT_MUSCLES];
  if (has("Traps")) tabs.splice(tabs.indexOf("Shoulders") + 1, 0, "Traps");
  if (has("Arms")) tabs.push("Arms");
  return tabs;
}

// ─── SESSIONS ────────────────────────────────────────────────────────────────

export function averageDailyBurn(sessions, days = 14, now) {
  const since = (now ?? Date.now()) - days * 86400000;
  const recent = (sessions || []).filter((s) => {
    const t = new Date(s.date).getTime();
    return isFinite(t) && t >= since && coerceNumber(s.kcal) != null;
  });
  if (!recent.length) return null;
  const total = recent.reduce((a, s) => a + (coerceNumber(s.kcal) || 0), 0);
  return Math.round(total / days);
}

export function weekSummary(sessions, now) {
  const since = (now ?? Date.now()) - 7 * 86400000;
  const inWeek = (sessions || []).filter((s) => {
    const t = new Date(s.date).getTime();
    return isFinite(t) && t >= since;
  });
  const day = averageDayBurn(sessions, 7, now);
  return {
    count: inWeek.length,
    minutes: Math.round(inWeek.reduce((a, s) => a + (coerceNumber(s.duration_min) || 0), 0)),
    kcal: Math.round(inWeek.reduce((a, s) => a + (coerceNumber(s.kcal) || 0), 0)),
    dayBurnAvg: day ? day.avg : null,
  };
}

// Whole-day energy (Apple Watch active + resting) logged with sessions.
// One value per date (the latest entry wins); averaged over the days logged.
export function averageDayBurn(sessions, days = 14, now) {
  const since = (now ?? Date.now()) - days * 86400000;
  const byDate = new Map();
  (sessions || []).forEach((s) => {
    const v = coerceNumber(s?.day_kcal);
    const d = normalizeDate(s?.date);
    if (v == null || v <= 0 || !d) return;
    const t = new Date(d + "T00:00:00").getTime();
    if (!isFinite(t) || t < since) return;
    byDate.set(d, v);
  });
  if (!byDate.size) return null;
  const vals = [...byDate.values()];
  return { avg: Math.round(vals.reduce((a, b) => a + b, 0) / vals.length), days: vals.length };
}

// The last 7 days, oldest first, marking the days with a logged session.
// Dates use the same UTC calendar as todayISO(), so "today" always matches.
export function weekStrip(sessions, now = Date.now()) {
  const trained = new Set((sessions || []).map((s) => normalizeDate(s?.date)).filter(Boolean));
  const out = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date(now - i * 86400000);
    const iso = d.toISOString().slice(0, 10);
    out.push({ date: iso, label: "SMTWTFS"[d.getUTCDay()], trained: trained.has(iso), today: i === 0 });
  }
  return out;
}

// ─── EXERCISES ───────────────────────────────────────────────────────────────

const exKey = (s) => String(s || "").trim().toLowerCase();

// Exercise names already used for a muscle group, most recent first.
export function exerciseNames(logs, muscle) {
  const seen = new Map();
  [...(logs || [])]
    .filter((l) => l && (!muscle || l.muscle_group === muscle) && String(l.exercise || "").trim())
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))
    .forEach((l) => { const k = exKey(l.exercise); if (!seen.has(k)) seen.set(k, String(l.exercise).trim()); });
  return [...seen.values()];
}

// What you did last time on an exercise and your heaviest set, so the next set
// can be filled from it (Hevy-style "previous" values).
export function exerciseHistory(logs, exercise, beforeDate = null) {
  const k = exKey(exercise);
  if (!k) return null;
  const rows = (logs || []).filter((l) => l && exKey(l.exercise) === k && coerceNumber(l.weight_kg) != null);
  if (!rows.length) return null;
  const earlier = beforeDate ? rows.filter((l) => l.date < beforeDate) : rows;
  const lastDate = earlier.reduce((m, l) => (l.date > m ? l.date : m), "");
  const last = lastDate ? earlier.filter((l) => l.date === lastDate).map((l) => ({ weight_kg: +l.weight_kg, reps: +l.reps })) : [];
  const best = rows.reduce((b, l) => (!b || +l.weight_kg > +b.weight_kg || (+l.weight_kg === +b.weight_kg && +l.reps > +b.reps) ? l : b), null);
  return { lastDate: lastDate || null, last, best: { weight_kg: +best.weight_kg, reps: +best.reps, date: best.date, id: best.id } };
}

// Ids of the sets that are each exercise's heaviest (ties → more reps, then earliest).
export function personalBestIds(logs) {
  const best = new Map();
  (logs || []).forEach((l) => {
    const k = exKey(l?.exercise);
    const w = coerceNumber(l?.weight_kg);
    if (!k || w == null) return;
    const b = best.get(k);
    const r = +l.reps || 0;
    if (!b || w > b.w || (w === b.w && r > b.r) || (w === b.w && r === b.r && l.date < b.date)) {
      best.set(k, { w, r, date: l.date, id: l.id });
    }
  });
  return new Set([...best.values()].map((b) => b.id));
}

// Total volume (kg × reps, summed over sets) per training day for one muscle
// group. One point per day — per-set points made the chart zig-zag.
export function dailyVolume(logs, muscle) {
  const byDate = new Map();
  (logs || []).forEach((l) => {
    if (!l || (muscle && l.muscle_group !== muscle)) return;
    const d = normalizeDate(l.date);
    const w = coerceNumber(l.weight_kg), r = coerceNumber(l.reps);
    if (!d || w == null || r == null) return;
    byDate.set(d, (byDate.get(d) || 0) + w * r);
  });
  return [...byDate.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([date, volume]) => ({ date, volume: Math.round(volume) }));
}

export function greeting(hour) {
  if (hour < 5) return "Good evening";
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}
