// EVOLVE — moving exercise clips.
//
// Drawings from the Open Exercises Dataset by Laurent Wu (CC BY 4.0),
// https://github.com/laurentwu/open-exercises-dataset, recoloured to the app's
// green by scripts/bake-moves.py. They live in gauge-project/public/moves and are
// served at /moves/<theme>/<clip>.webp, with a still first frame for lists.
//
// Every clip here was looked at from start to end. An exercise that is not listed
// has no clip that shows the same movement properly, so it keeps its photo.

// Raise this after changing a clip that is already live: browsers keep them for a month.
const V = 1;

// exercise id → clip id
export const MOVES = {
  // Chest · hpress
  bench_press: "barbell-bench-press", db_bench_press: "dumbbell-bench-press", machine_chest_press: "machine-chest-press", smith_bench_press: "smith-machine-bench-press", push_up: "push-up", neutral_db_press: "dumbbell-neutral-grip-bench-press", machine_bench_press: "machine-chest-press", cable_chest_press: "cable-standing-chest-press", wide_push_up: "wide-grip-push-up", incline_push_up: "incline-push-up", db_floor_press: "dumbbell-floor-press", decline_bench_press: "barbell-decline-bench-press", decline_db_press: "dumbbell-decline-bench-press", chest_dip: "chest-dip", wide_chest_press: "machine-chest-press", standing_cable_press: "cable-standing-chest-press", trx_push_up: "suspension-push-up", decline_machine_press: "machine-decline-chest-press", smith_decline_press: "smith-machine-decline-bench-press", svend_press: "plate-svend-press", converging_chest_press: "machine-chest-press", lying_chest_press_machine: "smith-machine-bench-press",
  // Chest · incline
  incline_db_press: "dumbbell-incline-bench-press", incline_machine_press: "machine-incline-chest-press", incline_bench_press: "barbell-incline-bench-press", incline_cable_fly: "cable-incline-fly", feet_up_push_up: "decline-push-up", hammer_incline_db_press: "dumbbell-incline-neutral-grip-bench-press", smith_incline_press: "smith-machine-incline-bench-press", incline_cable_press: "cable-incline-bench-press", incline_db_fly: "dumbbell-incline-fly", seated_incline_press_machine: "machine-incline-chest-press", incline_fly_machine: "pec-deck-fly",
  // Chest · fly
  cable_fly: "cable-lying-fly", pec_deck: "pec-deck-fly", db_fly: "dumbbell-fly", cable_crossover: "cable-high-to-low-fly", low_cable_crossover: "cable-low-to-high-fly", decline_db_fly: "dumbbell-decline-fly", cable_iron_cross: "cable-high-to-low-fly", seated_cable_fly_machine: "pec-deck-fly", one_arm_pec_deck: "pec-deck-fly",
  // Triceps · triceps
  rope_pushdown: "cable-rope-triceps-pushdown", overhead_cable_ext: "cable-overhead-triceps-extension", skull_crusher: "ez-bar-lying-behind-the-head-triceps-extension", db_overhead_ext: "dumbbell-overhead-triceps-extension", dip_machine: "machine-triceps-dip", bench_dip: "bench-dip", close_push_up: "close-grip-push-up", bar_pushdown: "cable-triceps-pushdown", reverse_pushdown: "cable-reverse-grip-triceps-pushdown", machine_triceps_ext: "machine-triceps-extension", db_kickback: "dumbbell-triceps-kickback", seated_triceps_press: "dumbbell-seated-overhead-triceps-extension", lying_db_triceps_ext: "dumbbell-lying-triceps-extension", cable_lying_triceps_ext: "cable-lying-triceps-extension", kneeling_cable_ext: "cable-kneeling-overhead-triceps-extension", overhead_bar_ext: "barbell-overhead-triceps-extension", close_grip_bench: "barbell-close-grip-bench-press", close_grip_db_press: "dumbbell-close-grip-bench-press", parallel_bar_dip: "triceps-dip", assisted_dip: "assisted-chest-dip", low_cable_triceps_ext: "cable-lying-triceps-extension", incline_cable_triceps_ext: "cable-incline-overhead-triceps-extension", smith_close_grip_bench: "smith-machine-close-grip-bench-press", overhead_triceps_machine: "dumbbell-seated-overhead-triceps-extension", lever_triceps_ext: "machine-triceps-extension",
  // Back · row
  seated_cable_row: "cable-seated-row", machine_row: "machine-seated-row", chest_supported_db_row: "dumbbell-incline-row", one_arm_db_row: "dumbbell-single-arm-row", barbell_row: "barbell-bent-over-row", inverted_row: "inverted-row", tbar_row: "barbell-t-bar-row", chest_supported_tbar: "machine-t-bar-row", one_arm_cable_row: "cable-seated-single-arm-row", two_db_row: "dumbbell-bent-over-row", incline_bench_pull: "barbell-incline-row", smith_row: "smith-machine-bent-over-row", underhand_bb_row: "barbell-reverse-grip-bent-over-row", trx_row: "suspension-row", high_row_machine: "machine-high-row", low_row_machine: "machine-seated-row", kneeling_high_row: "cable-kneeling-high-row", seated_row_machine: "machine-seated-row", wide_grip_row_machine: "machine-seated-row", one_arm_machine_row: "machine-seated-single-arm-row",
  // Back · vpull
  lat_pulldown: "lat-pulldown", close_grip_pulldown: "neutral-grip-lat-pulldown", assisted_pull_up: "assisted-pull-up", one_arm_pulldown: "cable-single-arm-lat-pulldown", pull_up: "pull-up", db_pullover: "dumbbell-pullover", vbar_pulldown: "neutral-grip-lat-pulldown", underhand_pulldown: "reverse-grip-lat-pulldown", chin_up: "chin-up", vbar_pull_up: "neutral-grip-pull-up", straight_arm_pulldown: "cable-straight-arm-pulldown", iso_pulldown: "machine-lat-pulldown", kneeling_one_arm_pulldown: "cable-kneeling-single-arm-high-row", mixed_grip_chin: "mixed-grip-pull-up", pullover_machine: "machine-pullover", wide_pulldown_machine: "machine-lat-pulldown", dual_handle_pulldown: "lat-pulldown", assisted_chin_up: "assisted-chin-up",
  // Shoulders · ohp
  db_shoulder_press: "dumbbell-seated-shoulder-press", machine_shoulder_press: "machine-shoulder-press", barbell_ohp: "barbell-overhead-press", arnold_press: "dumbbell-arnold-press", seated_bb_press: "barbell-seated-overhead-press", smith_shoulder_press: "smith-machine-seated-shoulder-press", leverage_shoulder_press: "machine-shoulder-press", standing_db_press: "dumbbell-shoulder-press", one_arm_db_press: "dumbbell-single-arm-shoulder-press", push_press: "barbell-push-press", handstand_push_up: "handstand-push-up", cable_shoulder_press_standing: "cable-shoulder-press", converging_shoulder_press: "machine-shoulder-press", neutral_shoulder_press_machine: "machine-shoulder-press",
  // Shoulders · lateral
  cable_lateral_raise: "cable-single-arm-lateral-raise", db_lateral_raise: "dumbbell-lateral-raise", seated_lateral_raise: "dumbbell-seated-lateral-raise", one_arm_lateral: "dumbbell-single-arm-lateral-raise", band_lateral_raise: "band-lateral-raise", lying_lateral_raise: "dumbbell-side-lying-lateral-raise", lateral_to_front: "dumbbell-lateral-to-front-raise", upright_bb_row: "barbell-upright-row", upright_cable_row: "cable-upright-row", lateral_raise_machine: "machine-lateral-raise", smith_upright_row: "smith-machine-upright-row", standing_lateral_machine: "machine-lateral-raise", low_pulley_lateral: "cable-single-arm-lateral-raise",
  // Shoulders · rear
  face_pull: "cable-face-pull", reverse_pec_deck: "reverse-pec-deck-fly", db_reverse_fly: "dumbbell-reverse-fly", cable_rear_fly: "cable-high-reverse-fly", lying_rear_raise: "dumbbell-lying-reverse-fly", rear_delt_row: "barbell-rear-delt-row", rope_rear_row: "cable-rear-delt-row", bent_cable_rear_raise: "cable-single-arm-bent-over-reverse-fly", cable_row_to_neck: "cable-seated-high-row", cable_external_rotation: "cable-standing-shoulder-external-rotation", rear_delt_row_machine: "cable-rear-delt-row", one_arm_reverse_pec_deck: "reverse-pec-deck-fly", rear_delt_pad_machine: "reverse-pec-deck-fly",
  // Shoulders · frontraise
  front_db_raise: "dumbbell-front-raise", front_cable_raise: "cable-front-raise", front_plate_raise: "plate-front-raise", incline_front_raise: "dumbbell-incline-front-raise",
  // Traps · shrug
  barbell_shrug: "barbell-shrug", db_shrug: "dumbbell-shrug", machine_shrug: "machine-shrug", cable_shrug: "cable-shrug", smith_shrug: "smith-machine-behind-the-back-shrug", calf_machine_shrug: "machine-gripless-shrug",
  // Traps · trapmid
  prone_t_raise: "dumbbell-incline-reverse-fly", band_pull_apart: "band-pull-apart", one_arm_t_raise: "dumbbell-lying-single-arm-reverse-fly", row_machine_squeeze: "dumbbell-decline-shrug",
  // Traps · traplow
  incline_y_raise: "dumbbell-incline-y-raise", cable_y_raise: "cable-y-raise", scap_pull_up: "scapular-pull-up", scap_pulldown: "scapular-pull-up", scaption: "dumbbell-scaption-raise",
  // Biceps · curl
  ez_curl: "ez-bar-curl", db_curl: "dumbbell-curl", cable_curl: "cable-curl", incline_db_curl: "dumbbell-incline-curl", hammer_curl: "dumbbell-hammer-curl", machine_preacher_curl: "machine-preacher-curl", barbell_curl: "barbell-curl", close_ez_curl: "ez-bar-close-grip-curl", concentration_curl: "dumbbell-concentration-curl", one_arm_cable_curl: "cable-single-arm-curl", machine_curl: "machine-biceps-curl", preacher_curl: "ez-bar-preacher-curl", db_preacher_curl: "dumbbell-single-arm-preacher-curl", cable_preacher_curl: "cable-preacher-curl", spider_curl: "ez-bar-spider-curl", prone_incline_curl: "dumbbell-spider-curl", drag_curl: "barbell-drag-curl", high_cable_curl: "cable-overhead-curl", overhead_cable_curl: "cable-overhead-curl", cross_body_hammer: "dumbbell-cross-body-hammer-curl", rope_hammer_curl: "cable-hammer-curl", incline_hammer_curl: "dumbbell-incline-hammer-curl", zottman_curl: "dumbbell-zottman-curl", reverse_bb_curl: "barbell-reverse-curl", reverse_cable_curl: "cable-reverse-curl", iso_preacher_curl: "machine-preacher-curl", standing_curl_machine: "machine-biceps-curl", bayesian_curl: "cable-bayesian-curl",
  // Legs · squat
  back_squat: "barbell-back-squat", hack_squat: "hack-squat", goblet_squat: "dumbbell-goblet-squat", bodyweight_squat: "bodyweight-squat", front_squat: "barbell-front-squat", smith_squat: "smith-machine-squat", db_squat: "dumbbell-squat", narrow_hack_squat: "close-stance-hack-squat", box_squat: "barbell-box-squat", sumo_db_squat: "dumbbell-sumo-squat", zercher_squat: "barbell-zercher-squat", pendulum_squat: "pendulum-squat", belt_squat: "belt-squat", v_squat: "hack-squat", reverse_hack_squat: "barbell-landmine-squat",
  // Legs · hinge
  romanian_deadlift: "barbell-romanian-deadlift", db_romanian_deadlift: "dumbbell-romanian-deadlift", back_extension: "back-extension", single_leg_bridge: "single-leg-glute-bridge", stiff_leg_deadlift: "barbell-stiff-leg-deadlift", single_leg_rdl: "dumbbell-single-leg-deadlift", cable_pull_through: "cable-pull-through", good_morning: "barbell-good-morning", deadlift: "barbell-deadlift", sumo_deadlift: "barbell-sumo-deadlift", trap_bar_deadlift: "trap-bar-deadlift", reverse_hyper: "reverse-hyperextension", floor_back_ext: "floor-back-extension", machine_deadlift: "machine-deadlift", back_extension_machine: "machine-back-extension",
  // Legs · legpress
  leg_press: "leg-press", smith_leg_press: "smith-machine-vertical-leg-press", horizontal_leg_press: "leg-press", single_leg_press: "single-leg-press", wide_leg_press: "wide-stance-leg-press",
  // Legs · lunge
  db_split_squat: "dumbbell-split-squat", db_lunge: "dumbbell-forward-lunge", smith_split_squat: "smith-machine-bulgarian-split-squat", walking_lunge: "walking-lunge", db_reverse_lunge: "dumbbell-reverse-lunge", bb_lunge: "barbell-forward-lunge", bb_walking_lunge: "barbell-walking-lunge", side_split_squat: "barbell-lateral-lunge", smith_reverse_lunge: "smith-machine-reverse-lunge",
  // Legs · glutes
  hip_thrust: "barbell-hip-thrust", glute_bridge: "barbell-glute-bridge", glute_kickback: "donkey-kick", cable_glute_kickback: "cable-glute-kickback", hip_thrust_machine: "machine-hip-thrust", glute_kickback_machine: "machine-glute-kickback", smith_hip_thrust: "smith-machine-hip-thrust",
  // Legs · legcurl
  lying_leg_curl: "lying-leg-curl", seated_leg_curl: "seated-leg-curl", nordic_curl: "nordic-hamstring-curl", glute_ham_raise: "glute-ham-raise", ball_leg_curl: "stability-ball-hamstring-curl", floor_glute_ham: "nordic-hamstring-curl", kneeling_leg_curl: "kneeling-leg-curl",
  // Legs · legext
  leg_extension: "leg-extension", single_leg_extension: "single-leg-extension", sissy_squat: "sissy-squat",
  // Legs · calf
  standing_calf_raise: "machine-standing-calf-raise", seated_calf_raise: "seated-calf-raise", leg_press_calf: "leg-press-calf-raise", db_calf_raise: "dumbbell-standing-calf-raise", bw_calf_raise: "single-leg-calf-raise", smith_calf_raise: "smith-machine-standing-calf-raise", calf_press_machine: "machine-calf-press", donkey_calf: "machine-donkey-calf-raise", bb_seated_calf: "barbell-seated-calf-raise", db_seated_calf: "dumbbell-seated-single-leg-calf-raise",
  // Legs · abduction
  hip_abduction_machine: "machine-hip-abduction", monster_walk: "band-monster-walk", multi_hip_abduction: "cable-hip-abduction",
  // Legs · adduction
  hip_adduction_machine: "machine-hip-adduction", cable_hip_adduction: "cable-hip-adduction", multi_hip_adduction: "cable-hip-adduction",
  // Core · core
  cable_crunch: "cable-kneeling-crunch", crunch_machine: "machine-crunch", hanging_leg_raise: "hanging-leg-raise", lying_leg_raise: "lying-leg-raise", crunch: "crunch", ab_wheel: "ab-wheel-rollout", cable_seated_crunch: "cable-seated-crunch", decline_crunch: "decline-crunch", reverse_crunch: "reverse-crunch", cable_reverse_crunch: "cable-reverse-crunch", leg_pull_in: "bench-knee-tuck", hanging_pike: "toes-to-bar", cross_body_crunch: "oblique-crunch", oblique_crunch: "oblique-crunch", bicycle_crunch: "bicycle-crunch", russian_twist: "russian-twist", dead_bug: "dead-bug", jackknife_sit_up: "v-up", ab_rollout_knees: "barbell-rollout", pallof_press: "cable-pallof-press", torso_rotation: "machine-seated-torso-rotation", wood_chop: "cable-high-to-low-woodchop", cable_side_bend: "cable-side-bend", plate_twist: "weighted-russian-twist", suspended_reverse_crunch: "suspension-knee-tuck", ab_coaster: "stability-ball-knee-tuck",
};

// The same movement on something else, for machines that have no photo at all.
// The app says what under the clip: another machine, or what WITH names.
export const NEAR = new Set([
  "wide_chest_press", "low_row_machine", "iso_pulldown", "horizontal_leg_press", "lying_chest_press_machine", "incline_fly_machine", "seated_cable_fly_machine", "one_arm_pec_deck", "overhead_triceps_machine", "standing_curl_machine", "wide_grip_row_machine", "wide_pulldown_machine", "dual_handle_pulldown", "neutral_shoulder_press_machine", "standing_lateral_machine", "rear_delt_row_machine", "one_arm_reverse_pec_deck", "rear_delt_pad_machine", "row_machine_squeeze", "scap_pulldown", "v_squat", "reverse_hack_squat", "multi_hip_abduction", "multi_hip_adduction", "ab_coaster",
]);

const WITH = {
  overhead_triceps_machine: "nearDb", rear_delt_row_machine: "nearCable", row_machine_squeeze: "nearBench",
  scap_pulldown: "nearBar", reverse_hack_squat: "nearLandmine", ab_coaster: "nearBall",
};
export const nearKey = (ex) => (ex && NEAR.has(ex.id) ? WITH[ex.id] || "exNear" : null);

export const hasMove = (ex) => !!(ex && MOVES[ex.id]);
export const moveSrc = (ex, theme, still) => (hasMove(ex) ? `/moves/${theme === "light" ? "light" : "dark"}/${still ? "still/" : ""}${MOVES[ex.id]}.webp?v=${V}` : null);
