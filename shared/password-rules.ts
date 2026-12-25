/**
 * What the server, the shared schema and the pages say alike about a password.
 *
 * The rules themselves are the server's (server/password.ts newPasswordRefusal).
 * It has no imports, so the pages can take the number without the server's
 * hashing.
 */

/** The shortest password a person may set, and the shortest ATHENA_INITIAL_ADMIN_PASSWORD taken. */
export const MIN_PASSWORD_LENGTH = 12;

/** Said by every schema that refuses a password for its length. */
export const TOO_SHORT = `the password must be at least ${MIN_PASSWORD_LENGTH} characters`;
