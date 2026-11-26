import { useAtomValue } from "@effect/atom-react";
import {
  DEFAULT_REWRITE_PROMPT,
  DEFAULT_REWRITE_PROMPT_SETTINGS,
  REWRITE_PROMPT_MAX_LENGTH,
  resolveRewritePrompt,
  selectRewritePromptMode,
  type EnvironmentId,
  type RewriteCouncilEntry,
  type RewritePromptSettings,
  type ServerSettingsPatch,
} from "@t3tools/contracts";
import { useGT } from "gt-react-native";
import { useState, type ComponentProps } from "react";
import { getProviderOptionDescriptors, rewriteCouncilSeats } from "@t3tools/shared/model";
import { Pressable, ScrollView, View } from "react-native";
import { AppText as Text, AppTextInput } from "../../components/ui/AppText";
import { Button } from "../../components/ui/Button";
import { Menu } from "../../components/ui/Menu";
import { serverEnvironment } from "../../state/server";
import { buildModelOptions } from "../../lib/modelOptions";
import { ListRowLayout } from "../../components/ui/ListRowLayout";
import { RowPressable } from "../../components/ui/RowPressable";
import { SymbolView } from "../../components/ui/AppSymbol";
import { SettingsSection } from "./components/SettingsSection";

export function MobileRewriteCouncil({
  environmentId,
  council,
  prompt,
  councilDisabled,
  promptDisabled,
  onChange,
}: {
  environmentId: EnvironmentId;
  council: ReadonlyArray<RewriteCouncilEntry>;
  prompt: RewritePromptSettings;
  councilDisabled: boolean;
  promptDisabled: boolean;
  onChange: (patch: ServerSettingsPatch) => void;
}) {
  const gt = useGT();
  const [openEntry, setOpenEntry] = useState<string | null>(null);
  const config = useAtomValue(serverEnvironment.configValueAtom(environmentId));
  const supportsPrompts = config?.environment.capabilities.rewritePrompts === true;
  const councilPrompt = resolveRewritePrompt(prompt);
  const saveCouncil = (entries: ReadonlyArray<RewriteCouncilEntry>) =>
    onChange({ rewriteCouncil: supportsPrompts ? { expected: council, entries } : entries });
  const options = buildModelOptions(config, null, undefined, null).filter(
    (o) => !o.isUnavailable && !o.isHidden,
  );
  const actions = options.map((o) => ({ id: o.key, title: o.providerLabel + " · " + o.label }));
  function select(key: string, index: number) {
    const model = options.find((o) => o.key === key);
    if (!model || councilDisabled) return;
    setOpenEntry(null);
    saveCouncil(
      index === council.length
        ? [...council, model.selection]
        : council.map((seat, i) =>
            i === index
              ? {
                  ...model.selection,
                  ...(seat.prompt === undefined ? {} : { prompt: seat.prompt }),
                }
              : seat,
          ),
    );
  }
  return (
    <SettingsSection title={gt("Rewrites")}>
      <View className="gap-2 px-3 py-2">
        {rewriteCouncilSeats(council).map(({ selection: seat, key, duplicated }, index) => {
          const option = options.find(
            (o) => o.selection.instanceId === seat.instanceId && o.selection.model === seat.model,
          );
          const descriptors = option?.capabilities
            ? getProviderOptionDescriptors({ caps: option.capabilities, selections: seat.options })
            : [];
          const name = option?.label ?? seat.model;
          const model = duplicated ? `${name} #${index + 1}` : name;
          const custom = seat.prompt?.mode === "custom";
          return (
            <View key={key} className={index === 0 ? "gap-2" : "gap-2 border-t border-border pt-2"}>
              <View className="flex-row flex-wrap items-center gap-2">
                <CouncilMenu
                  disabled={councilDisabled}
                  actions={actions}
                  onPressAction={({ nativeEvent }) => select(nativeEvent.event, index)}
                >
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={model}
                    accessibilityState={{ disabled: councilDisabled }}
                    disabled={councilDisabled}
                    className="min-h-10 justify-center rounded-full bg-subtle px-3 py-2"
                  >
                    <Text className="text-foreground">{option?.label ?? seat.model}</Text>
                  </Pressable>
                </CouncilMenu>
                {descriptors.map((d) =>
                  d.type === "select" ? (
                    <CouncilMenu
                      disabled={councilDisabled}
                      key={d.id}
                      actions={d.options
                        .filter((c) => !d.promptInjectedValues?.includes(c.id))
                        .map((c) => ({ id: c.id, title: c.label }))}
                      onPressAction={({ nativeEvent }) =>
                        !councilDisabled &&
                        saveCouncil(
                          council.map((s, i) =>
                            i === index
                              ? {
                                  ...s,
                                  options: [
                                    ...(s.options ?? []).filter((o) => o.id !== d.id),
                                    { id: d.id, value: nativeEvent.event },
                                  ],
                                }
                              : s,
                          ),
                        )
                      }
                    >
                      <Pressable
                        accessibilityRole="button"
                        accessibilityState={{ disabled: councilDisabled }}
                        disabled={councilDisabled}
                        className="min-h-10 justify-center rounded-full bg-subtle px-3 py-2"
                      >
                        <Text className="text-foreground">
                          {d.label} ·{" "}
                          {d.options.find((o) => o.id === d.currentValue)?.label ?? gt("Default")}
                        </Text>
                      </Pressable>
                    </CouncilMenu>
                  ) : null,
                )}
                {supportsPrompts ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={gt("{model}, {source}", {
                      model,
                      source: custom ? gt("Custom prompt") : gt("Council prompt"),
                    })}
                    accessibilityState={{ expanded: openEntry === key, disabled: councilDisabled }}
                    disabled={councilDisabled}
                    onPress={() => setOpenEntry(openEntry === key ? null : key)}
                    className="min-h-10 justify-center rounded-full bg-subtle px-3 py-2"
                  >
                    <Text className={custom ? "font-medium text-primary-text" : "text-foreground"}>
                      {custom ? gt("Custom prompt") : gt("Prompt")}
                    </Text>
                  </Pressable>
                ) : null}
                <Button
                  label={gt("Remove")}
                  accessibilityLabel={gt("Remove {model} from council", { model })}
                  size="compact"
                  tone="text"
                  disabled={councilDisabled}
                  onPress={() => {
                    setOpenEntry(null);
                    saveCouncil(council.filter((_, i) => i !== index));
                  }}
                />
              </View>
              {supportsPrompts && (openEntry === key || custom) ? (
                <View className={openEntry === key ? "rounded-xl border border-border" : "hidden"}>
                  <MobileRewritePromptOptions
                    label={gt("Prompt source")}
                    defaultLabel={gt("Council prompt")}
                    prompt={seat.prompt ?? DEFAULT_REWRITE_PROMPT_SETTINGS}
                    fallback={councilPrompt}
                    previewInherited
                    disabled={councilDisabled}
                    onChange={(prompt) =>
                      saveCouncil(
                        council.map((member, i) => (i === index ? { ...member, prompt } : member)),
                      )
                    }
                  />
                </View>
              ) : null}
            </View>
          );
        })}
        <CouncilMenu
          disabled={councilDisabled}
          actions={actions}
          onPressAction={({ nativeEvent }) => select(nativeEvent.event, council.length)}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ disabled: councilDisabled }}
            disabled={councilDisabled}
            className="self-start px-3 py-2"
          >
            <Text className="text-primary-text">{gt("Add model")}</Text>
          </Pressable>
        </CouncilMenu>
      </View>
      {supportsPrompts ? (
        <MobileRewritePromptOptions
          label={gt("Rewrite prompt")}
          defaultLabel={gt("Built-in")}
          prompt={prompt}
          fallback={DEFAULT_REWRITE_PROMPT}
          disabled={promptDisabled}
          onChange={(rewritePrompt) => onChange({ rewritePrompt })}
        />
      ) : null}
    </SettingsSection>
  );
}

function CouncilMenu({ disabled, ...props }: ComponentProps<typeof Menu> & { disabled: boolean }) {
  return disabled ? props.children : <Menu {...props} />;
}

function MobileRewritePromptOptions({
  label,
  defaultLabel,
  prompt,
  fallback,
  previewInherited = false,
  disabled,
  onChange,
}: {
  label: string;
  defaultLabel: string;
  prompt: RewritePromptSettings;
  fallback: string;
  previewInherited?: boolean;
  disabled: boolean;
  onChange: (prompt: RewritePromptSettings) => void;
}) {
  const gt = useGT();
  const customLabel = gt("Custom");
  const value = prompt.mode === "default" ? defaultLabel : customLabel;
  const trigger = (
    <RowPressable
      accessibilityRole="button"
      accessibilityLabel={gt("{label}, {value}", { label, value })}
      accessibilityState={{ disabled }}
      disabled={disabled}
    >
      <ListRowLayout
        label={label}
        detail={value}
        disabled={disabled}
        accessory={<SymbolView name="chevron.down" size={15} tintColorClassName="accent-chevron" />}
      />
    </RowPressable>
  );
  return (
    <>
      <CouncilMenu
        disabled={disabled}
        actions={[
          { id: "default", title: defaultLabel, state: prompt.mode === "default" ? "on" : "off" },
          { id: "custom", title: customLabel, state: prompt.mode === "custom" ? "on" : "off" },
        ]}
        onPressAction={({ nativeEvent: { event } }) => {
          if (!disabled && (event === "default" || event === "custom")) {
            onChange(selectRewritePromptMode(prompt, event, fallback));
          }
        }}
      >
        {trigger}
      </CouncilMenu>
      {prompt.mode === "custom" ? (
        <MobileRewritePromptEditor
          value={prompt.customInstructions}
          fallback={fallback}
          disabled={disabled}
          onSave={(customInstructions) => onChange({ mode: "custom", customInstructions })}
        />
      ) : previewInherited ? (
        <ScrollView className="max-h-32 px-3" nestedScrollEnabled>
          <Text selectable className="pb-3 text-sm text-foreground-muted">
            {fallback}
          </Text>
        </ScrollView>
      ) : null}
    </>
  );
}

function MobileRewritePromptEditor({
  value,
  fallback,
  disabled,
  onSave,
}: {
  value: string;
  fallback: string;
  disabled: boolean;
  onSave: (text: string) => void;
}) {
  const gt = useGT();
  const [draft, setDraft] = useState<string | null>(null);
  const text = (draft ?? value).trim();
  const dirty = text !== value.trim();
  if (draft === value) setDraft(null);
  return (
    <View className="gap-2 px-3 pb-3">
      <AppTextInput
        accessibilityLabel={gt("Custom rewrite prompt")}
        className="min-h-28 rounded-xl bg-subtle px-3 py-2 text-base text-foreground"
        editable={!disabled}
        maxLength={REWRITE_PROMPT_MAX_LENGTH}
        multiline
        textAlignVertical="top"
        value={draft ?? value}
        placeholder={fallback}
        onChangeText={setDraft}
      />
      {dirty ? (
        <Text accessibilityLiveRegion="polite" className="text-xs text-foreground-muted">
          {text.length === 0 ? gt("Enter a prompt.") : gt("Unsaved changes")}
        </Text>
      ) : null}
      <View className="flex-row flex-wrap justify-end gap-2">
        {text !== fallback ? (
          <Button
            label={gt("Restore default text")}
            tone="text"
            size="compact"
            disabled={disabled}
            onPress={() => setDraft(fallback)}
          />
        ) : null}
        <Button
          label={gt("Save prompt")}
          size="compact"
          disabled={disabled || text.length === 0 || !dirty}
          onPress={() => onSave(text)}
        />
      </View>
    </View>
  );
}
