import { requireNativeView, requireOptionalNativeModule } from "expo";
import { Platform, type ViewProps } from "react-native";

function resolveNativeView() {
  if (Platform.OS !== "ios") return null;
  const module = requireOptionalNativeModule<{
    readonly ViewPrototypes?: { readonly T3NativeControls_ThreadNavigationVisibility?: unknown };
  }>("T3NativeControls");
  if (!module?.ViewPrototypes?.T3NativeControls_ThreadNavigationVisibility) return null;
  return requireNativeView<ViewProps & { readonly controlsHidden: boolean }>(
    "T3NativeControls",
    "ThreadNavigationVisibility",
  );
}

const NativeVisibility = resolveNativeView();

export const threadNavigationVisibilitySupported = NativeVisibility !== null;

export function ThreadNavigationVisibility({ hidden }: { readonly hidden: boolean }) {
  return NativeVisibility ? (
    <NativeVisibility
      controlsHidden={hidden}
      pointerEvents="none"
      style={{ position: "absolute" }}
    />
  ) : null;
}
