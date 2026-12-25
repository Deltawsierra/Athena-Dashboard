/**
 * The one file of the client that may write a CSV
 * (tests/finding-text-reaches-no-markup-sink-link-or-file-name-unsanitised.test.ts
 * names it, exactly). Its text is made by the one rule for a CSV (shared/inert-csv.ts),
 * and it is saved the one way a file is (lib/appFile.ts saveBlob).
 */
import { inertCsv } from "@shared/inert-csv";
import { saveBlob } from "@/lib/appFile";

/** Save these rows under `name`. Made from what is in hand: it asks the server for nothing. A browser that refuses the save throws. */
export function saveCsv(name: string, columns: readonly string[], rows: ReadonlyArray<readonly string[]>): void {
  saveBlob(new Blob([inertCsv(columns, rows)], { type: "text/csv;charset=utf-8" }), `${name}.csv`);
}
