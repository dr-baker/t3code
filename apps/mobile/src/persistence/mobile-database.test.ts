import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import { vi } from "vite-plus/test";

const openDatabaseAsync = vi.hoisted(() => vi.fn());

vi.mock("expo-sqlite", () => ({ openDatabaseAsync }));

import * as MobileDatabase from "./mobile-database";

describe("mobile database cache", () => {
  const environmentId = "cached-environment" as import("@t3tools/contracts").EnvironmentId;
  const otherEnvironment = "other-environment" as import("@t3tools/contracts").EnvironmentId;

  async function sqliteDatabase(persistedThread?: string) {
    const { DatabaseSync } = await import("node:sqlite");
    const sqlite = new DatabaseSync(":memory:");
    sqlite.exec("PRAGMA user_version = 1");
    const database = {
      execAsync: async (sql: string) => {
        sqlite.exec(sql);
      },
      runAsync: async (sql: string, ...args: Array<string | number>) =>
        sqlite.prepare(sql).run(...args),
      getFirstAsync: vi.fn(async (sql: string, ...args: Array<string | number>) =>
        sqlite.prepare(sql).get(...args),
      ),
      getAllAsync: async (sql: string, ...args: Array<string | number>) =>
        sqlite.prepare(sql).all(...args),
      withExclusiveTransactionAsync: async (run: (transaction: unknown) => Promise<void>) => {
        await run(database);
        if (persistedThread) {
          sqlite
            .prepare("INSERT INTO client_cache VALUES (?, 'thread', ?, 1, ?, 1)")
            .run(environmentId, persistedThread, "previous session");
        }
      },
      closeAsync: async () => {
        sqlite.close();
      },
    };
    openDatabaseAsync.mockResolvedValueOnce(database);
    return database;
  }

  it.effect("restores persisted and newly written threads, and skips SQLite for a known miss", () =>
    Effect.gen(function* () {
      const sqlite = yield* Effect.promise(() => sqliteDatabase("persisted"));
      const database = yield* MobileDatabase.make;
      yield* database.saveCache(environmentId, "thread", "new", 1, "current session");
      expect(yield* database.loadCache(environmentId, "thread", "persisted")).toEqual(
        Option.some("previous session"),
      );
      expect(yield* database.loadCache(environmentId, "thread", "new")).toEqual(
        Option.some("current session"),
      );
      sqlite.getFirstAsync.mockClear();
      expect(yield* database.loadCache(otherEnvironment, "thread", "persisted")).toEqual(
        Option.none(),
      );
      expect(sqlite.getFirstAsync).not.toHaveBeenCalled();
      yield* database.clearEnvironmentCache(environmentId);
      expect(yield* database.loadCache(environmentId, "thread", "new")).toEqual(Option.none());
    }),
  );

  it.effect("restores saved records and clears them with the environment", () =>
    Effect.gen(function* () {
      yield* Effect.promise(() => sqliteDatabase());
      const database = yield* MobileDatabase.make;
      yield* database.saveCache(environmentId, "pull-request", "v1:list", 1, '{"entries":[]}');
      yield* database.saveCache(otherEnvironment, "pull-request", "v1:list", 1, "other");
      expect(yield* database.loadCache(environmentId, "pull-request", "v1:list")).toEqual(
        Option.some('{"entries":[]}'),
      );
      yield* database.clearEnvironmentCache(environmentId);
      expect((yield* database.loadCache(environmentId, "pull-request", "v1:list"))._tag).toBe(
        "None",
      );
      expect((yield* database.loadCache(otherEnvironment, "pull-request", "v1:list"))._tag).toBe(
        "Some",
      );
    }),
  );
});
