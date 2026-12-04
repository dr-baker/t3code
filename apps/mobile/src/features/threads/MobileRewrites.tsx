import { useAtomValue } from "@effect/atom-react";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import {
  formatCostAmount,
  getRewriteCandidateCost,
  getThreadRunCost,
} from "@t3tools/client-runtime/state/usage";
import {
  CommandId,
  type ChatAttachment,
  type OrchestrationV2Run,
  type RunId,
  type ScopedThreadRef,
  type ThreadCost,
  type ThreadId,
} from "@t3tools/contracts";
import {
  htmlRenderFromToolItem,
  mcpAppFromToolItem,
  sentMessageFromToolItem,
} from "@t3tools/shared/toolOutput";
import { turnItemDetailRevision } from "@t3tools/client-runtime/work-log/item-detail";
import { rewriteModelLabel } from "@t3tools/shared/model";
import * as Option from "effect/Option";
import { AsyncResult } from "effect/reactivity";
import { useGT } from "gt-react-native";
import { createContext, use, useCallback, useRef, useState, type ReactNode } from "react";
import { Pressable, ScrollView, View, type ColorValue } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { SymbolView } from "../../components/ui/AppSymbol";
import { AppText as Text } from "../../components/ui/AppText";
import { Button } from "../../components/ui/Button";
import { confirm } from "../../components/ui/Dialog";
import { IconButton } from "../../components/ui/IconButton";
import { PaneSheet } from "../../components/ui/PaneSheet";
import { SheetHeader } from "../../components/ui/SheetHeader";
import { cn } from "../../lib/cn";
import { formSheetDetents } from "../../native/sheet-surface";
import { uuidv4 } from "../../lib/uuid";
import { orchestrationEnvironment } from "../../state/orchestration";
import { serverEnvironment } from "../../state/server";
import { environmentShell } from "../../state/shell";
import {
  environmentThreadDetails,
  environmentThreadShells,
  threadEnvironment,
} from "../../state/threads";
import { useQuietThreadShell } from "../../state/entities";
import { useAtomCommand } from "../../state/use-atom-command";
import { ThreadHtmlRender } from "./HtmlRenderWebView";
import { ThreadMcpApp } from "./McpAppWebView";
import { useOpenLinkedThread } from "./useOpenLinkedThread";

type AnswerProps = {
  threadRef: ScopedThreadRef;
  runId: RunId;
  renderText: (text: string) => ReactNode;
  renderAttachments: (attachments: ReadonlyArray<ChatAttachment>) => ReactNode;
  width: number;
  iconColor: ColorValue;
};

function MobileAnswer({
  threadRef,
  runId,
  renderText,
  renderAttachments,
  width,
  iconColor,
}: AnswerProps) {
  const gt = useGT();
  const detail = useAtomValue(environmentThreadDetails.quietThreadAtom(threadRef));
  const status = detail?.projection.runs.find((r) => r.id === runId)?.status;
  const history = useAtomValue(environmentThreadDetails.historyAtom(threadRef));
  const loadEarlier = useAtomCommand(threadEnvironment.loadEarlierHistory, {
    reportFailure: false,
  });
  const items = useAtomValue(environmentThreadDetails.visibleTurnItemsAtom(threadRef)).filter(
    (row) => row.sourceThreadId === threadRef.threadId && row.item.runId === runId,
  );
  const reachedRunStart = items.some(
    ({ item }) => item.type === "user_message" && item.inputIntent === "turn_start",
  );
  const output = items.map(({ item, sourceItemId }) => {
    if (item.type === "dynamic_tool") {
      const htmlRender = item.status === "completed" ? htmlRenderFromToolItem(item) : undefined;
      if (htmlRender)
        return (
          <ThreadHtmlRender
            key={item.id}
            environmentId={threadRef.environmentId}
            threadId={threadRef.threadId}
            render={htmlRender}
            frameWidth={width}
            iconColor={iconColor}
          />
        );
      const sent = item.status === "completed" ? sentMessageFromToolItem(item) : undefined;
      if (sent !== undefined) return <View key={item.id}>{renderText(sent)}</View>;
      const app = mcpAppFromToolItem(item);
      if (app)
        return (
          <ThreadMcpApp
            key={item.id}
            environmentId={threadRef.environmentId}
            threadId={threadRef.threadId}
            conversationThreadId={threadRef.threadId}
            itemId={sourceItemId}
            revision={turnItemDetailRevision(item)}
            app={app}
            width={width}
          />
        );
      return null;
    }
    if (item.type === "proposed_plan") {
      return <View key={item.id}>{renderText(item.markdown)}</View>;
    }
    if (item.type !== "assistant_message") return null;
    const attachments = item.attachments ?? [];
    return item.text || attachments.length ? (
      <View key={item.id}>
        {item.text ? renderText(item.text) : null}
        {renderAttachments(attachments)}
      </View>
    ) : null;
  });
  return (
    <View className="gap-3">
      {history.hasMoreHistory && !reachedRunStart ? (
        <Button
          label={history.loading ? gt("Loading earlier output…") : gt("Load earlier output")}
          size="compact"
          tone="text"
          disabled={history.loading}
          onPress={() =>
            void loadEarlier({
              environmentId: threadRef.environmentId,
              input: { threadId: threadRef.threadId },
            })
          }
        />
      ) : null}
      {history.error && !reachedRunStart ? (
        <Text className="text-foreground-secondary">{history.error}</Text>
      ) : null}
      {output.some(Boolean) ? (
        output
      ) : (
        <Text className="text-foreground-secondary">
          {status === "failed"
            ? gt("This rewrite failed.")
            : status === "interrupted" || status === "cancelled" || status === "rolled_back"
              ? gt("This rewrite was interrupted.")
              : status === "completed"
                ? gt("This answer has no visible output.")
                : gt("Waiting for the answer…")}
        </Text>
      )}
    </View>
  );
}

type RewriteGroup = NonNullable<OrchestrationV2Run["rewrites"]>;
type RewriteAction =
  | { type: "thread.rewrites.start" }
  | { type: "thread.rewrites.select"; candidateThreadId: ThreadId | null }
  | {
      type: "thread.rewrites.regenerate";
      expectedCandidateThreadId: ThreadId;
      expectedSelectedThreadId: ThreadId | null;
    };

function useMobileRewritesController(threadRef: ScopedThreadRef) {
  const config = useAtomValue(serverEnvironment.configValueAtom(threadRef.environmentId));
  const parent = useQuietThreadShell(threadRef);
  const canOperate =
    useAtomValue(
      orchestrationEnvironment.v2.dispatchCommand.permissionAtom(threadRef.environmentId, {
        type: "thread.rewrites.start",
      }),
    ) && parent?.archivedAt === null;
  const dispatch = useAtomCommand(orchestrationEnvironment.v2.dispatchCommand, {
    reportFailure: false,
  });
  const [reader, setReader] = useState<"closed" | "open" | "closing">("closed");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const session = useRef(0);
  const pendingSession = useRef<number | null>(null);

  async function submit(runId: RunId, action: RewriteAction) {
    const submittedSession = session.current;
    if (!canOperate || pendingSession.current === submittedSession) return;
    pendingSession.current = submittedSession;
    setBusy(true);
    setError("");
    const failure = await dispatch({
      environmentId: threadRef.environmentId,
      input: {
        ...action,
        commandId: CommandId.make(uuidv4()),
        threadId: threadRef.threadId,
        runId,
        createdBy: "user",
        creationSource: "mobile",
      },
    }).then(
      (result) =>
        AsyncResult.isFailure(result) ? { cause: squashAtomCommandFailure(result) } : null,
      (cause: unknown) => ({ cause }),
    );
    if (pendingSession.current === submittedSession) pendingSession.current = null;
    if (session.current !== submittedSession) return false;
    setBusy(false);
    if (failure) {
      const { cause } = failure;
      setError(cause instanceof Error ? cause.message : String(cause));
      return false;
    }
    if (action.type === "thread.rewrites.select") {
      setReader((current) => (current === "open" ? "closing" : current));
    }
    return true;
  }

  return {
    config,
    canOperate,
    reader,
    setReader,
    error,
    busy,
    submit,
    showReader: (runId: RunId, group: OrchestrationV2Run["rewrites"]) => {
      session.current += 1;
      setBusy(false);
      setError("");
      setReader("open");
      if (!group && config?.settings.rewriteCouncil.length) {
        void submit(runId, { type: "thread.rewrites.start" });
      }
    },
  };
}

function RewriteChoice({
  title,
  model,
  cost,
  selected,
  onPress,
}: {
  title: string;
  model?: string;
  cost: string | null;
  selected: boolean;
  onPress: () => void;
}) {
  const gt = useGT();
  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityLabel={[
        title,
        model,
        cost && gt("Estimated API cost {amount}", { amount: cost }),
      ]
        .filter(Boolean)
        .join(", ")}
      accessibilityState={{ selected }}
      className={cn(
        "min-h-16 justify-center gap-0.5 rounded-xl border px-3 py-2",
        model ? "w-36" : "w-24",
        selected ? "border-primary-text bg-subtle-strong" : "border-border bg-subtle",
      )}
      onPress={onPress}
    >
      <Text numberOfLines={1} className="text-sm font-t3-medium text-foreground">
        {title}
      </Text>
      {model || cost ? (
        <View className="flex-row items-baseline gap-1.5">
          {model ? (
            <Text numberOfLines={1} className="shrink text-xs text-foreground-secondary">
              {model}
            </Text>
          ) : null}
          {cost ? (
            <Text className="shrink-0 text-xs tabular-nums text-foreground-secondary">{cost}</Text>
          ) : null}
        </View>
      ) : null}
    </Pressable>
  );
}

function MobileRewritesReader(
  props: AnswerProps & {
    group: OrchestrationV2Run["rewrites"];
    controller: ReturnType<typeof useMobileRewritesController>;
  },
) {
  const gt = useGT();
  const insets = useSafeAreaInsets();
  const { threadRef, runId, group, controller } = props;
  const { config, canOperate, reader, setReader, error, busy, submit } = controller;
  const settings = useAtomValue(serverEnvironment.settingsValueAtom(threadRef.environmentId));
  const hasCouncil = (settings?.rewriteCouncil.length ?? 0) > 0;
  const [viewed, setViewed] = useState<ThreadId | null | undefined>();
  const hasShellSnapshot = useAtomValue(environmentShell.hasSnapshotAtom(threadRef.environmentId));
  const liveCandidates = useAtomValue(
    environmentThreadShells.rewriteCandidateIdsAtom(threadRef.environmentId, group),
  );
  const preferred = group?.candidates.find(({ threadId }) => threadId === group.selectedThreadId);
  const firstLive = hasShellSnapshot
    ? group?.candidates.find(({ threadId }) => liveCandidates.has(threadId))
    : group?.candidates[0];
  const current =
    viewed === null
      ? undefined
      : (group?.candidates.find(({ threadId }) => threadId === viewed) ??
        (preferred && (!hasShellSnapshot || liveCandidates.has(preferred.threadId))
          ? preferred
          : firstLive));
  const currentRef = current ? { ...threadRef, threadId: current.threadId } : null;
  const currentShell = useQuietThreadShell(currentRef);
  const needsInput = Boolean(
    currentShell?.hasPendingUserInput || currentShell?.hasPendingApprovals,
  );
  const openLinked = useOpenLinkedThread();
  const afterClose = useRef<ScopedThreadRef | null>(null);
  const openSideChat = (target: ScopedThreadRef) => {
    afterClose.current = target;
    setReader("closing");
  };
  const close = () => setReader("closing");
  const dismissed = () => {
    const target = afterClose.current;
    afterClose.current = null;
    setReader("closed");
    if (target) openLinked(target);
  };
  const candidatesPending = useAtomValue(
    environmentThreadShells.rewriteCandidatesPendingAtom(threadRef.environmentId, group),
  );
  const selectThreadCost = useCallback(
    (result: AsyncResult.AsyncResult<ThreadCost, unknown>) =>
      Option.getOrNull(AsyncResult.value(result)),
    [],
  );
  const threadCost = useAtomValue(
    serverEnvironment.threadCost({
      environmentId: threadRef.environmentId,
      input: { threadId: threadRef.threadId },
    }),
    selectThreadCost,
  );
  const originalRunCost = getThreadRunCost(threadCost, runId);
  const originalCost = formatCostAmount(originalRunCost?.breakdown?.direct ?? originalRunCost);
  const first = group?.candidates[0];
  const regenerate =
    group && first && config?.environment.capabilities.rewriteRegeneration
      ? ({
          icon: "arrow.clockwise",
          accessibilityLabel: gt("Regenerate rewrites"),
          disabled: !canOperate || busy || candidatesPending || !hasCouncil,
          onPress: () =>
            confirm({
              title: gt("Regenerate rewrites?"),
              message: gt(
                "The current council will replace these rewrites. The original answer will be shown in the thread.",
              ),
              confirmText: gt("Regenerate"),
              onConfirm: () =>
                void submit(runId, {
                  type: "thread.rewrites.regenerate",
                  expectedCandidateThreadId: first.threadId,
                  expectedSelectedThreadId: group.selectedThreadId,
                }).then((ok) => {
                  if (ok) setViewed(undefined);
                }),
            }),
        } as const)
      : null;

  return (
    <PaneSheet
      isOpen={reader === "open"}
      detents={formSheetDetents(0.9)}
      onDismiss={dismissed}
      onNativeDismiss={dismissed}
    >
      <View style={{ flex: 1, paddingBottom: insets.bottom }}>
        <SheetHeader
          presentation="inline"
          title={gt("Rewrites")}
          onClose={close}
          actions={regenerate ? [regenerate] : undefined}
        />
        {group ? (
          <View>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerClassName="gap-2 px-4 pb-3"
            >
              <RewriteChoice
                title={gt("Original")}
                cost={originalCost}
                selected={!current}
                onPress={() => setViewed(null)}
              />
              {group.candidates.map((seat, index) => (
                <RewriteChoice
                  key={seat.threadId}
                  title={
                    (seat.prompt && "name" in seat.prompt ? seat.prompt.name : undefined) ??
                    (seat.prompt?.source === "default"
                      ? gt("Built-in prompt")
                      : seat.prompt?.source === "council"
                        ? gt("Shared prompt")
                        : seat.prompt?.source === "custom"
                          ? gt("Custom prompt")
                          : gt("Rewrite {number}", { number: index + 1 }))
                  }
                  model={rewriteModelLabel(seat.modelSelection)}
                  cost={formatCostAmount(getRewriteCandidateCost(threadCost, runId, seat.threadId))}
                  selected={seat.threadId === current?.threadId}
                  onPress={() => setViewed(seat.threadId)}
                />
              ))}
            </ScrollView>
          </View>
        ) : null}
        <View style={{ flex: 1, minHeight: 0 }}>
          <ScrollView key={current?.threadId ?? "original"} className="px-4" style={{ flex: 1 }}>
            <View className="py-3">
              {current && !currentShell ? (
                <Text className="text-foreground-secondary">
                  {hasShellSnapshot
                    ? gt("This side chat is no longer available.")
                    : gt("Loading side chat…")}
                </Text>
              ) : (
                <MobileAnswer
                  {...props}
                  threadRef={currentRef ?? threadRef}
                  runId={current?.runId ?? runId}
                />
              )}
            </View>
          </ScrollView>
        </View>
        <View className="gap-2 border-t border-border px-4 pt-3 pb-2" style={{ flexShrink: 0 }}>
          {error ? (
            <Text accessibilityRole="alert" className="text-danger-foreground">
              {error}
            </Text>
          ) : null}
          {current && currentRef && currentShell ? (
            needsInput ? (
              <Button
                label={gt("Respond")}
                tone="primary"
                fullWidth
                onPress={() => openSideChat(currentRef)}
              />
            ) : (
              <View className="flex-row items-center gap-2">
                <View className="flex-1">
                  <MobileUseAnswer
                    threadRef={currentRef}
                    seat={current}
                    selected={group?.selectedThreadId === current.threadId}
                    disabled={busy || !canOperate}
                    onUse={() =>
                      void submit(runId, {
                        type: "thread.rewrites.select",
                        candidateThreadId: current.threadId,
                      })
                    }
                  />
                </View>
                <IconButton
                  icon="arrow.up.right"
                  accessibilityLabel={gt("Open side chat")}
                  onPress={() => openSideChat(currentRef)}
                />
              </View>
            )
          ) : current ? null : group?.selectedThreadId ? (
            <Button
              label={gt("Use original")}
              fullWidth
              disabled={busy || !canOperate}
              onPress={() =>
                void submit(runId, { type: "thread.rewrites.select", candidateThreadId: null })
              }
            />
          ) : !group && hasCouncil ? (
            <Button
              label={busy ? gt("Starting rewrite council…") : gt("Generate rewrites")}
              fullWidth
              loading={busy}
              disabled={!canOperate}
              onPress={() => void submit(runId, { type: "thread.rewrites.start" })}
            />
          ) : !group && settings ? (
            <Text className="text-foreground-secondary">
              {gt("Choose a rewrite council in Settings → Threads.")}
            </Text>
          ) : null}
        </View>
      </View>
    </PaneSheet>
  );
}

const RewriteReaderContext = createContext<{
  canStart: boolean;
  open: (answer: AnswerProps) => void;
} | null>(null);

export function MobileRewriteReaderHost({
  threadRef,
  runs,
  children,
}: {
  threadRef: ScopedThreadRef;
  runs: ReadonlyMap<RunId, OrchestrationV2Run["rewrites"]>;
  children: ReactNode;
}) {
  const controller = useMobileRewritesController(threadRef);
  const [answer, setAnswer] = useState<AnswerProps | null>(null);
  return (
    <RewriteReaderContext
      value={{
        canStart: Boolean(controller.config) && controller.canOperate,
        open: (answer) => {
          setAnswer(answer);
          controller.showReader(answer.runId, runs.get(answer.runId));
        },
      }}
    >
      {children}
      {answer && controller.reader !== "closed" ? (
        <MobileRewritesReader
          key={answer.runId}
          {...answer}
          group={runs.get(answer.runId)}
          controller={controller}
        />
      ) : null}
    </RewriteReaderContext>
  );
}

export function MobileRewriteButton(
  props: AnswerProps & {
    group: OrchestrationV2Run["rewrites"];
    tintColor: ColorValue;
    buttonSize?: number;
    iconSize?: number;
  },
) {
  const gt = useGT();
  const reader = use(RewriteReaderContext);
  const { group, tintColor, buttonSize = 28, iconSize = 13 } = props;
  if (!reader || (!group && !reader.canStart)) return null;
  const candidateCount = group?.candidates.length ?? 0;
  const accessibilityLabel =
    candidateCount > 0 ? gt("Rewrites ({count})", { count: candidateCount }) : gt("Rewrites");
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      hitSlop={6}
      className="items-center justify-center"
      style={{ width: buttonSize, height: buttonSize }}
      onPress={() => reader.open(props)}
    >
      <SymbolView name="pencil.line" size={iconSize} tintColor={tintColor} />
    </Pressable>
  );
}

export function MobileRewrites(
  props: AnswerProps & {
    group: OrchestrationV2Run["rewrites"];
    adopted: RewriteGroup["candidates"][number] | undefined;
  },
) {
  const gt = useGT();
  const { threadRef, adopted, iconColor } = props;
  return (
    <View>
      {adopted ? (
        <View className="gap-2">
          <Text className="text-xs text-foreground-secondary">
            {gt("Rewrite · {model}", { model: rewriteModelLabel(adopted.modelSelection) })}
          </Text>
          <MobileAnswer
            {...props}
            threadRef={{ ...threadRef, threadId: adopted.threadId }}
            runId={adopted.runId}
          />
        </View>
      ) : null}
      <View className="mt-1 flex-row items-center gap-1">
        <MobileRewriteButton {...props} tintColor={iconColor} />
      </View>
    </View>
  );
}

function MobileUseAnswer({
  threadRef,
  seat,
  disabled,
  selected,
  onUse,
}: {
  threadRef: ScopedThreadRef;
  seat: RewriteGroup["candidates"][number];
  disabled: boolean;
  selected: boolean;
  onUse: () => void;
}) {
  const gt = useGT();
  const status = useAtomValue(
    environmentThreadDetails.quietThreadAtom(threadRef),
  )?.projection.runs.find((r) => r.id === seat.runId)?.status;
  if (selected) return <Text className="text-sm text-foreground-secondary">{gt("In thread")}</Text>;
  return (
    <Button
      label={
        status === "failed"
          ? gt("Rewrite failed")
          : status === "interrupted" || status === "cancelled" || status === "rolled_back"
            ? gt("Rewrite interrupted")
            : gt("Use this rewrite")
      }
      tone="primary"
      fullWidth
      disabled={disabled || (status !== "completed" && status !== "waiting")}
      onPress={onUse}
    />
  );
}
