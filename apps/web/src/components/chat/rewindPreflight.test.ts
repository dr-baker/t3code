import { RunId } from "@t3tools/contracts";
import { expect, it, vi } from "vite-plus/test";
import { createRewindPreflight } from "./rewindPreflight";

const editable = { latestRunId: RunId.make("audit-run") };

it("edits immediately only when the checkpoint check succeeds with no delta", async () => {
  const preflight = createRewindPreflight();
  expect(await preflight.check("m1", async () => editable)).toEqual(editable);
  expect(await preflight.check("m1", async () => "confirm")).toBe("confirm");
  expect(
    await preflight.check("m1", async () => {
      throw new Error("disconnected");
    }),
  ).toBe("confirm");
});

it("ignores duplicate clicks on the same message, supersedes older clicks on a new message, and cancels on thread or turn changes", async () => {
  const preflight = createRewindPreflight();
  const firstPending = Promise.withResolvers<typeof editable>();
  let firstAborted = false;
  const first = preflight.check("m1", (signal) => {
    signal.addEventListener("abort", () => {
      firstAborted = true;
    });
    return firstPending.promise;
  });
  expect(await preflight.check("m1", async () => editable)).toBe("ignore");
  const second = preflight.check("m2", async () => "confirm");
  expect(firstAborted).toBe(true);
  firstPending.resolve(editable);
  expect(await first).toBe("ignore");
  expect(await second).toBe("confirm");

  const thirdPending = Promise.withResolvers<typeof editable>();
  const third = preflight.check("m3", () => thirdPending.promise);
  preflight.cancel();
  const fourth = preflight.check("m3", async () => editable);
  thirdPending.resolve(editable);
  expect(await third).toBe("ignore");
  expect(await fourth).toEqual(editable);
});

it("confirms when the remote check times out without settling", async () => {
  vi.useFakeTimers();
  try {
    let aborted = false;
    const result = createRewindPreflight().check("m1", (signal) => {
      signal.addEventListener("abort", () => {
        aborted = true;
      });
      return new Promise(() => {});
    });
    await vi.runAllTimersAsync();
    expect(aborted).toBe(true);
    expect(await result).toBe("confirm");
  } finally {
    vi.useRealTimers();
  }
});
