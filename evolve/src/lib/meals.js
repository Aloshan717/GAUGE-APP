// EVOLVE — your frequent meals (name, calories, protein) for one-tap logging.
// No food database: just the meals you eat again and again. Kept on this phone.
import { store } from "./api.js";

const key = () => `evolve_meals_${store.json("evolve_user")?.id || "me"}`;
const norm = (s) => String(s || "").trim().toLowerCase();

// Most used first.
export const myMeals = () => [...(store.json(key()) || [])].sort((a, b) => (b.uses || 0) - (a.uses || 0) || a.name.localeCompare(b.name));
export function saveMeal({ name, kcal, protein }) {
  const n = String(name || "").trim();
  if (!n || !(kcal > 0 || protein > 0)) return false;
  const list = myMeals().filter((m) => norm(m.name) !== norm(n));
  const old = myMeals().find((m) => norm(m.name) === norm(n));
  list.push({ name: n, kcal: Math.round(kcal || 0), protein: Math.round(protein || 0), uses: old?.uses || 0 });
  store.setJson(key(), list.slice(-40));
  return true;
}
export function deleteMeal(name) { store.setJson(key(), myMeals().filter((m) => norm(m.name) !== norm(name))); }
export const usedMeal = (name) => store.setJson(key(), myMeals().map((m) => (norm(m.name) === norm(name) ? { ...m, uses: (m.uses || 0) + 1 } : m)));
