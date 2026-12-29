/**
 * What a person asks once something has gone wrong, each question at its own address:
 *
 *   /ask/access       Who still has access?: of everybody on a record of access, and of a supplier after its contract
 *   /ask/open         What is still open after a break-in?
 *   /ask/loaded       What did this program load?
 *   /ask/protection   Does the protection work on every way in?, and what the firewall stopped
 *
 * A person hands in the record a question needs, in one box (components/asked/Question.tsx), and the engine answers
 * (server/asked.ts). Nothing is read before that, nothing is polled, and neither is kept. No Stop is on these pages
 * or waits for one: where harm is being done now, that comes first, and each page says so.
 */
import { Link } from "wouter";
import { FileQuestion } from "lucide-react";
import type { Doc } from "@/lib/economics";
import PageHeader from "@/components/PageHeader";
import Question, { type QuestionProps } from "@/components/asked/Question";
import { AuthorityView, FirewallView, LoadedView, ProtectionView, StillOpenView, SupplierView } from "@/components/asked/views";
import { EXAMPLES } from "@/lib/askExamples";
import { tabsAt } from "@/lib/menu";
import { cn } from "@/lib/utils";
import NotFound from "./not-found";

const LINK = ["links", "who may do what on what: who, may, on, and origin, which is observed, configured or owner_asserted. Where known: owner, looked, take_back"] as const;
const PAGES: Record<string, { title: string; about: string; asks: QuestionProps[] }> = {
  access: {
    title: "Who still has access?", about: "Which access nobody answers for or has looked at, and what a supplier can still open after its contract ended.",
    asks: [
      {
        title: "Everybody on a record of access", url: "/api/engine/asked/authority", example: EXAMPLES.authority, testId: "ask-authority", view: (made: Doc) => <AuthorityView made={made} />,
        about: "Hand in the access rights you have on record. The answer puts those first that a person should look at.",
        csv: { record: "authority", into: [{ list: "links", label: "one access right", fields: "who, may, on, origin, owner, looked.at, looked.by, looked.how, take_back.how, take_back.by" }] },
        wants: [LINK, ["look_again_after_days", "after how many days somebody has to look at an access right again"]],
      },
      {
        title: "A supplier, after its contract", url: "/api/engine/asked/supplier", example: EXAMPLES.supplier, testId: "ask-supplier", view: (made: Doc) => <SupplierView made={made} />,
        about: "Hand in the keys and accounts a supplier was given, and its contracts with their ends. A key that nobody tried is said to be there, not to work.",
        kept: "One exception: where something it reaches holds what exposes a person, the engine raises its notice of that.",
        csv: { record: "supplier-reach", into: [{ list: "things", label: "one key, account or system", fields: "id, kind, label" }, { list: "holds", label: "what leads to what", fields: "source, target, kind, origin" }, { list: "keys", label: "one key and when it was made to end", fields: "thing, ends_at" }] },
        wants: [["supplier", "its name, as in things"], ["things", "each key, account and system: id, kind, label"], ["holds", "what leads to what: source, target, kind, origin"], ["keys", "when each was made to end, and each try of it: at, worked, record"], ["contracts", "name, ended_at (null: not known), owner, and was_given (null: everything)"]],
      },
    ],
  },
  open: {
    title: "What is still open after a break-in?", about: "What the taken-over account could reach, what of it was tried and fails now, and what to take back first.",
    asks: [{
      title: "One account that was taken over", url: "/api/engine/asked/break-in", example: EXAMPLES["break-in"], testId: "ask-open", view: (made: Doc) => <StillOpenView made={made} />,
      about: "Hand in the account, what it could reach, and each try to use that since. A thing counts as taken back only once somebody tried it and it failed.",
      wants: [["taken_over", "the account, by its id in things"], ["take_back", "how the account itself is switched off, and by whom"], ["since", "since when, or null where it is not known"], ["things", "id, what and label of everything it could reach. what is one of automation, account, administration, key, password, app_permission, delegated_agent, session, token, system, other"], LINK, ["tried", "each try: thing, system, result, at, record. result is one of fails now, still works, asked for, not tried, cannot be tried"]],
    }],
  },
  loaded: {
    title: "What did this program load?", about: "Which files a program loaded, who signed them, who could have put them there, and what the program did after.",
    asks: [{
      title: "One program or several", url: "/api/engine/asked/loaded", example: EXAMPLES.loaded, testId: "ask-loaded", view: (made: Doc) => <LoadedView made={made} />,
      about: "Hand in what your endpoint tool wrote down. A signature says who put a name to a file, not that the file is harmless.",
      csv: { record: "loaded", into: [{ list: "parts", label: "one file that was loaded", fields: "program, path, digest, loaded_at, first_seen, record" }, { list: "programs", label: "one program", fields: "id, path, digest, answers_for_it" }, { list: "belongs", label: "which file belongs at a path", fields: "path, digest, says" }, { list: "did", label: "one thing a program did", fields: "program, at, did, what, record" }] },
      wants: [["programs", "id, path, signature, answers_for_it, started, parts_signed_by, and who wrote down every load"], ["parts", "each file that was loaded: program, path, digest, signature, folder_written_by, loaded_at, first_seen, record"], ["may_write", "who may write to those folders. It can be empty, and it has to be there"], ["belongs", "which file belongs at a path, and who says so"], ["appeared_after", "the date after which a new file is worth a look"], ["did", "what each program did, with its time and its record"]],
    }],
  },
  protection: {
    title: "Does the protection work on every way in?", about: "One protection over IPv4 and IPv6, with and without a session, and by region: where somebody verified it, and where nobody looked.",
    asks: [
      {
        title: "Each way in", url: "/api/engine/asked/route-manifest", example: EXAMPLES["route-manifest"], testId: "ask-protection", view: (made: Doc) => <ProtectionView made={made} />,
        about: "Hand in each route with its protection, who verified it and over which way, and where your scans looked from. What works over one way is never said of another.",
        wants: [["routes", "id, host, also (other names and addresses), control, families, sessions, and where known regions, platform_lets_past and verified"], ["looks", "each scan or retest, with looked_from copied from its result"], ["verify_again_after_days", "after how many days a verification has to be made again"]],
      },
      {
        title: "What the firewall stopped", url: "/api/engine/asked/firewall", example: EXAMPLES.firewall, testId: "ask-firewall", view: (made: Doc) => <FirewallView made={made} />,
        about: "Hand in the export of your firewall's rules and lines of its own log. A rule that only counts stopped nothing.",
        wants: [["first line", "schema firewall_export_v1, vendor (aws_wafv2, cloudflare, azure_application_gateway or azure_front_door), and the export"], ["each line after it", "one line of the firewall's log, as it wrote it"], ["log_holds_every_request", "true only where the log leaves no request out: without it, a request that is not in the log is not known"]],
      },
    ],
  },
};

export default function Ask({ params }: { params?: { question?: string } }) {
  const key = params?.question ?? "", page = Object.hasOwn(PAGES, key) ? PAGES[key] : null;
  if (page === null) return <NotFound />;
  const together = tabsAt(`/ask/${key}`);
  return (
    <div className="space-y-6 p-6" data-ask-page={key} key={key}>
      <PageHeader title={page.title} icon={<FileQuestion className="h-8 w-8" />} description={page.about} />
      {together.length > 0 && (
        <nav className="inline-flex flex-wrap overflow-hidden rounded-lg border border-border/60" aria-label="Pages that belong together">
          {together.map((tab) => (
            <Link key={tab.path} href={tab.path} aria-current={tab.path === `/ask/${key}` ? "page" : undefined}
              className={cn("px-3 py-1.5 text-[12px] font-medium transition-colors", tab.path === `/ask/${key}` ? "bg-primary/15 text-primary" : "text-muted-foreground hover:bg-surface-1/50 hover:text-foreground")}>{tab.label}</Link>
          ))}
        </nav>
      )}
      <p className="text-[13px] text-foreground">If harm is being done now, stop it first: <Link href="/stops" className="font-medium text-primary underline-offset-2 hover:underline">Stops</Link>. No stop waits for this page.</p>
      {page.asks.map((one) => <Question key={one.url} {...one} />)}
    </div>
  );
}
