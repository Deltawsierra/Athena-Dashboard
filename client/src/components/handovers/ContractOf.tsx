/**
 * Which recorded contract of the customer a signed result names, and how many additions to it (athena-backend
 * assurance/achilles_results.py), read when somebody asks for it. The result names records by their digests, and the
 * service held it against neither: its own line says so and stands beside them. A result that names none, a list that
 * does not hold this result and an older backend are three different sentences.
 */
import { OnDemand } from "@/components/authority/history";
import { Digest, Fact } from "@/components/authority/parts";
import { FromBackend, useStored } from "@/components/asked/FromTheBackend";
import { NOTE, WARN, lines } from "@/components/records/parts";
import { obj, text, type Doc } from "@/lib/economics";

export function ContractView({ answer, digest }: { answer: Doc; digest: string }) {
  if (!Array.isArray(answer.results)) return <p className={WARN}>The answer could not be read, so which contract this result names is not known.</p>;
  const result = answer.results.map(obj).find((one) => one?.evidence_digest === digest) ?? null, contract = obj(result?.contract);
  if (result === null) return <p className={NOTE} data-testid="result-contract">Not known: this result is not among the newest results listed for this deployment.</p>;
  if (result.contract === undefined) return <p className={NOTE} data-testid="result-contract">Not known: this Athena-Backend does not say which contract a result names. A newer version does.</p>;
  if (contract === null) return <p className={NOTE} data-testid="result-contract">{result.contract === null ? "No recorded contract is shown for this result." : "Which contract it names could not be read."}</p>;
  const additions = lines(contract.additions), said = lines(result.not_checked).filter((line) => /recorded contract/.test(line));
  return (
    <div className="space-y-1" data-testid="result-contract">
      <Fact label="The recorded contract it names"><Digest value={text(contract.authorization)} absent="not known" /></Fact>
      <Fact label="Additions to it">{!Array.isArray(contract.additions) ? "not known" : additions.length === 0 ? "none" : <span className="space-y-1">{additions.map((one) => <Digest key={one} value={one} />)}</span>}</Fact>
      {said.map((line) => <p key={line} className={NOTE}>Not checked: {line}</p>)}
    </div>
  );
}

function Read({ deployment, digest }: { deployment: string; digest: string }) {
  const read = useStored([`/api/assurance/deployments/${encodeURIComponent(deployment)}/achilles-scan-results`]);
  return <FromBackend read={read} what="the signed results">{(answer) => <ContractView answer={answer} digest={digest} />}</FromBackend>;
}
export default function ContractOf({ deployment, digest }: { deployment: string; digest: string }) {
  return <OnDemand label="the contract this result names" testId="contract-of-result">{() => <Read deployment={deployment} digest={digest} />}</OnDemand>;
}
