/**
 * The only way into the sample figures.
 *
 * Pages import from "@/sample" and nothing deeper (tests/sample-mode.test.tsx
 * holds them to it). The figures themselves are reachable only through the
 * accessors below, and each accessor throws when sample mode is off -- so a
 * real view that reached for them by mistake would fail loudly in development
 * and in the test suite, rather than quietly show a customer an invented
 * number.
 */
import { isSampleMode, SAMPLE_MODE_ENV } from "./mode";
import { TRACE_STORES_SAMPLE } from "./traces";
import { INCIDENT_KEYS_SAMPLE } from "./incident-keys";
import { AGREEMENT_SAMPLE, CROSSOVERS_SAMPLE, PACKAGE_SAMPLE, RUNS_UNDER_SAMPLE } from "./workflow-packages";
import { ACTING_ALONE_SAMPLE, ACTING_CASES_SAMPLE } from "./acting-alone";
import { OVERVIEW_SAMPLE } from "./overview";
import { SETTINGS_SAMPLE } from "./settings";
import { SHELL_SAMPLE } from "./shell";
import { REACH_SAMPLE } from "./reach";
import { EFFECTS_SAMPLE } from "./effects";
import { MEASURED_RUNS_SAMPLE, OUTSIDE_REPORTS_SAMPLE, WATCHED_SAMPLE } from "./assurance-records";
import { OUTCOMES_SAMPLE } from "./outcomes";
import { DEFENSE_NUMBERS_SAMPLE, OWN_ORDERS_SAMPLE } from "./measures";
import { DESTINATIONS_SAMPLE, FILES_SAMPLE, OBLIGATIONS_SAMPLE, VISITORS_SAMPLE } from "./came-in";
import { HANDOVERS_SAMPLE } from "./handovers";
import { BANK_WORDS_SAMPLE } from "./bank-words";
import { PERMISSIONS_SAMPLE } from "./permissions";
import { CONTRACTS_SAMPLE, WEAKENED_SAMPLE } from "./contracts";
import { LEARNED_SAMPLE } from "./learned";
import { REPAIR_PLANS_SAMPLE, STAGE_COVERAGE_SAMPLE } from "./repairs";

export { isSampleMode, SAMPLE_MODE_ENV } from "./mode";
export { SAMPLE_LABEL, SampleModeBanner, SamplePanelLabel } from "./labels";

function guarded<T>(screen: string, figures: T): T {
  if (!isSampleMode()) {
    throw new Error(
      `The ${screen} sample figures were requested while sample mode is off. ` +
        `They are shown only in a build made with ${SAMPLE_MODE_ENV}=1.`,
    );
  }
  return figures;
}

export function overviewSample() {
  return guarded("Overview", OVERVIEW_SAMPLE);
}

export function settingsSample() {
  return guarded("Settings", SETTINGS_SAMPLE);
}

export function shellSample() {
  return guarded("header", SHELL_SAMPLE);
}

export function reachSample() {
  return guarded("reach map", REACH_SAMPLE);
}

export function effectsSample() {
  return guarded("observed effects", EFFECTS_SAMPLE);
}

export function measuredRunsSample() {
  return guarded("measured runs", MEASURED_RUNS_SAMPLE);
}

export function outcomesSample() {
  return guarded("time and wrong alarms", OUTCOMES_SAMPLE);
}

export function ownOrdersSample() {
  return guarded("an outage in the customer's orders", OWN_ORDERS_SAMPLE);
}

export function defenseNumbersSample() {
  return guarded("how well the defenses worked", DEFENSE_NUMBERS_SAMPLE);
}

export function traceStoresSample() {
  return guarded("who can read what the AI was asked", TRACE_STORES_SAMPLE);
}

export function incidentKeysSample() {
  return guarded("the keys of an incident", INCIDENT_KEYS_SAMPLE);
}

export function packageSample() {
  return guarded("one workflow, one package", PACKAGE_SAMPLE);
}

export function agreementSample() {
  return guarded("which agreement a test runs under", { answer: AGREEMENT_SAMPLE, runs: RUNS_UNDER_SAMPLE });
}

export function crossoversSample() {
  return guarded("crossovers", CROSSOVERS_SAMPLE);
}

export function actingAloneSample() {
  return guarded("what Athena may do alone", { report: ACTING_ALONE_SAMPLE, cases: ACTING_CASES_SAMPLE });
}

export function watchedSample() {
  return guarded("what still arrives", WATCHED_SAMPLE);
}

export function outsideReportsSample() {
  return guarded("other tools", OUTSIDE_REPORTS_SAMPLE);
}

export function repairPlansSample() {
  return guarded("plans of repairs", REPAIR_PLANS_SAMPLE);
}

export function destinationsSample() {
  return guarded("where data may go", DESTINATIONS_SAMPLE);
}

export function obligationsSample() {
  return guarded("laws and rules", OBLIGATIONS_SAMPLE);
}

export function filesSample() {
  return guarded("files that came in", FILES_SAMPLE);
}

export function visitorsSample() {
  return guarded("assistants that visit", VISITORS_SAMPLE);
}

export function contractsSample() {
  return guarded("customers' contracts", CONTRACTS_SAMPLE);
}

export function weakenedSample() {
  return guarded("weakened guards", WEAKENED_SAMPLE);
}

export function permissionsSample() {
  return guarded("the permissions", PERMISSIONS_SAMPLE);
}

export function bankWordsSample() {
  return guarded("a bank's own words", BANK_WORDS_SAMPLE);
}

export function handoversSample() {
  return guarded("what Athena and Achilles hand each other", HANDOVERS_SAMPLE);
}

export function learnedSample() {
  return guarded("what Athena learned", LEARNED_SAMPLE);
}

export function stageCoverageSample() {
  return guarded("what was looked at", STAGE_COVERAGE_SAMPLE);
}
