/**
 * The switch in the account menu: whether Athena speaks with full character, a trace of it, or plain, for this person in this browser
 * (lib/athenaVoice.ts). Where an administrator set plain for everybody it says so, and nothing can be chosen.
 *
 * It is drawn inside the open menu alone, so the shell keeps no read of it open on a page.
 */
import { DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem } from "@/components/ui/dropdown-menu";
import { chooseVoice, useVoice } from "@/lib/athenaVoice";
import type { Voice } from "@shared/athena-words";

export default function VoiceSwitch() {
  const { person, mine, answer } = useVoice();
  const plainForAll = answer.state === "error" || (answer.state === "ready" && answer.data?.allowed !== true);
  return (
    <>
      <DropdownMenuLabel className="pb-0.5 text-[12px] font-medium text-muted-foreground" id="voice-label">Athena speaks</DropdownMenuLabel>
      <DropdownMenuRadioGroup aria-labelledby="voice-label" value={plainForAll ? "plain" : mine} onValueChange={(voice) => { if (person !== null) chooseVoice(person, voice as Voice); }} data-testid="voice-switch">
        {([["full", "Full"], ["trace", "A trace"], ["plain", "Plain"]] as const).map(([voice, says]) => (
          // The menu stays open, so the choice is seen where it was made.
          <DropdownMenuRadioItem key={voice} value={voice} disabled={plainForAll || person === null} onSelect={(event) => event.preventDefault()} data-testid={`voice-${voice}`}>{says}</DropdownMenuRadioItem>
        ))}
      </DropdownMenuRadioGroup>
      {plainForAll && (
        <p className="px-2 pb-1.5 text-[12px] leading-4 text-muted-foreground" data-testid="voice-plain-for-all">
          {answer.state === "ready" && answer.data?.changed ? "An administrator set plain for everybody." : "Whether she may speak with character could not be read, so it is plain."}
        </p>
      )}
    </>
  );
}
