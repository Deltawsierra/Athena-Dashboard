import { createContext, useContext } from "react";
import { changesClients } from "@shared/roles";

/** The role of the signed-in account, as the app holds it since the sign-in (App.tsx). Asked nobody again. */
export const AccountRole = createContext<string | null>(null);

/** Whether this account adds and changes clients. A role that is not known hides nothing: the server decides. */
export function useChangesClients(): boolean {
  const role = useContext(AccountRole);
  return role === null || changesClients(role);
}
