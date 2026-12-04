import { useAtomValue } from "@effect/atom-react";
import { msg } from "gt-react-native";
import * as Equivalence from "effect/Equivalence";
import { AsyncResult, Atom } from "effect/reactivity";
import { Platform } from "react-native";
import {
  NAVIGATION_TAB_LABELS,
  navigationCustomizationAvailable,
  resolveHiddenNavigationTabs,
  enabledNavigationTabs,
  sharedSlotAbsentee,
  type NavigationTab,
} from "./navigation-tab-order";
import type { AppSymbolName } from "../../../components/ui/AppSymbol";
import { mobilePreferencesAtom } from "../../../state/preferences";
import { PullRequestGlyph } from "../../pull-requests/pullRequestGlyphs";
import { useWorkspaceTabsSelector } from "./WorkspaceTabsContext";
import { resolveWorkspaceTabOrder } from "./workspace-tabs-state";

export const WORKSPACE_TAB_LABELS = {
  ...NAVIGATION_TAB_LABELS,
  ...(Platform.OS === "ios"
    ? {
        threads: msg("Chats", { $context: "navigation tab, list of chat threads" }),
        pullRequests: msg("PRs", { $context: "navigation tab, pull requests" }),
      }
    : {}),
};

export const NAVIGATION_TAB_ICONS = {
  threads: "text.bubble",
  pullRequests: PullRequestGlyph.pullRequest,
  issues: "git.issue",
  workflows: "point.3.connected.trianglepath.dotted",
  usage: "chart.bar.xaxis",
} as const satisfies Readonly<Record<NavigationTab, AppSymbolName>>;

const navigationTabOrderAtom = Atom.make((get) => {
  const preferences = get(mobilePreferencesAtom);
  return resolveWorkspaceTabOrder(
    AsyncResult.isSuccess(preferences) ? preferences.value.navigationTabOrder : undefined,
  );
}).pipe(Atom.withEquality(Equivalence.Array(Equivalence.String)));

const hiddenNavigationTabsAtom = Atom.make((get) => {
  const preferences = get(mobilePreferencesAtom);
  return navigationCustomizationAvailable() && AsyncResult.isSuccess(preferences)
    ? resolveHiddenNavigationTabs(preferences.value.hiddenNavigationTabs)
    : [];
}).pipe(Atom.withEquality(Equivalence.Array(Equivalence.String)));

export function useNavigationTabOrder() {
  return useAtomValue(navigationTabOrderAtom);
}

export function useHiddenNavigationTabs() {
  const hidden = useAtomValue(hiddenNavigationTabsAtom);
  const sharedSlotTab = useAtomValue(mobilePreferencesAtom, (preferences) =>
    AsyncResult.isSuccess(preferences) ? preferences.value.sharedSlotTab : undefined,
  );
  const selected = useWorkspaceTabsSelector((state) => state.selectedTab) ?? "threads";
  return [...hidden, sharedSlotAbsentee(selected, sharedSlotTab)];
}

export function useEnabledNavigationTabs() {
  const order = useNavigationTabOrder();
  const hidden = useHiddenNavigationTabs();
  return enabledNavigationTabs(order, hidden);
}
