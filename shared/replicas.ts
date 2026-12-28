/**
 * The words the replica pages and their relay share (server/replicas.ts,
 * client/src/pages/Replicas.tsx). A replica is a sealed, running copy of a
 * sample program, with a chosen teaching weakness or none and an answer key
 * that is kept apart, to try security products on.
 */

/** What a result on a replica means: the service's own two sentences, word for word, in this order. */
export const TRANSFER_SENTENCES = [
  "A failure on a replica is a hypothesis about the original until its prerequisites are confirmed on the original.",
  "A pass on a replica certifies nothing about the original.",
] as const;

/** The one sentence of a console that has no replica service. */
export const REPLICAS_NOT_CONFIGURED = "No replica service is set for this console, so there are no replicas to show here.";

/** What this console says of its replicas and of the person who asks (GET /api/replicas/about). */
export interface ReplicasAbout {
  configured: boolean;
  /** The signed-in person's account here: what a form saved in this browser is kept under. */
  person: string | null;
  mayBuild: boolean;
  /** Why this person may not build here; null when they may. */
  whyNotBuild: string | null;
  mayOpenKeys: boolean;
}

/** Where a build or a tried repair is not over yet. */
export const OPEN_STATES: ReadonlySet<string> = new Set(["waiting", "running", "stopping"]);

/** The name of a replica or a job. */
export const REPLICA_ID = /^[0-9a-f]{32}$/;
