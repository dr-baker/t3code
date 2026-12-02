import { createContext } from "react";
import type { MessageId, ModelSelection, ServerProvider, ThreadId } from "@t3tools/contracts";
import { MODEL_COMPARE_LIMITS } from "@t3tools/contracts";
import { createModelSelection } from "@t3tools/shared/model";
import { newMessageId } from "../../lib/utils";

export interface CompareBroadcastPayload {
  readonly sourceThreadId: ThreadId;
  readonly text: string;
}

export function compareBroadcastTargets(
  contenderIds: ReadonlyArray<ThreadId>,
  previous: ReadonlyArray<readonly [ThreadId, MessageId]> | undefined,
): ReadonlyMap<ThreadId, MessageId> {
  return previous
    ? new Map(previous.filter(([id]) => contenderIds.includes(id)))
    : new Map(contenderIds.map((id) => [id, newMessageId()]));
}

export interface CompareBroadcastControl {
  readonly count: number;
  readonly onBroadcast: (payload: CompareBroadcastPayload) => Promise<boolean>;
}

export interface CompareColumnContextValue {
  readonly focused: boolean;
  readonly broadcast: CompareBroadcastControl;
  readonly rightPanelPortalTarget: HTMLElement | null;
  readonly onFocus: () => void;
}

export const CompareColumnContext = createContext<CompareColumnContextValue | null>(null);

export function resolveFocusedContenderId(
  contenderIds: ReadonlyArray<ThreadId>,
  currentFocusedId: ThreadId | null,
): ThreadId | null {
  if (contenderIds.length === 0) return null;
  if (currentFocusedId !== null && contenderIds.includes(currentFocusedId)) {
    return currentFocusedId;
  }
  return contenderIds[0] ?? null;
}

export function isBroadcastSubmitShortcut(
  event: Pick<KeyboardEvent, "key" | "shiftKey" | "metaKey" | "ctrlKey" | "altKey">,
  mac: boolean,
): boolean {
  if (event.key !== "Enter" || !event.shiftKey || event.altKey) return false;
  return mac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
}

export function modelIdentityKey(selection: Pick<ModelSelection, "instanceId" | "model">): string {
  return `${selection.instanceId}::${selection.model}`;
}

export function defaultCompareSelections(input: {
  readonly providers: ReadonlyArray<ServerProvider>;
  readonly currentSelection: ModelSelection | null;
  readonly rewriteCouncil?: ReadonlyArray<ModelSelection> | undefined;
  readonly maxDefaults?: number | undefined;
}): ReadonlyArray<ModelSelection> {
  const maxDefaults = Math.min(input.maxDefaults ?? 3, MODEL_COMPARE_LIMITS.maxContenders);
  const availableProviders = input.providers.filter(
    (provider) =>
      provider.enabled &&
      provider.status === "ready" &&
      provider.models.some((model) => !model.isCustom || model.slug.length > 0),
  );
  const providerById = new Map(
    availableProviders.map((provider) => [provider.instanceId, provider] as const),
  );
  const picked: ModelSelection[] = [];
  const seen = new Set<string>();
  const add = (selection: ModelSelection) => {
    if (picked.length >= maxDefaults) return;
    const provider = providerById.get(selection.instanceId);
    if (!provider) return;
    const key = modelIdentityKey(selection);
    if (seen.has(key)) return;
    seen.add(key);
    picked.push(selection);
  };

  if (input.currentSelection) {
    add(input.currentSelection);
  }
  const currentProvider = input.currentSelection
    ? providerById.get(input.currentSelection.instanceId)
    : undefined;
  if (currentProvider?.instanceId === "devReplay") {
    for (const model of currentProvider.models) {
      add(createModelSelection(currentProvider.instanceId, model.slug));
      if (picked.length >= maxDefaults) break;
    }
    return picked;
  }
  for (const seat of input.rewriteCouncil ?? []) {
    add(seat);
  }
  for (const provider of availableProviders) {
    const firstModel = provider.models[0];
    if (firstModel) {
      add(createModelSelection(provider.instanceId, firstModel.slug));
    }
    if (picked.length >= maxDefaults) break;
  }
  for (const provider of availableProviders) {
    for (const model of provider.models) {
      add(createModelSelection(provider.instanceId, model.slug));
      if (picked.length >= maxDefaults) break;
    }
    if (picked.length >= maxDefaults) break;
  }
  return picked;
}
