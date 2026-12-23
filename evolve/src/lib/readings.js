// Saving body readings; used by the InBody form and by the goal's starting numbers.
import { sb } from "./api.js";
import { musclePercent } from "./core.js";

// Weight, body fat and Muscle Mass of one day. The weight also goes to the weigh-ins.
export async function saveScan({ userId, date, weight, bodyFat, muscleKg, quiet = false }) {
  const r = await sb.insert("inbody_scans", {
    user_id: userId, date, weight, body_fat: bodyFat,
    muscle_mass: muscleKg != null ? musclePercent(muscleKg, "kg", weight) : null,   // % kept for Gauge
    smm_kg: muscleKg,                                                               // the kg printed as "Muscle Mass"
  }, { optional: ["smm_kg"], quiet });
  if (!r.error) await sb.insert("weight_entries", { user_id: userId, date, weight }, { quiet: true });
  return r;
}
