// Saving, correcting and deleting body readings: the InBody form, the goal's starting
// numbers and a reading opened from a list all go through here.
import { sb } from "./api.js";
import { musclePercent } from "./core.js";

// What is wrong with a reading's numbers (a text key), or null. A slipped finger (851 for
// 85.1) would bend every chart and the calorie target.
export function readingProblem({ weight, bodyFat, muscleKg }) {
  const off = (v, lo, hi) => v != null && (v < lo || v > hi);
  if (weight == null) return muscleKg != null ? "scanNeedWeight" : "scanNeedOne";
  return off(weight, 25, 350) || off(bodyFat, 2, 75) || off(muscleKg, 10, 200) || muscleKg >= weight ? "readingOff" : null;
}

// Weight, body fat and Muscle Mass of one day. The weight also goes to the weigh-ins.
export async function saveScan({ userId, date, weight, bodyFat, muscleKg, at = {}, quiet = false }) {
  const r = await sb.insert("inbody_scans", {
    user_id: userId, date, weight, body_fat: bodyFat,
    muscle_mass: muscleKg != null ? musclePercent(muscleKg, "kg", weight) : null,   // % kept for Gauge
    smm_kg: muscleKg,                                                               // the kg printed as "Muscle Mass"
    ...at,
  }, { optional: ["smm_kg", "created_at"], quiet });
  if (!r.error) await sb.insert("weight_entries", { user_id: userId, date, weight, ...at }, { optional: ["created_at"], quiet: true });
  return r;
}

// Delete everything saved for a reading: the scan, its weigh-in and any copies (see dayReadings).
export async function deleteReading(rows) {
  const done = await Promise.all(rows.map(({ table, id }) => sb.delete(table, id, { quiet: true })));
  return done.find((r) => r.error) || { error: null };
}

// Correct a reading's numbers or its day. The new one is saved first and only then is the
// old one deleted, so a lost connection never loses a reading (`left`: the old rows that are
// still there). It keeps the time it was first saved: correcting an old reading doesn't make it
// one that was entered for the goal (see countsFrom).
export async function changeReading({ userId, rows, savedAt, date, weight, bodyFat, muscleKg }) {
  const at = savedAt ? { created_at: new Date(savedAt + 1000).toISOString() } : {};
  const r = bodyFat == null && muscleKg == null
    ? await sb.insert("weight_entries", { user_id: userId, date, weight, ...at }, { optional: ["created_at"], quiet: true })
    : await saveScan({ userId, date, weight, bodyFat, muscleKg, at, quiet: true });
  if (r.error) return { error: r.error };
  const d = await deleteReading(rows);
  return d.error ? { error: d.error, left: rows } : { error: null };
}
