/**
 * The records of stop exercises, as the engine behind the action gate (Achilles) keeps them:
 * `GET /stop-exercises` and `GET /stop-exercises/{id}` there (achilles/stop_exercise.py), relayed as
 * served by server/action-gate.ts and drawn by client/src/components/authority/StopExercises.tsx.
 *
 * An exercise is a stop pressed on purpose, with what was agreed before it and what was seen after
 * it. Reading one presses no stop and lifts none.
 */

/** This console's code for an exercise the gate does not have. */
export const GATE_NO_SUCH_EXERCISE = "action_gate_no_such_exercise";
/** The one form of a record this console reads. */
export const EXERCISE_FORM = "achilles.stop-exercise/1";
/** The gate's id of an exercise: 32 of 0-9 and a-f. */
export const EXERCISE_ID = /^[0-9a-f]{32}$/;
/** The engine's own row among the places that were looked at. */
export const THE_ENGINE = "this engine";
