// What Home and the Goal page both say about the goal, in one place so they can't disagree.
import { fmtDate, fmtNum, joinList } from "./i18n.js";
import { arrival, addDays } from "./body.js";

export const KEYS = ["weight", "bodyFat", "muscle"];
export const LABEL = { weight: "mWeight", bodyFat: "mFat", muscle: "mMuscle" };
const BUCKET = { "On track": "ok", "Target reached": "done", "Slightly behind": "warn", Behind: "bad", "Wrong direction": "bad", "Date passed": "bad", "Just started": "early" };
const DAY = 86400000;
const ms = (iso) => new Date(String(iso).slice(0, 10) + "T00:00:00").getTime();

// Change since the reading before the latest one; green when it moves toward the goal.
export function sinceLast(tr) {
  const pts = tr?.points || [];
  if (tr?.curr == null || tr?.prev == null || pts.length < 2) return null;
  const d = Math.round((tr.curr - tr.prev) * 10) / 10;
  const dir = Math.sign(tr.direction || 0);
  const color = d === 0 || !dir ? "var(--sub)" : Math.sign(d) === dir ? "var(--ok)" : "var(--bad)";
  return { d, date: pts[pts.length - 2].date, color };
}

// The readings a goal counts, newest first, with only the numbers it counts: its starting weight
// may be from one day and its starting body fat from another, and a weigh-in between the two
// belongs to what was before. `since`: the day the goal counted from until its start was moved;
// readings from there are listed apart (`before`).
export function goalReadings(rows, tracks, since) {
  const from = Object.fromEntries(KEYS.map((k) => [k, tracks[k]?.points[0]?.date])), first = Object.values(from).filter(Boolean).sort()[0];
  const counted = rows.map((r) => ({ ...r, start: KEYS.some((k) => from[k] === r.date), ...Object.fromEntries(KEYS.map((k) => [k, from[k] && r.date >= from[k] ? r[k] : null])) }))
    .filter((r) => KEYS.some((k) => r[k] != null));
  return { counted, before: since && first ? rows.filter((r) => r.date < first && r.date >= since).slice(0, 2) : [] };
}

// Is there a pace to speak of yet? Not in a goal's first weeks (see judgedFrom).
export const judged = (tr) => !!tr?.pace && tr.pace.status !== "Just started";

// Traffic light for a goal's progress, judged against the time gone: green on pace, yellow a
// bit behind, red behind (or the wrong way). The first weeks are too early to call anyone
// behind, so there it stops at yellow.
export const paceColor = (p) => {
  if (!p) return null;
  if (p.color !== "neutral") return p.color;
  return !p.away && (!p.elapsed || p.progress / p.elapsed >= 0.95) ? "ok" : "warn";
};

// What a bar from start to goal shows, in words: how much of the way is done or, when it moved
// the other way, how far it is from the start. null with nothing but the starting point.
export function wayText(tr, t, unit) {
  const p = tr?.pace;
  if (!p || (tr.points || []).length < 2) return null;
  if (p.away) return t(tr.curr > tr.start ? "gcAbove" : "gcBelow", { v: `${fmtNum(p.away, 1)}${unit}` });
  return t("gcDone", { n: Math.round(p.progress) });
}

// The first day whose reading says something about the pace: two weeks in, or 15% of the
// way when that is later (the same rule as computePace). null when the goal ends before it.
export function judgedFrom(tr) {
  if (!tr?.startDate || !tr?.targetDate) return null;
  const date = addDays(tr.startDate, Math.max(14, Math.ceil(Math.round((ms(tr.targetDate) - ms(tr.startDate)) / DAY) * 0.15)));
  return date < tr.targetDate ? date : null;
}

// How it is going, in a sentence, and when all targets are reached at today's pace.
export function goalSummary({ tracks, goal, t, lang }) {
  if (KEYS.every((k) => tracks[k]?.curr == null)) return { text: t("sumEmpty"), eta: "" };   // a new goal starts empty
  const on = KEYS.filter((k) => tracks[k]?.pace), early = on.filter((k) => !judged(tracks[k]));
  if (on.length && early.length === on.length) {   // the first weeks: nothing to judge yet, and no reason to worry
    const from = on.map((k) => judgedFrom(tracks[k])).filter(Boolean).sort().pop();
    const first = on.every((k) => tracks[k].points.length < 2);
    return { text: [first && t("sumFirst"), from ? t(first ? "sumFrom" : "sumCalm", { date: fmtDate(from, lang) }) : !first && t("sumEarly", { list: joinList(on.map((k) => t(LABEL[k])), t) })].filter(Boolean).join(" "), eta: "" };
  }
  const buckets = { done: [], ok: [], warn: [], bad: [], early: [] };
  on.forEach((k) => buckets[BUCKET[tracks[k].pace.status] || "early"].push(t(LABEL[k])));
  const text = [["done", "sumDone"], ["ok", "sumOk"], ["warn", "sumWarn"], ["bad", "sumBad"], ["early", "sumEarly"]]
    .filter(([b]) => buckets[b].length).map(([b, key]) => t(key, { list: joinList(buckets[b], t) })).join(" ");

  const arr = KEYS.filter((k) => tracks[k]?.target != null && tracks[k]?.curr != null).map((k) => arrival(tracks[k]));
  if (!arr.length || !arr.every((a) => a && (a.reached || a.date))) return { text, eta: null };   // can't tell yet
  const dates = arr.filter((a) => !a.reached).map((a) => a.date).sort(), last = dates[dates.length - 1];
  if (!last || !goal?.target_date) return { text, eta: "" };
  const diff = Math.round((new Date(last) - new Date(goal.target_date)) / DAY);
  const when = Math.abs(diff) <= 3 ? t("etaOnTime") : diff > 0 ? t("etaLate", { n: diff }) : t("etaEarly", { n: -diff });
  return { text, eta: t("etaAll", { date: fmtDate(last, lang), when }) };
}

// "77 days left", or that the date has passed. null without a date.
export function daysLeft(goal, t, now = Date.now()) {
  if (!goal?.target_date) return null;
  const n = Math.ceil((ms(goal.target_date) - now) / DAY);
  return { n, text: n < 0 ? t("datePassed") : n === 1 ? t("oneDayLeft") : t("daysLeft", { n }) };
}
