/** The Permissions page in sample mode: made up, in the shape Athena-Backend serves. */
import type { PermissionsPage } from "@shared/scan-permissions";

const shipped = {
  of_a_scan: true, of_a_customer: false, customers: { count: 0, named: [] },
  at_start: false, locked: false, who_may: "admins", version: 0, stored: false, changed: null,
  scans: { count: 0, named: [] }, systems: { count: 0, named: [] }, may_turn_on_for_one_scan: false, cannot: null, of_the_engine: false,
};

export const PERMISSIONS_SAMPLE: PermissionsPage = {
  scope_said: "These hold for every scan of this installation that has no setting of its own.",
  permissions: [
    { ...shipped, id: "start_penetration_tests", title: "Start penetration tests", group: "Reaches the customer's system", on: true, at_start: true,
      what: "Penetration tests may start. Off keeps a new one from starting and ends none that runs.", asks: "New penetration tests may then start against customers' systems." },
    { ...shipped, id: "retest", title: "Go back for a retest", group: "Reaches the customer's system", on: true, of_the_engine: true,
      what: "A person may repeat the test of one finding on the customer's system.", asks: "Findings may then be tested again on customers' systems." },
    { ...shipped, id: "wrong_passwords", title: "Try wrong passwords", group: "Reaches the customer's system", on: false, of_the_engine: true,
      cannot: "It needs the customer's contract",
      what: "Sends 15 failed sign-ins to each sign-in form found. Accounts may lock.", asks: "Accounts on tested systems may lock." },
    { ...shipped, id: "email_report", title: "Email the report", group: "Goes outside", on: false,
      what: "The report goes to the address typed for the scan. With no address nothing is sent.", asks: "Reports then go by email to the address typed for each scan." },
  ],
  who_may: { admins: "Administrators only", starters: "Also people who start scans" },
  not_asked: ["A signed order is not asked here: there is none."],
  you: { may_change_defaults: false, may_turn_off_in_a_scan: false },
};
