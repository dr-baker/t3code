import type { OrchestrationV2RpcSchemas } from "@t3tools/contracts";

type RewindPreview = typeof OrchestrationV2RpcSchemas.getCheckpointRewindPreview.output.Type;

export function createRewindPreflight() {
  let scope: string | undefined;
  let pending: { readonly key: string; readonly controller: AbortController } | undefined;
  const cancel = () => {
    pending?.controller.abort();
    pending = undefined;
  };
  return {
    cancel,
    syncScope(next: string) {
      if (next !== scope) cancel();
      scope = next;
      return cancel;
    },
    async check(key: string, preview: (signal: AbortSignal) => Promise<RewindPreview>) {
      if (pending?.key === key) return "ignore";
      pending?.controller.abort();
      const request = { key, controller: new AbortController() };
      pending = request;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const deadline = new Promise<"confirm">((resolve) => {
        timer = setTimeout(() => {
          request.controller.abort();
          resolve("confirm");
        }, 1_000);
      });
      try {
        const decision = await Promise.race([preview(request.controller.signal), deadline]);
        if (pending !== request) return "ignore";
        return request.controller.signal.aborted ? "confirm" : decision;
      } catch {
        return pending === request ? "confirm" : "ignore";
      } finally {
        clearTimeout(timer);
        if (pending === request) pending = undefined;
      }
    },
  };
}
