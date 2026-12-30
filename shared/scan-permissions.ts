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
  may_turn_on_for_one_scan: z.boolean(),
  /** This console's own: the old switch of the AI Control page still holds it off, since nothing is stored there. */
  held_by_old_switch: z.boolean().optional(),
});
export const pageSchema = z.object({
  scope_said: z.string(), permissions: z.array(defaultSchema), who_may: z.record(z.string(), z.string()),
  not_asked: z.array(z.string()), you: z.object({ may_change_defaults: z.boolean(), may_turn_off_in_a_scan: z.boolean() }),
});
export const panelSchema = z.object({
  scan: z.object({ uuid: z.string(), status: z.string(), running: z.boolean() }),
  running_said: z.string(), off_said: z.string(), not_signed: z.string(),
  permissions: z.array(z.object({
    id: z.string(), title: z.string(), what: z.string(), asks: z.string(), at_start: z.boolean(),
    on: z.boolean(), normal: z.boolean(), own: z.boolean().nullable(), said: z.string(), differs: z.boolean(),
    version: z.number().int(), changed: changed.nullable(), locked: changed.nullable(),
    may_turn_on: z.boolean(), may_turn_off: z.boolean(),
  })),
  not_in_its_hands: z.array(z.object({ what: z.string(), value: z.string().nullable(), starts: when.optional(), ends: when.optional() })),
  not_done: z.array(z.object({ permission: z.string(), said: z.string(), why: z.string(), at: z.string() })),
});
const state = z.object({ on: z.boolean().nullable(), locked: z.boolean().optional(), who_may: z.string().optional() });
export const historySchema = z.object({
  changes: z.array(z.object({
    permission: z.string(), title: z.string(), of: z.string(), ref: z.string().nullable(), from: state, to: state,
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

/** What a start may ask for itself: on or off, and why where it is on. */
export const ownPermissionsSchema = z.record(z.string().max(40), z.object({ on: z.boolean(), why: z.string().max(500).optional() }));
export type OwnPermissions = z.infer<typeof ownPermissionsSchema>;
