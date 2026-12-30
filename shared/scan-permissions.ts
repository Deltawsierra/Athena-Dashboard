/**
 * What a scan may do, as Athena-Backend serves it (athena-backend assurance/scan_permissions/showing.py): the
 * page of defaults, the panel of one scan and the history. The shapes only: the backend decides, keeps and
 * answers, and this console shows it. An answer that does not fit is not shown at all.
 */
import { z } from "zod";

const when = z.string().nullable();
const changed = z.object({ at: z.string(), by: z.string(), why: z.string() });
const differing = <T extends z.ZodTypeAny>(one: T) => z.object({ count: z.number().int(), named: z.array(one) });

export const defaultSchema = z.object({
  id: z.string(), title: z.string(), what: z.string(), group: z.string(), asks: z.string(), at_start: z.boolean(),
  on: z.boolean(), locked: z.boolean(), who_may: z.string(), version: z.number().int(), stored: z.boolean(),
  changed: changed.nullable(),
  scans: differing(z.object({ uuid: z.string(), target: z.string(), status: z.string(), on: z.boolean() })),
  systems: differing(z.object({ uuid: z.string(), name: z.string(), on: z.boolean(), version: z.number().int(), since: when })),
  /** What no scan asks has no setting in a scan. A backend from before the assistant's two serves none of these. */
  of_a_scan: z.boolean().default(true), of_a_customer: z.boolean().default(false),
  customers: differing(z.object({ uuid: z.string(), name: z.string().optional(), off_here: z.boolean().optional(), on: z.boolean(), version: z.number().int(), since: when })).default({ count: 0, named: [] }),
  may_turn_on_for_one_scan: z.boolean(),
  /** Why nobody can turn it on here yet, null where it works; and whether the engine keeps to it by a signed set. */
  cannot: z.string().nullable().default(null), of_the_engine: z.boolean().default(false),
  /** What the recorded contracts say of it. A backend from before the register says nothing. */
  contract: z.object({ needed: z.boolean(), says: z.string() }).optional(),
  /** This console's own: the old switch of the AI Control page still holds it off, since nothing is stored there. */
  held_by_old_switch: z.boolean().optional(),
  /** This console's own, for what the assistant may be told: where it goes, for whom it holds by a yes from before the
   *  backend kept it, and why it is off here where the backend has it on. */
  assistant: z.object({ goes: z.string().nullable(), bound_to: z.string().nullable(), before: z.array(z.string()), off_here: z.string().nullable() }).optional(),
});
/** How one customer stands, asked with `?customer=`. */
export const customerSchema = z.object({
  uuid: z.string(),
  permissions: z.record(z.string(), z.object({ on: z.boolean(), said: z.string(), level: z.string(), version: z.number().int(), may_turn_on: z.boolean() })),
});
export const pageSchema = z.object({
  scope_said: z.string(), permissions: z.array(defaultSchema), who_may: z.record(z.string(), z.string()),
  not_asked: z.array(z.string()), you: z.object({ may_change_defaults: z.boolean(), may_turn_off_in_a_scan: z.boolean() }),
});
/** What the engine holds of a run's permissions (athena-engine engine/scan_permissions.py, `told`), read from the run itself. */
export const engineHoldsSchema = z.object({
  revision: z.number().int().nullable(), reason: z.string(), in_force_since: z.string(), read: z.string(), not_read_since: when,
  off_since: z.record(z.string(), z.string()),
  applied: z.record(z.string(), z.object({ on: z.boolean() })),
});
export type EngineHolds = z.infer<typeof engineHoldsSchema>;
export const panelSchema = z.object({
  scan: z.object({ uuid: z.string(), status: z.string(), running: z.boolean(), engine_run_id: when.default(null) }),
  /** The newest set signed for the engine, null where it was given none. `due`: something was turned off that no set says yet. */
  signed: z.object({ revision: z.number().int(), signed_at: z.string(), due: z.boolean(), signs_in: z.boolean() }).nullable().default(null),
  /** This console's own: what the engine answered about the run, or that it did not. Absent where there is nothing to ask. */
  engine: z.union([engineHoldsSchema, z.object({ unread: z.literal(true) })]).optional(),
  /** What was not tested because a permission was off. `asked`: the scan was set to do it, so it is not whole. */
  not_tested: z.array(z.object({ check: z.string(), permission: z.string(), title: z.string(), said: z.string(), asked: z.boolean(), at: when })).default([]),
  running_said: z.string(), off_said: z.string(), not_signed: z.string(),
  permissions: z.array(z.object({
    id: z.string(), title: z.string(), what: z.string(), asks: z.string(), at_start: z.boolean(),
    on: z.boolean(), normal: z.boolean(), own: z.boolean().nullable(), said: z.string(), differs: z.boolean(),
    version: z.number().int(), changed: changed.nullable(), locked: changed.nullable(),
    may_turn_on: z.boolean(), may_turn_off: z.boolean(), of_the_engine: z.boolean().default(false),
    contract: z.object({ needed: z.boolean(), says: z.string() }).optional(),
  })),
  not_in_its_hands: z.array(z.object({ what: z.string(), value: z.string().nullable(), starts: when.optional(), ends: when.optional() })),
  not_done: z.array(z.object({ permission: z.string(), said: z.string(), why: z.string(), at: z.string() })),
});
const state = z.object({ on: z.boolean().nullable(), locked: z.boolean().optional(), who_may: z.string().optional() });
export const historySchema = z.object({
  changes: z.array(z.object({
    permission: z.string(), title: z.string(), of: z.string(), ref: z.string().nullable(), name: z.string().optional(), from: state, to: state,
    why: z.string(), at: z.string(), by: z.string(),
  })),
  offset: z.number().int(), more: z.boolean(),
});

export type PermissionDefault = z.infer<typeof defaultSchema>;
export type PermissionsPage = z.infer<typeof pageSchema>;
export type ScanPanel = z.infer<typeof panelSchema>;
export type ScanPanelRow = ScanPanel["permissions"][number];
export type PermissionHistory = z.infer<typeof historySchema>;
/** An older backend that serves none of it is said, never drawn as if everything were off. */
export type PageAnswer = { served: false } | ({ served: true } & PermissionsPage);

/** The permission each kind of start is, by the switch the AI Control page had for it. */
export const START_PERMISSION = {
  "penetration-testing": "start_penetration_tests",
  "vulnerability-scanner": "start_vulnerability_scans",
} as const;
export const EMAIL_PERMISSION = "email_report";
export const SIGN_IN_PERMISSION = "sign_in";

/** What the start form asks of a sign-in. The server makes the engine's shape of it, and nothing here keeps it. */
export interface TypedSignIn { page: string; userField: string; user: string; passwordField: string; password: string; shown: string }
export const NO_SIGN_IN: TypedSignIn = { page: "", userField: "username", user: "", passwordField: "password", password: "", shown: "" }; // pragma: allowlist secret
/** Whether the form has all that a sign-in needs. The text shown once signed in may be left out: then the scan cannot tell that it got in. */
export const signInTyped = (one: TypedSignIn): boolean =>
  [one.page, one.userField, one.user, one.passwordField, one.password].every((each) => each.trim() !== "");
/** The body of a start for a sign-in, as the engine takes it. */
export const signInBody = (one: TypedSignIn) => ({
  enabled: true, login_url: one.page.trim(), ...(one.shown.trim() ? { authenticated_marker: one.shown.trim() } : {}),
  identities: [{ name: "test account", login_fields: { [one.userField.trim()]: one.user, [one.passwordField.trim()]: one.password } }],
});

/** What a start may ask for itself: on or off, and why where it is on. */
export const ownPermissionsSchema = z.record(z.string().max(40), z.object({ on: z.boolean(), why: z.string().max(500).optional() }));
export type OwnPermissions = z.infer<typeof ownPermissionsSchema>;
