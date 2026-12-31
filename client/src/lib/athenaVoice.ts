/**
 * Which of her two wordings Athena speaks in (shared/athena-words.ts): with character, or plain.
 *
 * Each person chooses in the account menu (components/VoiceSwitch.tsx), and the choice stays in this browser for this
 * person. Somebody who has not chosen begins with character. An administrator can set plain for everybody
 * (server/athena-voice.ts), and that wins.
 *
 * IN DOUBT, PLAIN: while the server's answer or the person is not in hand, when either could not be read, and when what
 * this browser kept cannot be read. No stop reads anything here, and none of its words is here.
 */
import { useCallback, useContext, useSyncExternalStore } from "react";
import { QueryClientContext, useQuery } from "@tanstack/react-query";

import type { PublicUser } from "@shared/schema";
import { wordsOf, type Place, type VoiceAnswer } from "@shared/athena-words";
import { loaded, type Loaded } from "@/lib/loaded";
import { queryClient } from "@/lib/queryClient";

export type Voice = "character" | "plain";

const place = (person: string) => `athena.voice.v1.${person}`;
/** Chosen since this page was loaded: it holds also where the browser keeps nothing. */
const chosen = new Map<string, Voice>();
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};

/** What this person chose; somebody who chose nothing yet begins with character. */
export function voiceOf(person: string | null): Voice {
  if (person === null) return "plain";
  const now = chosen.get(person);
  if (now !== undefined) return now;
  try {
    const kept = window.localStorage.getItem(place(person));
    return kept === null || kept === "character" ? "character" : "plain";
  } catch {
    return "plain";
  }
}

/** Keep it for this person. False where the browser did not take it: it then holds until the page is loaded anew. */
export function chooseVoice(person: string, voice: Voice): boolean {
  chosen.set(person, voice);
  let kept = true;
  try {
    window.localStorage.setItem(place(person), voice);
  } catch {
    kept = false;
  }
  listeners.forEach((listener) => listener());
  return kept;
}

export interface VoiceStands { person: string | null; mine: Voice; answer: Loaded<VoiceAnswer>; character: boolean }

export function useVoice(): VoiceStands {
  // A part drawn by itself, outside the app's own provider, still has its words.
  const client = useContext(QueryClientContext) ?? queryClient;
  const answer = loaded(useQuery<VoiceAnswer>({ queryKey: ["/api/athena-voice"] }, client));
  const who = loaded(useQuery<{ user: PublicUser | null }>({ queryKey: ["/api/auth/check"] }, client));
  const person = who.state === "ready" ? who.data?.user?.id ?? null : null;
  const mine = useSyncExternalStore(subscribe, () => voiceOf(person));
  return { person, mine, answer, character: mine === "character" && answer.state === "ready" && answer.data?.allowed === true };
}

/** `say(WORDS.testCreated)`: the words of a place, in the wording that holds for whoever reads. */
export function useAthenaWords(): <A extends unknown[]>(place: Place<A>, ...of: A) => string {
  const { character } = useVoice();
  return useCallback((which, ...of) => wordsOf(character, which, ...of), [character]);
}
