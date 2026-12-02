import { T, useGT } from "gt-react";
import { ChevronDownIcon, ChevronUpIcon, PaperclipIcon } from "lucide-react";

import { Button } from "../ui/button";
import { ButtonGroup, ButtonGroupSeparator } from "../ui/group";

export function WorkspaceFileDropOverlay() {
  return (
    <div
      className="pointer-events-none absolute inset-2 z-40 flex items-center justify-center rounded-2xl border-2 border-dashed border-primary/60 bg-primary/[0.035]"
      data-chat-workspace-drop-overlay="true"
    >
      <div
        role="status"
        className="flex items-center gap-2 rounded-full border border-primary/25 bg-background/95 px-4 py-2.5 text-sm font-medium text-foreground shadow-lg"
      >
        <PaperclipIcon className="size-4 text-primary" aria-hidden="true" />
        <T>Drop files to attach</T>
      </div>
    </div>
  );
}

export function TimelineScrollButtons({
  bottom,
  summary,
  onScrollToEnd,
  onScrollToFinalResponse,
  onControlsMount,
}: {
  readonly bottom: number;
  readonly summary: string | null;
  readonly onScrollToEnd: (() => void) | null;
  readonly onScrollToFinalResponse: (() => void) | null;
  readonly onControlsMount?: (element: HTMLDivElement | null) => void;
}) {
  const gt = useGT();
  if (!onScrollToEnd && !onScrollToFinalResponse) return null;
  const hasBoth = Boolean(onScrollToFinalResponse && onScrollToEnd);
  return (
    <div
      className="chat-scroll-to-bottom pointer-events-none absolute z-30 flex justify-center py-1.5"
      style={{ bottom }}
    >
      <div
        ref={onControlsMount}
        className="motion-safe:transition-[opacity,translate,scale] motion-safe:duration-180 motion-safe:ease-out motion-safe:starting:translate-y-1 motion-safe:starting:scale-95 motion-safe:starting:opacity-0"
      >
        <ButtonGroup className="pointer-events-auto items-center">
          {onScrollToFinalResponse ? (
            <Button
              aria-label={gt("Scroll to final response")}
              title={gt("Scroll to final response")}
              onPointerDown={(event) => event.preventDefault()}
              onClick={onScrollToFinalResponse}
              size="icon-xs"
              variant="glass"
            >
              <ChevronUpIcon className="size-3.5" />
            </Button>
          ) : null}
          {hasBoth ? <ButtonGroupSeparator /> : null}
          {onScrollToEnd ? (
            <Button
              data-scroll-to-end="true"
              onPointerDown={(event) => event.preventDefault()}
              onClick={onScrollToEnd}
              size="xs"
              variant="glass"
            >
              <ChevronDownIcon className="size-3.5" />
              <T>Scroll to end</T>
              {summary === null ? null : (
                <span className="text-muted-foreground">
                  <span aria-hidden>· </span>
                  {summary}
                </span>
              )}
            </Button>
          ) : null}
        </ButtonGroup>
      </div>
    </div>
  );
}
