import type { ProductStops } from "./product-stops";

/**
 * What a stop is pressed from, as this server holds it in memory
 * (GET /api/stop-list, server/stop-list.ts): what may be running, and which
 * deployments there are to pause.
 */
export interface StopListScan {
  /** The recorded test: its Stop is POST /api/scans/:testId/abort. */
  testId: string;
  /** Null: the engine gave it no id a stop can name, and Athena-Backend's own Stop is the one there is. */
  runId: string | null;
  /** Athena-Backend has a stop of its own for it, asked for by itself: POST /api/scans/:testId/backend-stop. */
  atBackend: boolean;
  target: string | null;
  status: string;
  startedAt: string | null;
}

export interface StopListRetest {
  /** Its Stop is POST /api/retests/:runId/abort. */
  runId: string;
  startedAt: string | null;
}

export interface StopListDeployment {
  uuid: string;
  name: string;
  environment: string;
  /** When this console last read it from Athena-Backend. */
  seenAt: string;
}

export interface StopList {
  /** Null: this server has not read its recorded scans since it started, so which run is not known. Never read as none. */
  scans: StopListScan[] | null;
  retests: StopListRetest[];
  /** An administrator's to see and to pause; null for anybody else. */
  deployments: StopListDeployment[] | null;
  /** The stops of the two other products, and how each stands. */
  products: ProductStops;
}
