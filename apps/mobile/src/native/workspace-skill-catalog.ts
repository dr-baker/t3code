import { createContext, use } from "react";
import { useAtomMount } from "@effect/atom-react";
import { Atom } from "effect/reactivity";
export const idleWorkspaceSnapshotRefreshAtom: Atom.Atom<unknown> = Atom.make<void>(undefined);

export const WorkspaceSkillCatalogContext = createContext<Atom.Atom<unknown>>(
  idleWorkspaceSnapshotRefreshAtom,
);

/** A rendered skill reference needs the workspace catalog even if the editor never opens. */
export function WorkspaceSkillCatalogSubscription() {
  useAtomMount(use(WorkspaceSkillCatalogContext));
  return null;
}
