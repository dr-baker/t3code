import {
  DEFAULT_REWRITE_PROMPT,
  DEFAULT_REWRITE_PROMPT_SETTINGS,
  EnvironmentId,
  DEFAULT_SERVER_SETTINGS,
  ProviderInstanceId,
  type ServerSettingsPatch,
} from "@t3tools/contracts";
import { AsyncResult } from "effect/reactivity";
import type { ReactNode } from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

const { Children, mocks } = vi.hoisted(() => ({
  Children: ({ children }: { children?: ReactNode }) => children,
  mocks: {
    branchNaming: { onChange: (_patch: ServerSettingsPatch) => {} },
    promptInput: { value: "", onChangeText: (_text: string) => {} },
    configAtom: {},
    config: { providers: [], environment: { capabilities: { rewritePrompts: true } } },
    updateSettings: vi.fn(),
    alert: vi.fn(),
    targets: [] as ReturnType<typeof environment>[],
    readOnly: new Set<string>(),
    projectSelected: false,
  },
}));

vi.mock("../../lib/uuid", () => ({ uuidv4: () => "new-seat" }));
vi.mock("react-native", () => ({
  View: Children,
  useWindowDimensions: () => ({ fontScale: 1 }),
  Alert: { alert: mocks.alert },
  Pressable: ({
    children,
    disabled,
    onPress,
    accessibilityLabel,
  }: {
    children?: ReactNode;
    disabled?: boolean;
    onPress: () => void;
    accessibilityLabel?: string;
  }) => (
    <button disabled={disabled} onClick={onPress} aria-label={accessibilityLabel}>
      {children}
    </button>
  ),
}));
vi.mock("@effect/atom-react", () => ({
  useAtomValue: (atom: unknown) =>
    atom === mocks.configAtom ? mocks.config : AsyncResult.success({}),
  useAtomSet: () => () => {},
}));
vi.mock("../../state/preferences", () => ({
  mobilePreferencesAtom: {},
  saveMobilePreferences: {},
}));
vi.mock("./components/AutoSettleDaysField", () => ({ AutoSettleDaysField: () => null }));
vi.mock("./components/IssueTrackerSection", () => ({ IssueTrackerSection: () => null }));
vi.mock("./components/SourceControlProvidersSection", () => ({
  SourceControlProvidersSection: () => null,
}));
vi.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0 }) }));
vi.mock("@react-navigation/native", () => ({ useNavigation: () => ({}) }));
vi.mock("../../state/session", () => ({
  readEnvironmentScope: () => true,
  useEnvironmentsWithScope: () =>
    new Set(
      mocks.targets
        .map((target) => target.environmentId)
        .filter((environmentId) => !mocks.readOnly.has(environmentId)),
    ),
}));
vi.mock("../../state/server", () => ({
  serverEnvironment: { updateSettings: {}, configValueAtom: () => mocks.configAtom },
}));
vi.mock("../../state/environments", () => ({ useEnvironments: () => ({ environments: [] }) }));
vi.mock("../../state/use-atom-command", () => ({
  useAtomCommand: () => mocks.updateSettings,
}));
vi.mock("../threads/thread-settings-options", () => ({
  RUNTIME_MODE_CHOICES: [],
  withManagedRuntimeModeLimits: (choices: readonly unknown[]) => choices,
}));
vi.mock("../../components/ui/ScreenScrollView", () => ({ ScreenScrollView: Children }));
vi.mock("../../components/ui/Menu", () => ({ Menu: Children }));
vi.mock("../../components/ui/AppText", () => ({
  AppText: Children,
  AppTextInput: (props: typeof mocks.promptInput) => {
    mocks.promptInput = props;
    return null;
  },
}));
vi.mock("../../components/ui/RowPressable", () => ({ RowPressable: Children }));
vi.mock("../../components/ui/AppSymbol", () => ({ SymbolView: () => null }));
vi.mock("../../components/ui/Button", () => ({
  Button: ({
    label,
    disabled,
    onPress,
  }: {
    label: string;
    disabled?: boolean;
    onPress: () => void;
  }) => (
    <button disabled={disabled} onClick={onPress}>
      {label}
    </button>
  ),
}));
vi.mock("./components/SettingsScreen", () => ({ SettingsScreen: Children }));
vi.mock("./components/SettingsEnvironmentFilterHeader", () => ({
  useSettingsEnvironmentMenu: () => ({
    title: "Filter",
    icon: "line.3.horizontal.decrease.circle",
    items: [],
  }),
}));
vi.mock("./components/DatabaseStorageNotice", () => ({ DatabaseStorageNotice: () => null }));
vi.mock("./components/SettingsSection", () => ({ SettingsSection: Children }));
vi.mock("../../components/ui/ListChoiceRow", () => ({ ListChoiceRow: () => null }));
vi.mock("./components/SettingsSwitchRow", () => ({
  SettingsSwitchRow: ({
    label,
    value,
    disabled,
    onValueChange,
  }: {
    label: string;
    value: boolean | null;
    disabled?: boolean;
    onValueChange: (value: boolean) => void;
  }) => (
    <button
      role="switch"
      aria-checked={value ?? "mixed"}
      disabled={disabled}
      onClick={() => onValueChange(!value)}
    >
      {label}
    </button>
  ),
}));
vi.mock("./components/SettingsRow", () => ({ SettingsRow: () => null }));
vi.mock("./components/BranchNamingSettings", () => ({
  BranchNamingSettings: (props: { onChange: (patch: ServerSettingsPatch) => void }) => {
    mocks.branchNaming.onChange = props.onChange;
    return null;
  },
}));
vi.mock("./settings-environment-filter", () => ({
  useSettingsEnvironmentFilter: () => ({
    selectedTargets: mocks.targets,
    projectGroups: [
      {
        key: "project",
        label: "Project",
        members: mocks.targets.map((target) => ({
          project: { environmentId: target.environmentId, id: "project" },
        })),
      },
    ],
    selectedProjectKey: mocks.projectSelected ? "project" : null,
  }),
}));

import { MobileRewriteCouncil } from "./MobileRewriteCouncil";
import {
  SettingsThreadsRouteScreen,
  SettingsWorktreesRouteScreen,
} from "./SettingsServerControlsRouteScreen";

function environment(environmentId: string, label: string) {
  return {
    environmentId,
    label,
    connection: { phase: "connected" },
    serverConfig: {
      settings: {
        ...DEFAULT_SERVER_SETTINGS,
        defaultAutoPull: false,
        sidebarAutoSettleOnMerge: false,
      },
      environment: {
        capabilities: {
          projectSettingsOverrides: true,
          threadAutoSettlement: true,
          rewrites: false,
        },
      },
    },
  };
}

let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div");
  root = createRoot(container);
  mocks.targets = [environment("local", "Local")];
  mocks.projectSelected = false;
  mocks.readOnly = new Set();
  mocks.alert.mockReset();
  mocks.updateSettings.mockReset();
  mocks.updateSettings.mockResolvedValue(AsyncResult.success(undefined));
});

afterEach(() => {
  act(() => root.unmount());
});

describe("SettingsServerControlsRouteScreen", () => {
  it("sends a draft saved during a pending write once that write settles", async () => {
    const pending = Promise.withResolvers<AsyncResult.Success<void>>();
    mocks.updateSettings.mockReturnValueOnce(pending.promise);
    act(() => root.render(<SettingsWorktreesRouteScreen />));

    act(() => mocks.branchNaming.onChange({ branchNamingMode: "custom" }));
    act(() => mocks.branchNaming.onChange({ branchNameInstructions: "Use issue IDs." }));
    expect(mocks.updateSettings).toHaveBeenCalledOnce();

    await act(async () => pending.resolve(AsyncResult.success(undefined)));

    expect(mocks.updateSettings).toHaveBeenCalledTimes(2);
    expect(mocks.updateSettings).toHaveBeenLastCalledWith({
      environmentId: "local",
      input: {
        patch: { branchNamingMode: "custom", branchNameInstructions: "Use issue IDs." },
      },
    });
  });

  it("holds auto-settle changes until a pending project override write settles", async () => {
    mocks.projectSelected = true;
    const pending = Promise.withResolvers<AsyncResult.Success<void>>();
    mocks.updateSettings.mockReturnValueOnce(pending.promise);
    act(() => root.render(<SettingsThreadsRouteScreen />));
    const toggle = (label: string) =>
      [...container.querySelectorAll<HTMLButtonElement>('[role="switch"]')].find(
        (button) => button.textContent === label,
      )!;

    act(() => toggle("Agent browser access").click());
    act(() => toggle("Settle when a PR merges").click());

    // Both rewrite the whole project override, so a second write planned now would drop the first.
    expect(mocks.updateSettings).toHaveBeenCalledOnce();
    await act(async () => pending.resolve(AsyncResult.success(undefined)));
  });

  it("keeps spaces and line breaks typed at the end of a saved rewrite prompt", async () => {
    const target = environment("local", "Local");
    const saved = "Lead with the answer.";
    target.serverConfig.environment.capabilities.rewrites = true;
    target.serverConfig.settings.rewritePrompt = { mode: "custom", customInstructions: saved };
    mocks.targets = [target];
    act(() => root.render(<SettingsThreadsRouteScreen />));

    for (const suffix of [" ", "\n", "\nThen give one example."]) {
      act(() => mocks.promptInput.onChangeText(saved + suffix));
      expect(mocks.promptInput.value).toBe(saved + suffix);
    }
    expect(mocks.updateSettings).not.toHaveBeenCalled();

    const save = [...container.querySelectorAll("button")].find(
      (button) => button.textContent === "Save prompt",
    )!;
    await act(async () => save.click());
    expect(mocks.updateSettings).toHaveBeenCalledExactlyOnceWith({
      environmentId: "local",
      input: {
        patch: {
          rewritePrompt: { mode: "custom", customInstructions: saved + "\nThen give one example." },
        },
      },
    });
  });

  it("keeps an unsaved rewrite draft with its own member when collapsed", () => {
    const seat = { instanceId: ProviderInstanceId.make("codex"), model: "gpt-6-astra" };
    const first = {
      ...seat,
      seatId: "original",
      prompt: { mode: "custom" as const, customInstructions: "Lead with the answer." },
    };
    const onChange = vi.fn();
    const renderCouncil = (council: typeof DEFAULT_SERVER_SETTINGS.rewriteCouncil) =>
      act(() =>
        root.render(
          <MobileRewriteCouncil
            environmentId={EnvironmentId.make("local")}
            council={council}
            prompt={DEFAULT_REWRITE_PROMPT_SETTINGS}
            councilDisabled={false}
            promptDisabled={false}
            onChange={onChange}
          />,
        ),
      );
    renderCouncil([first]);

    const trigger = (label: string) =>
      container.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
    act(() => trigger("gpt-6-astra, Custom prompt")?.click());
    act(() => mocks.promptInput.onChangeText("Lead with an example."));
    act(() => trigger("gpt-6-astra, Custom prompt")?.click());
    expect(trigger("gpt-6-astra, Custom prompt, Unsaved")?.textContent).toContain("Unsaved");

    renderCouncil([
      { ...seat, seatId: "new", prompt: { mode: "custom", customInstructions: " " } },
      first,
    ]);

    expect(trigger("gpt-6-astra #1, Built-in prompt")).toBeTruthy();
    const unsaved = trigger("gpt-6-astra #2, Custom prompt, Unsaved");
    expect(unsaved?.textContent).toContain("Unsaved");
    expect(onChange).not.toHaveBeenCalled();

    act(() => unsaved?.click());
    expect(mocks.promptInput.value).toBe("Lead with an example.");
    const load = [...container.querySelectorAll("button")].find(
      (button) => button.textContent === "Load built-in text",
    );
    act(() => load?.click());
    expect(mocks.promptInput.value).toBe(DEFAULT_REWRITE_PROMPT);
    expect(onChange).not.toHaveBeenCalled();
  });

  it("disables auto-settle when a selected environment cannot save settings", () => {
    const remote = environment("remote", "Remote");
    // Auto-settle rows skip a server without auto-settlement, but the page still saves to it.
    remote.serverConfig.environment.capabilities.threadAutoSettlement = false;
    mocks.targets = [environment("local", "Local"), remote];
    mocks.readOnly = new Set(["remote"]);
    act(() => root.render(<SettingsThreadsRouteScreen />));

    const autoSettle = [...container.querySelectorAll<HTMLButtonElement>('[role="switch"]')].find(
      (button) => button.textContent === "Settle when a PR merges",
    )!;
    expect(autoSettle.disabled).toBe(true);
  });
});
