/** The bounds of a file of counted orders, as Athena-Backend sets them (assurance/records/outage_orders.py). */
export const ORDERS_FILE_BYTES = 1024 * 1024;
export const ORDERS_MOST_ROWS = 10_000;
/** A small made-up file in the shape the backend reads, served by this console (server/own-orders.ts). */
export const ORDERS_SAMPLE_PATH = "/api/orders-sample";
export const ORDERS_SAMPLE_NAME = "orders-sample.csv";
export const ORDERS_SAMPLE = "time,route,count\n2026-11-24T09:00,normal,58\n2026-12-01T09:00,fallback,6\n2026-12-01T09:00,normal,0\n2026-12-01T10:00,unknown,3\n";
