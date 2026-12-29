// @vitest-environment jsdom
import { afterEach, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";

import DataTable, { type Column } from "@/components/table/DataTable";

/** The one table of the console: it loses no row in silence, is worked by the keyboard alone, and what it shows is in the address. */
interface Row { name: string; size: number }
const ROWS: Row[] = [{ name: "ten", size: 10 }, { name: "nine", size: 9 }, { name: "hundred", size: 100 }];
const COLUMNS: Array<Column<Row>> = [{ id: "name", head: "Name", value: (row) => row.name, cell: (row) => row.name }, { id: "size", head: "Size", value: (row) => row.size, cell: (row) => row.size, number: true }];
const table = () => render(
  <DataTable id="t" caption="Things" columns={COLUMNS} rows={ROWS} keyOf={(row) => row.name} find={{ label: "Find", text: (row) => row.name }}
    shows={[{ key: "big", label: "Big", fits: (row) => row.size > 9 }]} beside={(row) => ({ title: row.name, body: `${row.size} in all` })} />,
);
const names = () => Array.from(document.querySelectorAll("tbody tr"), (one) => one.getAttribute("data-key"));
afterEach(() => { cleanup(); window.history.replaceState(null, "", "/"); });

it("sorts numbers as numbers, narrows with counts, and offers a way back when no row fits", () => {
  table();
  fireEvent.click(screen.getByRole("button", { name: "Size" }));
  expect(names()).toEqual(["nine", "ten", "hundred"]);
  expect(screen.getByRole("columnheader", { name: "Size" }).getAttribute("aria-sort")).toBe("ascending");
  fireEvent.click(screen.getByRole("button", { name: /^Big/ }));
  expect([names(), screen.getByText("2 of 3 rows.")]).toEqual([["ten", "hundred"], expect.anything()]);
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "nine" } });
  expect(names()).toEqual([]);
  expect(Object.fromEntries(new URLSearchParams(window.location.search))).toEqual({ "t.sort": "size", "t.show": "big", "t.find": "nine" });
  fireEvent.click(screen.getByRole("button", { name: /^Clear/ }));
  expect(names()).toHaveLength(3);
});

it("opens a row beside itself from the keyboard, goes on with the arrows, and gives the keyboard back", () => {
  table();
  const row = (name: string) => document.querySelector<HTMLElement>(`tr[data-key=${name}]`)!;
  expect(Array.from(document.querySelectorAll("tbody tr[tabindex='0']"))).toEqual([row("ten")]);
  row("ten").focus();
  fireEvent.keyDown(row("ten"), { key: "Enter" });
  expect(within(screen.getByTestId("table-t-beside")).getByText("10 in all")).toBeTruthy();
  fireEvent.keyDown(row("ten"), { key: "ArrowDown" });
  expect([document.activeElement, screen.getByTestId("table-t-beside").textContent]).toEqual([row("nine"), expect.stringContaining("9 in all")]);
  fireEvent.keyDown(row("nine"), { key: "Escape" });
  expect([screen.queryByTestId("table-t-beside"), document.activeElement]).toEqual([null, row("nine")]);
});
