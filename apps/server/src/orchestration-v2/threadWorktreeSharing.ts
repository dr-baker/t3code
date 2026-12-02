import type { ThreadId } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";

import { isWithinRoot } from "../workspace/KnownWorkspaces.ts";
import * as ProjectionStore from "./ProjectionStore.ts";

export const makeWorktreeSharingCheck = Effect.gen(function* () {
  const projections = yield* ProjectionStore.ProjectionStoreV2;
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const resolve = (value: string) =>
    fileSystem.realPath(value).pipe(
      Effect.catchIf(
        (error) => error.reason._tag === "NotFound",
        () => Effect.succeed(path.resolve(value)),
      ),
    );

  return Effect.fn("worktreeIsShared")(function* (input: {
    readonly root: string;
    readonly owner: ThreadId;
    readonly activeOnly: boolean;
  }) {
    const checkouts = yield* projections.getOtherThreadCheckoutPaths(input);
    const root = yield* resolve(input.root);
    for (const checkout of checkouts) {
      if (isWithinRoot(path, yield* resolve(checkout), root)) return true;
    }
    return false;
  });
});
