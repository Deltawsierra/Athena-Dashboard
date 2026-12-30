/**
 * The register of customers' signed contracts: what each allows us to do, from when to when, and what was taken back.
 * Our people enter the signed record once; Athena-Backend checks both signatures and keeps it as it is. Nobody at the
 * customer signs or is asked anything here.
 *
 * Taking back is one press and in force with the answer. It stops no test, which the page says, with the tests that still
 * run and the way to Stop.
 */
import { useRef, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { Check, Minus } from "lucide-react";

import GlassCard from "@/components/GlassCard";
import PageHeader from "@/components/PageHeader";
import PageStrip from "@/components/PageStrip";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { errorMessage, loaded, notInHand } from "@/lib/loaded";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { dayWords, momentWords } from "@/lib/timeWords";
import { SampleModeBanner, contractsSample, isSampleMode } from "@/sample";
import type { ContractsAnswer, ContractsPage, CustomerContract, TakenAnswer } from "@shared/customer-contracts";

const MOST_BYTES = 200_000;
/** A day with no hour, as it stands in a contract. */
const plainDay = (day: string): string => (/^\d{4}-\d{2}-\d{2}$/.test(day) ? new Date(`${day}T12:00:00`).toLocaleDateString() : day);

function Contract({ one }: { one: CustomerContract }) {
  const stands = one.state === "in_force";
  return (
    <li data-testid={`contract-${one.uuid}`}>
      <GlassCard hover={false} bodyClassName="px-5 py-4">
        <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
          <h3 className="text-lg font-semibold [overflow-wrap:anywhere]">{one.customer}</h3>
          <p className="text-[13px]"><span className="font-medium">{one.says}.</span> {dayWords(one.from)} to {dayWords(one.until)}</p>
        </div>
        <ul className="mt-3 grid gap-x-8 gap-y-1.5 text-[13px] sm:grid-cols-2" aria-label="What the contract allows">
          {one.boxes.map((box) => (
            <li key={box.id} className="flex items-start gap-2" data-testid={`box-${box.id}`}>
              {box.given ? <Check className="mt-0.5 h-4 w-4 shrink-0" aria-hidden /> : <Minus className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />}
              <span className={box.given ? undefined : "text-muted-foreground"}>
                {box.title}: <span className="font-medium">{stands ? box.now : box.agreed}</span>
                {box.taken_back_at !== null && `, taken back ${dayWords(box.taken_back_at)}`}
              </span>
            </li>
          ))}
        </ul>
        {!stands && <p className="mt-2 text-[12px] text-muted-foreground">Shown as agreed. None of it holds now.</p>}
        <dl className="mt-3 space-y-1 text-[13px]">
          <div><dt className="inline text-muted-foreground">Systems: </dt><dd className="inline [overflow-wrap:anywhere]">{one.hosts.join(", ")}</dd></div>
          {one.added.map((added) => <div key={`${added.day}-${added.hosts[0]}`}><dt className="inline text-muted-foreground">Added {plainDay(added.day)}: </dt><dd className="inline [overflow-wrap:anywhere]">{added.hosts.join(", ")}</dd></div>)}
          {one.hosts_taken_back.length > 0 && <div><dt className="inline text-muted-foreground">Systems taken back: </dt><dd className="inline [overflow-wrap:anywhere]">{one.hosts_taken_back.join(", ")}</dd></div>}
        </dl>
        <details className="mt-3 text-[12px]">
          <summary className="cursor-pointer font-medium">Who signed, and what else it says</summary>
          <ul className="mt-2 space-y-1 text-muted-foreground [overflow-wrap:anywhere]">
            <li>{one.contract.signed_by} signed the contract for the customer on {plainDay(one.contract.signed_on)}.</li>
            <li>{one.read_by} read the contract, and {one.checked_by} checked this record against it.{one.proof && ` ${one.proof}.`}</li>
            <li>Recorded by {one.recorded.by}, {momentWords(one.recorded.at)}. Urgent findings go to: {one.urgent_contact}.</li>
            {Object.entries(one.operations).map(([engine, slugs]) => <li key={engine}>Kinds of test for {engine}: {slugs.join(", ")}</li>)}
            {one.operations_taken_back.length > 0 && <li>Kinds of test taken back: {one.operations_taken_back.join(", ")}</li>}
            <li>Fingerprint of the contract: {one.contract.digest}</li>
            <li>Fingerprint of this record: {one.digest}</li>
          </ul>
        </details>
      </GlassCard>
    </li>
  );
}

function Enter({ busy, refused, done, onRecord }: { busy: boolean; refused: string | null; done: boolean; onRecord: (record: object) => void }) {
  const file = useRef<HTMLInputElement>(null);
  const [unread, setUnread] = useState<string | null>(null);
  const read = async (chosen: File | undefined) => {
    setUnread(null);
    if (chosen === undefined) return;
    try {
      const record: unknown = chosen.size > MOST_BYTES ? null : JSON.parse(await chosen.text());
      if (record === null || typeof record !== "object" || Array.isArray(record)) throw new Error("no record");
      onRecord(record);
    } catch {
      setUnread("This file is not a signed record. Nothing was sent.");
    } finally {
      if (file.current) file.current.value = "";
    }
  };
  return (
    <GlassCard hover={false} bodyClassName="px-5 py-4">
      <h2 className="text-lg font-semibold">Record a contract</h2>
      <p className="mt-1 max-w-[72ch] text-[13px] text-muted-foreground">
        Choose the record that two of our people signed: one read the contract, the other checked the record against it. The contract itself stays where it is kept. The customer signs nothing here.
      </p>
      <input ref={file} type="file" accept=".json,application/json" className="sr-only" tabIndex={-1} aria-label="The signed record" onChange={(event) => void read(event.target.files?.[0])} data-testid="contract-file" />
      <Button type="button" className="mt-3" variant="outline" disabled={busy} onClick={() => file.current?.click()}>Choose the signed record</Button>
      {(unread ?? refused) !== null && <p role="alert" className="mt-2 text-[13px] text-bad" data-testid="contract-refused">{unread ?? refused}</p>}
      {done && unread === null && refused === null && <p role="status" className="mt-2 text-[13px]">Recorded. Both signatures fit.</p>}
    </GlassCard>
  );
}

function TakeBack({ page, busy, refused, taken, onTake }: {
  page: ContractsPage; busy: boolean; refused: string | null; taken: TakenAnswer | null; onTake: (what: object) => void;
}) {
  const customers = Array.from(new Set(page.contracts.map((one) => one.customer)));
  const [customer, setCustomer] = useState("");
  const [everything, setEverything] = useState(false);
  const [boxes, setBoxes] = useState<string[]>([]);
  const [hosts, setHosts] = useState("");
  const [way, setWay] = useState("");
  const [words, setWords] = useState("");
  const systems = hosts.split(/[\s,]+/).filter((one) => one !== "");
  const nothing = customer.trim() === "" || !(everything || boxes.length > 0 || systems.length > 0);
  return (
    <GlassCard hover={false} bodyClassName="px-5 py-4">
      <h2 className="text-lg font-semibold">The customer takes something back</h2>
      <p className="mt-1 max-w-[72ch] text-[13px] text-muted-foreground">
        A word from the customer is enough. It is in force at once and needs no signature. It ends no test that runs: use <Link href="/stops" className="underline">Stop</Link> for that.
      </p>
      <form className="mt-3 space-y-3 text-[13px]" onSubmit={(event) => {
        event.preventDefault();
        onTake({ customer: customer.trim(), ...(everything ? { everything } : { boxes, hosts: systems }), ...(way ? { way } : {}), ...(words.trim() ? { words: words.trim() } : {}) });
      }}>
        <label className="block max-w-sm space-y-1"><span>Customer</span>
          <Input value={customer} onChange={(event) => setCustomer(event.target.value)} list="contract-customers" maxLength={200} autoComplete="off" data-testid="take-back-customer" />
        </label>
        <datalist id="contract-customers">{customers.map((one) => <option key={one} value={one} />)}</datalist>
        <label className="flex items-center gap-2"><Checkbox checked={everything} onCheckedChange={(on) => setEverything(on === true)} data-testid="take-back-everything" /><span className="font-medium">Everything</span></label>
        {!everything && (
          <>
            <fieldset><legend className="mb-1">Or single permissions</legend>
              <div className="grid gap-1.5 sm:grid-cols-2">
                {Object.entries(page.words.boxes).map(([id, title]) => (
                  <label key={id} className="flex items-start gap-2">
                    <Checkbox className="mt-0.5" checked={boxes.includes(id)} onCheckedChange={(on) => setBoxes(on === true ? [...boxes, id] : boxes.filter((one) => one !== id))} data-testid={`take-back-${id}`} /><span>{title}</span>
                  </label>
                ))}
              </div>
            </fieldset>
            <label className="block max-w-lg space-y-1"><span>Or single systems, with everything under them</span>
              <Input value={hosts} onChange={(event) => setHosts(event.target.value)} placeholder="shop.example, api.example" autoComplete="off" data-testid="take-back-hosts" />
            </label>
          </>
        )}
        <div className="flex flex-wrap gap-3">
          <label className="block space-y-1"><span>How the customer said it</span>
            <select value={way} onChange={(event) => setWay(event.target.value)} className="block h-9 rounded-md border border-input bg-background px-2 text-foreground">
              <option value="">Not noted</option>
              {Object.entries(page.words.ways).map(([id, said]) => <option key={id} value={id}>{said}</option>)}
            </select>
          </label>
          <label className="block min-w-0 flex-1 basis-60 space-y-1"><span>In a line, if there is something to add</span><Input value={words} onChange={(event) => setWords(event.target.value)} maxLength={500} /></label>
        </div>
        <Button type="submit" disabled={busy || nothing} data-testid="take-back-now">Take it back now</Button>
      </form>
      {refused !== null && <p role="alert" className="mt-2 text-[13px] text-bad" data-testid="take-back-refused">{refused}</p>}
      {taken !== null && (
        <div role="status" className="mt-3 rounded-md border border-border p-3 text-[13px]" data-testid="taken-back-now">
          <p className="font-medium">Taken back for {taken.taken_back.customer}. In force since {momentWords(taken.taken_back.at)}. A test that runs is told within seconds.</p>
          {taken.still_running === null ? <p>Which tests still run could not be read. Look on the <Link href="/stops" className="underline">Stops page</Link>.</p>
            : taken.still_running.length > 0 && (
              <>
                <p className="mt-1">These tests still run against this customer's systems. <Link href="/stops" className="font-medium underline">Stop them</Link></p>
                <ul className="mt-1 list-disc pl-5">{taken.still_running.map((one) => <li key={one.uuid} className="[overflow-wrap:anywhere]">{one.target}</li>)}</ul>
              </>
            )}
        </div>
      )}
    </GlassCard>
  );
}

type Asking = { busy: boolean; refused: string | null };
function ThePage({ page, sample, record, take, done, taken, onRecord, onTake }: {
  page: ContractsPage; sample: boolean; record: Asking; take: Asking; done: boolean; taken: TakenAnswer | null; onRecord: (record: object) => void; onTake: (what: object) => void;
}) {
  return (
    <div className="space-y-6">
      <p className="max-w-[72ch] text-[13px]">
        A customer signs one contract at the start and is asked for nothing again. Trying wrong passwords and sending requests without our mark are on only where the contract of the tested system allows them.
      </p>
      {page.cannot !== null && <p className="text-[13px]" data-testid="contracts-cannot">{page.cannot}.</p>}
      <section aria-label="On record" className="space-y-4">
        {page.contracts.length === 0 ? <GlassCard hover={false}><p className="text-[13px]" data-testid="contracts-none">No contract is on record. What needs one is off for everybody. Everything else goes as before.</p></GlassCard>
          : <ul className="space-y-4">{page.contracts.map((one) => <Contract key={one.uuid} one={one} />)}</ul>}
      </section>
      {page.taken_back.length > 0 && (
        <GlassCard hover={false} bodyClassName="px-5 py-4">
          <h2 className="text-lg font-semibold">Taken back</h2>
          <ul className="mt-1 divide-y divide-border text-[13px]" data-testid="contracts-taken-back">
            {page.taken_back.map((one) => (
              <li key={one.uuid} className="py-2 [overflow-wrap:anywhere]">
                <span className="font-medium">{one.customer}</span>: {one.everything ? "everything" : [...one.boxes, ...one.operations, ...one.hosts].join(", ")}
                <span className="block text-[12px] text-muted-foreground">{momentWords(one.at)}, noted by {one.by}. {one.way}.{one.words && ` ${one.words}`}</span>
                <span className="block text-[11px] text-muted-foreground">To give it back, a new record signed by our two people names {one.digest}</span>
              </li>
            ))}
          </ul>
        </GlassCard>
      )}
      {!sample && page.you.may_take_back && <TakeBack page={page} {...take} taken={taken} onTake={onTake} />}
      {!sample && page.you.may_enter && page.cannot === null && <Enter {...record} done={done} onRecord={onRecord} />}
    </div>
  );
}

function Served() {
  const page$ = loaded(useQuery<ContractsAnswer>({ queryKey: ["/api/assurance/contracts"] }));
  const again = () => {
    void queryClient.invalidateQueries({ queryKey: ["/api/assurance/contracts/engagements"] });
    void queryClient.invalidateQueries({ queryKey: ["/api/assurance/scan-permissions"] });
  };
  const record = useMutation({
    mutationFn: async (signed: object) => (await apiRequest("POST", "/api/assurance/contracts", { record: signed })).json() as Promise<ContractsAnswer>,
    onSuccess: (page) => { queryClient.setQueryData(["/api/assurance/contracts"], page); again(); },
  });
  const take = useMutation({
    mutationFn: async (what: object) => (await apiRequest("POST", "/api/assurance/contracts/take-back", what)).json() as Promise<TakenAnswer>,
    onSuccess: (taken) => {
      if (taken.page !== null) queryClient.setQueryData(["/api/assurance/contracts"], { served: true, ...taken.page });
      else void queryClient.invalidateQueries({ queryKey: ["/api/assurance/contracts"] });
      again();
    },
  });
  if (page$.state !== "ready") return <p className="text-[13px] text-muted-foreground" data-testid="contracts-not-in-hand">{notInHand(page$, "the contracts")}</p>;
  if (!page$.data.served) return <GlassCard hover={false}><p className="text-[13px]" data-testid="contracts-not-served">Athena-Backend keeps no register of contracts yet. It comes with a newer version. Until then what needs a contract is off for everybody.</p></GlassCard>;
  const asking = (one: { isPending: boolean; isError: boolean; error: unknown }): Asking => ({ busy: one.isPending, refused: one.isError ? errorMessage(one.error) : null });
  return <ThePage page={page$.data} sample={false} record={asking(record)} take={asking(take)} done={record.isSuccess} taken={take.data ?? null} onRecord={(signed) => record.mutate(signed)} onTake={(what) => take.mutate(what)} />;
}

export default function CustomerContracts() {
  const quiet = { busy: true, refused: null };
  return (
    <div className="mx-auto max-w-[1240px] space-y-6 px-4 pb-14 pt-6 md:px-8">
      <PageHeader title="Customers' contracts" description="What each customer's signed contract allows a scan to do, and what was taken back." />
      <PageStrip at="/engagements/contracts" label="Engagements" />
      {isSampleMode() ? <><SampleModeBanner /><ThePage page={contractsSample()} sample record={quiet} take={quiet} done={false} taken={null} onRecord={() => undefined} onTake={() => undefined} /></> : <Served />}
    </div>
  );
}
