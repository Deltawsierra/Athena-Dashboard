/** What an account of this console may be: it does what a member does, and more by its role. */
export const USER_ROLES = ["admin", "operator", "user"] as const;
export type UserRole = (typeof USER_ROLES)[number];

/**
 * Who adds and changes clients, their sites and testing windows from here. Taking a site out and
 * closing a window are stops, and stay with every signed-in account (server/auth.ts).
 */
const CLIENT_ROLES: readonly string[] = ["admin", "operator"] satisfies UserRole[];
export const changesClients = (role: string | null | undefined): boolean => role !== null && role !== undefined && CLIENT_ROLES.includes(role);
export const CLIENT_CHANGES_REFUSED =
  "Only administrators and operators add or change clients. Nothing was changed. Anyone signed in can take a site out or close a testing window.";
