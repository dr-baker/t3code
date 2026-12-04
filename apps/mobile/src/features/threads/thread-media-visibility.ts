type VisibleItems = ReadonlyArray<{ readonly key: string }>;

export function createThreadMediaVisibility() {
  const listeners = new Set<() => void>();
  let visible: VisibleItems = [];

  return {
    row: (id: string) => ({
      getSnapshot: () => visible.some((item) => item.key === id),
      subscribe: (listener: () => void) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    }),
    update: ({ viewableItems }: { readonly viewableItems: VisibleItems }) => {
      visible = viewableItems;
      for (const listener of listeners) listener();
    },
  };
}
