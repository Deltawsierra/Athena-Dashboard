/** What Athena-Backend serves of a scan's permissions, in its own shape (assurance/scan_permissions/showing.py). */
import type { PermissionsPage, ScanPanel } from "@shared/scan-permissions";

const one = { of_a_scan: true, of_a_customer: false, customers: { count: 0, named: [] }, locked: false, who_may: "admins", version: 0, stored: false, changed: null, scans: { count: 0, named: [] }, systems: { count: 0, named: [] }, may_turn_on_for_one_scan: true, cannot: null, of_the_engine: false, what: "What it does.", asks: "Something may then happen." };

export function servedPage(over: Record<string, object> = {}): PermissionsPage {
  const [reaches, leaves] = ["Reaches the customer's system", "Goes outside"];
  return {
    scope_said: "These hold for every scan of this installation that has no setting of its own.",
    permissions: [
      { ...one, id: "start_penetration_tests", title: "Start penetration tests", group: reaches, at_start: true, on: true },
      { ...one, id: "start_vulnerability_scans", title: "Start vulnerability scans", group: reaches, at_start: true, on: true },
      { ...one, id: "sign_in", title: "Sign in to the tested system", group: reaches, at_start: false, on: false, of_the_engine: true },
      { ...one, id: "wrong_passwords", title: "Try wrong passwords", group: reaches, at_start: false, on: false, of_the_engine: true, may_turn_on_for_one_scan: false,
        cannot: "It needs the customer's contract, and Athena keeps no register of contracts yet" },
      { ...one, id: "retest", title: "Go back for a retest", group: reaches, at_start: false, on: true, of_the_engine: true },
      { ...one, id: "email_report", title: "Email the report", group: leaves, at_start: false, on: false },
      { ...one, id: "open_tickets", title: "Open tickets by itself", group: leaves, at_start: false, on: false },
      { ...one, id: "assistant_reads_alerts", title: "Let the assistant read alerts", group: leaves, at_start: false, on: false, of_a_scan: false, of_a_customer: true },
      { ...one, id: "assistant_told_results", title: "Tell the assistant site names and counts", group: leaves, at_start: false, on: false, of_a_scan: false },
    ].map((each) => ({ ...each, ...(over[each.id] ?? {}) })),
    who_may: { admins: "Administrators only", starters: "Also people who start scans" },
    not_asked: ["The engagement is not signed."],
    you: { may_change_defaults: true, may_turn_off_in_a_scan: true },
  };
}

export function servedPanel(running: boolean): ScanPanel {
  const row = { what: "What it does.", asks: "Something may then happen.", at_start: false, changed: null, locked: null, may_turn_off: true, may_turn_on: !running, version: 0, of_the_engine: false };
  return {
    scan: { uuid: "0d9a4c1e-1111-4222-8333-444455556666", status: running ? "pending" : "completed", running, engine_run_id: "run-7" },
    signed: null, not_tested: [],
    running_said: running ? "This scan is running. What is turned on now counts from the next one." : "",
    off_said: "Turning a permission off does not stop the scan.", not_signed: "The engagement is not signed.",
    permissions: [
      { ...row, id: "email_report", title: "Email the report", on: true, normal: false, own: true, differs: true, said: "On for this scan", version: 1, changed: { at: "2026-12-30T10:00:00Z", by: "admin-1", why: "An address was typed" } },
      { ...row, id: "open_tickets", title: "Open tickets by itself", on: false, normal: false, own: null, differs: false, said: "Off by default" },
    ],
    not_in_its_hands: [{ what: "Hosts", value: "shop.example" }, { what: "Window", value: null, starts: null, ends: "2027-01-31T17:00:00Z" }],
    not_done: [],
  };
}
