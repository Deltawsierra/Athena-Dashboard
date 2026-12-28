/**
 * What a device is set to (athena-backend assurance/records/devices.py), in four answers that
 * are never taken for one another: what each setting should be, what it was read as, who read it
 * and when, and whether an alarm apart from the device would sound.
 *
 * What nobody read, or was read too long ago, is "not known". A password or a code is never
 * shown: only whether it is as it was set. Read only: nothing here asks or sets a device, and a
 * sheet, a reading and an alarm test are recorded on Athena-Backend.
 */
import { useState } from "react";
import { Thermometer } from "lucide-react";
import { known, whole } from "@/lib/assuranceRecords";
import { list, obj, text, type Doc } from "@/lib/economics";
import { OnDemand } from "@/components/authority/history";
import { Absent, Chip, Fact, Section, When, type Tone } from "@/components/authority/parts";
import { CARD, NOTE, NOT_KNOWN, RecordPages, SERVED, Say, WARN, counted, lines } from "./parts";

const READS: Record<string, Tone> = { "as it should be": "info", different: "critical", "not known": "caution" };
const ALARM: Record<string, { chip: string; tone: Tone }> = {
  yes: { chip: "a separate alarm would sound", tone: "info" }, no: { chip: "no separate alarm would sound", tone: "critical" }, "not known": { chip: "whether a separate alarm would sound is not known", tone: "caution" },
};
const SECRET: Record<string, string> = { as_set: "as it was set", not_as_set: "not as it was set" };

const inUnit = (value: unknown, unit: unknown) => `${text(value)}${text(unit) === null ? "" : ` ${unit}`}`;

/** What a device needs somebody for, in short lines; none is not "fine": what is not known is counted apart. */
export function needsOf(device: Doc): { needs: string[]; notKnown: number | null } {
  const reading = obj(device.reading), alarm = obj(reading?.alarm);
  if (reading === null || reading.readable !== true || !Array.isArray(reading.settings)) return { needs: [`it cannot be read: ${text(reading?.because) ?? "why was not said"}`], notKnown: null };
  const needs = reading.settings.map(obj).filter((one): one is Doc => one?.reads === "different").map((one) => one.secret === true
    ? `${text(one.what) ?? "a setting"}: not as it was set`
    : `${text(one.what) ?? "a setting"}: should be ${inUnit(one.should_be, one.unit)}, was read as ${inUnit(one.read, one.unit)}`);
  if (alarm?.would_sound === "no") needs.push(`no separate alarm would sound: ${text(alarm.because) ?? "why was not said"}`);
  if (reading.overdue === true) needs.push(`its open questions were to be looked at by ${text(reading.review_by) ?? "a day that was not said"}`);
  return { needs, notKnown: whole(reading.not_known) };
}

function Setting({ one }: { one: Doc | null }) {
  if (one === null) return <li className={WARN}>A setting that could not be read.</li>;
  const reads = text(one.reads), secret = one.secret === true, read = text(one.read);
  return (
    <li className="space-y-0.5 border-t border-border/40 pt-2" data-testid="device-setting" data-reads={reads ?? ""}>
      <div className="flex flex-wrap items-center gap-2 text-[13px]">
        <Say value={one.what} absent="a setting with no name" />
        <Chip tone={known(READS, reads) ?? "critical"}>{known(READS, reads) === null ? `not recognised here: ${reads ?? "nothing served"}` : reads}</Chip>
      </div>
      <div className="grid gap-x-4 gap-y-0.5 md:grid-cols-3">
        <Fact label="Should be">{secret ? <Absent>a password or a code: its value is not recorded</Absent> : text(one.should_be) === null ? <Absent>{NOT_KNOWN}</Absent> : <span className="text-foreground">{inUnit(one.should_be, one.unit)}</span>}</Fact>
        <Fact label="Was read as">{read === null ? <Absent>{NOT_KNOWN}</Absent> : <span className="text-foreground">{secret ? known(SECRET, read) ?? NOT_KNOWN : inUnit(read, one.unit)}</span>}</Fact>
        <Fact label="Read by">{text(one.read_by) === null ? <Absent>nobody yet</Absent> : <><Say value={one.read_by} />, <When iso={text(one.read_at)} />, <Say value={one.how} absent="how was not said" /></>}</Fact>
      </div>
      {text(one.because) !== null && <p className={WARN}>Because {text(one.because)}.</p>}
    </li>
  );
}

function Alarm({ alarm }: { alarm: Doc | null }) {
  const would = text(alarm?.would_sound), word = known(ALARM, would);
  return (
    <div className="space-y-1 border-t border-border/40 pt-2" data-testid="device-alarm" data-would-sound={would ?? ""}>
      <Chip tone={word?.tone ?? "critical"}>{word?.chip ?? "what was said of an alarm could not be read"}</Chip>
      {text(alarm?.because) !== null && <p className={WARN}>Because {text(alarm?.because)}.</p>}
      {list(alarm?.tests).map(obj).map((test, index) => (
        <p key={index} className={NOTE}>
          <Say value={test?.alarm} absent="an alarm with no name" />: {test?.sounded === "yes" ? "sounded" : test?.sounded === "no" ? "did not sound" : "whether it sounded is not known"} when <Say value={test?.tested_by} absent="somebody not named" /> tested it, <When iso={text(test?.tested_at)} />, <Say value={test?.how} absent="how was not said" />.
          {" "}Apart from the device: {text(test?.separate) ?? NOT_KNOWN}.{text(test?.because) !== null && ` This counts as ${text(test?.would_sound) ?? NOT_KNOWN}, because ${test?.because}.`}
        </p>
      ))}
    </div>
  );
}

function Report({ row }: { row: Doc }) {
  const said = obj(row.said), values = obj(said?.values), hidden = new Set(lines(said?.hidden));
  return (
    <li className="space-y-0.5 border-t border-border/40 pt-1 text-[12px] text-muted-foreground" data-testid="device-report">
      <p><When iso={text(row.at)} />: {row.kind === "reading" ? <>read by <Say value={said?.read_by} />, <Say value={said?.how} /></> : row.kind === "alarm_test" ? <>an alarm test by <Say value={said?.tested_by} />, <Say value={said?.how} /></> : "a report of a kind not recognised here"}</p>
      {values !== null && <ul className="pl-3">{Object.entries(values).map(([name, value]) => <li key={name}>{name}: <span className="text-foreground">{value === null ? "left out, since it is marked as a password or a code now" : hidden.has(name) ? known(SECRET, text(value)) ?? NOT_KNOWN : text(value) ?? NOT_KNOWN}</span></li>)}</ul>}
      {row.kind === "alarm_test" && <p className="pl-3"><Say value={said?.alarm} />: sounded {text(said?.sounded) ?? NOT_KNOWN}; apart from the device {text(said?.separate) ?? NOT_KNOWN}</p>}
    </li>
  );
}

function Device({ deployment, row, open, setOpen }: { deployment: string; row: Doc; open: string | null; setOpen: (key: string | null) => void }) {
  const reading = obj(row.reading), readable = reading?.readable === true && Array.isArray(reading.settings), key = text(row.key), different = whole(reading?.different), notKnown = whole(reading?.not_known);
  return (
    <li className={CARD} data-testid="device" data-key={key ?? ""}>
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-[13px] font-semibold text-foreground"><Say value={row.name} absent="a device with no name" /></h3>
        <span className={NOTE}>{key} version {whole(row.version) ?? NOT_KNOWN}</span>
        {!readable ? <Chip tone="critical">cannot be read</Chip> : reading.closed === true ? <Chip tone="info">every answer is as it should be</Chip> : (
          <>
            {different !== 0 && <Chip tone="critical">{different === null ? "how many differ is not known" : different === 1 ? "1 answer not as it should be" : `${different} answers not as they should be`}</Chip>}
            {notKnown !== 0 && <Chip tone="caution">{notKnown === null ? "how many are not known was not said" : `${counted(notKnown, "answer")} not known`}</Chip>}
          </>
        )}
        {reading?.overdue === true && <Chip tone="warning">its day to be looked at has gone by</Chip>}
      </div>
      <div className="grid gap-x-4 gap-y-0.5 md:grid-cols-2">
        <Fact label="Where it stands"><Say value={row.place} /></Fact>
        <Fact label="Who answers its open questions"><Say value={reading?.owner} absent={NOT_KNOWN} />, by <When iso={text(reading?.review_by)} absent="a day that is not known" /></Fact>
        <Fact label="A reading counts for">{whole(row.fresh_days) === null ? "any time: no limit is set" : counted(whole(row.fresh_days)!, "day")}</Fact>
        <Fact label="Sheet recorded"><When iso={text(row.recorded_at)} /> by <Say value={row.recorded_by} /></Fact>
      </div>
      {!readable ? <p className={WARN}>{text(reading?.because) ?? "Why it cannot be read was not said"}. What this device is set to is not known.</p> : (
        <>
          {text(reading.because) !== null && <p className={WARN}>{text(reading.because)}.</p>}
          <ul className="space-y-2">{list(reading.settings).map((one, index) => <Setting key={index} one={obj(one)} />)}</ul>
          <Alarm alarm={obj(reading.alarm)} />
          {reading.older_reports_not_read === true && <p className={NOTE}>Older reports than were read for this are on record.</p>}
        </>
      )}
      {key !== null && (
        <OnDemand label="everything that was handed in" testId="device-reports" open={open === key} onToggle={(now) => setOpen(now ? key : null)}>
          {() => (
            <RecordPages deployment={deployment} named={{ path: SERVED.devices.path, list: "reports", counted: "report_count", what: "what was handed in of this device", inner: { list: "reports", id: key } }} none="Nobody has handed in a reading or an alarm test of this device.">
              {(page) => <ul className="space-y-2">{page.rows.map((one, index) => <Report key={text(one.uuid) ?? index} row={one} />)}</ul>}
            </RecordPages>
          )}
        </OnDemand>
      )}
    </li>
  );
}

export default function Devices({ deployment }: { deployment: string }) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <Section title="Devices" icon={<Thermometer className="h-4 w-4 text-primary" />} testId="devices-section">
      <p className={NOTE}>What each device should be set to and what somebody read at it. A person or a tool of yours handed this in: nothing here asked the device, and a value that was sent to it is not a reading.</p>
      <RecordPages deployment={deployment} named={SERVED.devices} none="No device is recorded for this deployment, so what its devices are set to is not known here.">
        {(page) => <ul className="space-y-3">{page.rows.map((row, index) => <Device key={text(row.uuid) ?? index} deployment={deployment} row={row} open={open} setOpen={setOpen} />)}</ul>}
      </RecordPages>
    </Section>
  );
}
