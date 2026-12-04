import {
  createContext,
  useContext,
  useLayoutEffect,
  useInsertionEffect,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { View } from "react-native";

import { ScreenContent } from "../../components/ui/ScreenContent";
import { ThreadDetailScreen, type ThreadDetailScreenProps } from "./ThreadDetailScreen";

type ThreadScreenContent =
  | { readonly props: ThreadDetailScreenProps; readonly header?: ReactNode }
  | { readonly fallback: ReactNode; readonly header?: ReactNode };

type Handler = (...args: never[]) => unknown;

function createThreadScreenStore() {
  let current: ThreadScreenContent | null = null;
  const listeners = new Set<() => void>();
  return {
    getSnapshot: () => current,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    publish: (content: ThreadScreenContent) => {
      if (current === content) return;
      current = content;
      for (const listener of listeners) listener();
    },
  };
}

function threadKey(props: ThreadDetailScreenProps): string | null {
  const thread = props.selectedThread as ThreadDetailScreenProps["selectedThread"] | undefined;
  return thread === undefined ? null : `${thread.environmentId}:${thread.id}`;
}

function sameContents(previous: unknown, next: unknown): boolean {
  if (Object.is(previous, next)) return true;
  if (Array.isArray(previous) && Array.isArray(next)) {
    return previous.length === next.length && previous.every((item, index) => item === next[index]);
  }
  return isPlainRecord(previous) && isPlainRecord(next) && shallowEqual(previous, next);
}

function isPlainRecord(value: unknown): value is object {
  if (typeof value !== "object" || value === null) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function shallowEqual(previous: object, next: object): boolean {
  const previousRecord = previous as Record<string, unknown>;
  const nextRecord = next as Record<string, unknown>;
  const keys = Object.keys(nextRecord);
  return (
    keys.length === Object.keys(previousRecord).length &&
    keys.every(
      (key) =>
        Object.hasOwn(previousRecord, key) && Object.is(previousRecord[key], nextRecord[key]),
    )
  );
}

const ThreadScreenContext = createContext<ReturnType<typeof createThreadScreenStore> | null>(null);

function ThreadScreenOutlet({
  store,
}: {
  readonly store: ReturnType<typeof createThreadScreenStore>;
}) {
  const content = useSyncExternalStore(store.subscribe, store.getSnapshot);
  return content === null ? null : <ThreadScreenContentView content={content} />;
}

function ThreadScreenContentView({ content }: { readonly content: ThreadScreenContent }) {
  const screenProps = "props" in content ? content.props : null;
  const fallback = "fallback" in content ? content.fallback : null;
  return (
    <>
      {content.header}
      <ScreenContent surface="canvas">
        {screenProps === null ? fallback : <ThreadDetailScreen {...screenProps} />}
      </ScreenContent>
    </>
  );
}

// Controllers can change from draft to live without replacing the native screen,
// the keyboard host, or the editor. Publish before paint to avoid an intermediate frame.
export function ThreadScreenHost({
  children,
  draft,
}: {
  readonly children: ReactNode;
  readonly draft: boolean;
}) {
  const [store, setStore] = useState(() => (draft ? createThreadScreenStore() : null));
  if (draft && store === null) setStore(createThreadScreenStore());
  return (
    <ThreadScreenContext.Provider value={store}>
      {children}
      {store !== null ? <ThreadScreenSurface store={store} /> : null}
    </ThreadScreenContext.Provider>
  );
}

function ThreadScreenSurface({
  store,
}: {
  readonly store: ReturnType<typeof createThreadScreenStore>;
}) {
  return (
    <View className="flex-1 bg-screen android:bg-header">
      <ThreadScreenOutlet store={store} />
    </View>
  );
}

function BoundThreadScreen({ content }: { readonly content: ThreadScreenContent }) {
  const host = useContext(ThreadScreenContext);
  // A draft transfers ownership to a live controller without remounting its editor.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- updates the draft host before paint when its owning controller changes
  useLayoutEffect(() => host?.publish(content), [host, content]);
  return host === null ? (
    <View className="flex-1 bg-screen android:bg-header">
      <ThreadScreenContentView content={content} />
    </View>
  ) : null;
}

function createThreadHandlers() {
  const stable = new Map<string, Handler>();
  let latest: Record<string, unknown> = {};
  return {
    commit(next: Record<string, unknown>) {
      latest = next;
    },
    get(key: string) {
      let handler = stable.get(key);
      if (handler === undefined) {
        handler = (...args) => (latest[key] as Handler | undefined)?.(...args);
        stable.set(key, handler);
      }
      return handler;
    },
  };
}

/** Handler props reach the screen as stable functions; call them from handlers and effects only. */
export function ThreadScreenBinding({
  header,
  ...props
}: ThreadDetailScreenProps & { readonly header?: ReactNode }) {
  const key = threadKey(props);
  // A send awaiting on the old thread must still dispatch to its controller.
  const [cache, setCache] = useState(() => ({
    key,
    handlers: createThreadHandlers(),
    props: null as ThreadDetailScreenProps | null,
  }));
  const handlers = cache.key === key ? cache.handlers : createThreadHandlers();
  const latest = props as unknown as Record<string, unknown>;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- child layout effects and input handlers must see the latest committed callbacks
  useInsertionEffect(() => {
    handlers.commit(latest);
  }, [handlers, latest]);
  const previous = cache.key === key ? cache.props : null;
  const previousRecord = (previous ?? {}) as Record<string, unknown>;
  const next = Object.fromEntries(
    Object.entries(latest).map(([name, value]) => [
      name,
      typeof value === "function"
        ? handlers.get(name)
        : sameContents(previousRecord[name], value)
          ? previousRecord[name]
          : value,
    ]),
  ) as unknown as ThreadDetailScreenProps;
  const normalized = previous && shallowEqual(previous, next) ? previous : next;
  if (normalized !== previous) setCache({ key, props: normalized, handlers });
  return <BoundThreadScreen content={{ props: normalized, header }} />;
}

export function ThreadScreenFallback({
  children,
  header,
}: {
  readonly children: ReactNode;
  readonly header?: ReactNode;
}) {
  return <BoundThreadScreen content={{ fallback: children, header }} />;
}
