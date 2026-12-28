import type { ProductStops } from "./product-stops";

/**
 * What a stop is pressed from, as this server holds it in memory
 * (GET /api/stop-list, server/stop-list.ts): what may be running, and which
 * deployments there are to pause.
 */
export interface StopListScan {
  /** The recorded test: its Stop is POST /api/scans/:testId/abort. */
  testId: string;
  runId: string;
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
