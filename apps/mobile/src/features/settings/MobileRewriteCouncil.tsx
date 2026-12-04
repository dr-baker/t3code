import { useAtomValue } from "@effect/atom-react";
import {
  DEFAULT_REWRITE_PROMPT,
  DEFAULT_REWRITE_PROMPT_SETTINGS,
  REWRITE_PROMPT_MAX_LENGTH,
  REWRITE_PROMPT_NAME_MAX_LENGTH,
  readCustomRewritePrompt,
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
import { uuidv4 } from "../../lib/uuid";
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
  const supportsPromptNames = config?.environment.capabilities.rewritePromptNames === true;
  const supportsSeatIds = config?.environment.capabilities.rewriteCouncilSeatIds === true;
  const usesSharedCustom = readCustomRewritePrompt(prompt) !== undefined;
  const loadBuiltIn = gt("Load built-in text");
  const inheritedPrompt = {
    text: resolveRewritePrompt(prompt),
    label: usesSharedCustom ? (prompt.name ?? gt("Shared prompt")) : gt("Built-in prompt"),
    loadLabel: usesSharedCustom ? gt("Load shared text") : loadBuiltIn,
  };
  const sharedDraft = useRewritePromptDraft(prompt);
  const seats = rewriteCouncilSeats(council);
  const identifiedCouncil = seats.map(({ selection, key }) =>
    supportsSeatIds ? { ...selection, seatId: key } : selection,
  );
  const saveCouncil = (entries: ReadonlyArray<RewriteCouncilEntry>) =>
    onChange({ rewriteCouncil: supportsPrompts ? { expected: council, entries } : entries });
  const replaceSeat = (index: number, entry: RewriteCouncilEntry) =>
    saveCouncil(
      identifiedCouncil.map((seat, i) =>
        i === index ? { ...entry, ...(seat.seatId ? { seatId: seat.seatId } : {}) } : seat,
      ),
    );
  const options = buildModelOptions(config, null, undefined, null).filter(
    (o) => !o.isUnavailable && !o.isHidden,
  );
  const actions = options.map((o) => ({ id: o.key, title: o.providerLabel + " · " + o.label }));
  function select(key: string, index: number) {
    const model = options.find((o) => o.key === key);
    if (!model || councilDisabled) return;
    setOpenEntry(null);
    const seat = council[index];
    if (seat) {
      replaceSeat(
        index,
        seat.prompt ? { ...model.selection, prompt: seat.prompt } : model.selection,
      );
    } else {
      saveCouncil([
        ...identifiedCouncil,
        supportsSeatIds ? { ...model.selection, seatId: uuidv4() } : model.selection,
      ]);
    }
  }
  return (
    <SettingsSection title={gt("Rewrites")}>
      <View className="gap-2 px-3 py-2">
        {seats.map(({ selection: seat, key, duplicated }, index) => (
          <MobileRewriteCouncilMember
            key={key}
            seat={seat}
            index={index}
            duplicated={duplicated}
            options={options}
            modelActions={actions}
            inheritedPrompt={supportsPrompts ? inheritedPrompt : null}
            supportsPromptNames={supportsPromptNames}
            expanded={openEntry === key}
            disabled={councilDisabled}
            onSelect={(key) => select(key, index)}
            onTogglePrompt={() => setOpenEntry(openEntry === key ? null : key)}
            onChange={(seat) => replaceSeat(index, seat)}
            onRemove={() => {
              setOpenEntry(null);
              saveCouncil(identifiedCouncil.filter((_, i) => i !== index));
            }}
          />
        ))}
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
          label={inheritedPrompt.label}
          defaultLabel={gt("Built-in")}
          prompt={prompt}
          fallback={DEFAULT_REWRITE_PROMPT}
          loadLabel={loadBuiltIn}
          {...sharedDraft}
          supportsPromptNames={supportsPromptNames}
          disabled={promptDisabled}
          onChange={(rewritePrompt) => onChange({ rewritePrompt })}
        />
      ) : null}
    </SettingsSection>
  );
}

function MobileRewriteCouncilMember({
  seat,
  index,
  duplicated,
  options,
  modelActions,
  inheritedPrompt,
  supportsPromptNames,
  expanded,
  disabled,
  onSelect,
  onTogglePrompt,
  onChange,
  onRemove,
}: {
  seat: RewriteCouncilEntry;
  index: number;
  duplicated: boolean;
  options: ReturnType<typeof buildModelOptions>;
  modelActions: ComponentProps<typeof Menu>["actions"];
  inheritedPrompt: { text: string; label: string; loadLabel: string } | null;
  supportsPromptNames: boolean;
  expanded: boolean;
  disabled: boolean;
  onSelect: (key: string) => void;
  onTogglePrompt: () => void;
  onChange: (seat: RewriteCouncilEntry) => void;
  onRemove: () => void;
}) {
  const gt = useGT();
  const option = options.find(
    (o) => o.selection.instanceId === seat.instanceId && o.selection.model === seat.model,
  );
  const descriptors = option?.capabilities
    ? getProviderOptionDescriptors({ caps: option.capabilities, selections: seat.options })
    : [];
  const name = option?.label ?? seat.model;
  const model = duplicated ? `${name} #${index + 1}` : name;
  const prompt = seat.prompt ?? DEFAULT_REWRITE_PROMPT_SETTINGS;
  const custom = readCustomRewritePrompt(prompt) !== undefined;
  const draft = useRewritePromptDraft(prompt);
  const unsaved = !expanded && draft.dirty ? gt("Unsaved") : null;
  const source = custom ? (prompt.name ?? gt("Custom prompt")) : (inheritedPrompt?.label ?? "");
  return (
    <View className={index === 0 ? "gap-2" : "gap-2 border-t border-border pt-2"}>
      <View className="flex-row flex-wrap items-center gap-2">
        <CouncilMenu
          disabled={disabled}
          actions={modelActions}
          onPressAction={({ nativeEvent }) => onSelect(nativeEvent.event)}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={model}
            accessibilityState={{ disabled }}
            disabled={disabled}
            className="min-h-10 justify-center rounded-full bg-subtle px-3 py-2"
          >
            <Text className="text-foreground">{model}</Text>
          </Pressable>
        </CouncilMenu>
        {descriptors.map((d) =>
          d.type === "select" ? (
            <CouncilMenu
              disabled={disabled}
              key={d.id}
              actions={d.options
                .filter((c) => !d.promptInjectedValues?.includes(c.id))
                .map((c) => ({ id: c.id, title: c.label }))}
              onPressAction={({ nativeEvent }) =>
                !disabled &&
                onChange({
                  ...seat,
                  options: [
                    ...(seat.options ?? []).filter((o) => o.id !== d.id),
                    { id: d.id, value: nativeEvent.event },
                  ],
                })
              }
            >
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ disabled }}
                disabled={disabled}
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
        {inheritedPrompt ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={gt("{model}, {source}", {
              model,
              source: unsaved ? `${source}, ${unsaved}` : source,
            })}
            accessibilityState={{ expanded }}
            onPress={onTogglePrompt}
            className="min-h-10 justify-center rounded-full bg-subtle px-3 py-2"
          >
            <View className="flex-row items-center gap-2">
              <Text className={custom ? "font-medium text-primary-text" : "text-foreground"}>
                {unsaved && custom ? gt("Custom") : source}
              </Text>
              {unsaved ? <Text className="text-xs text-warning-foreground">{unsaved}</Text> : null}
            </View>
          </Pressable>
        ) : null}
        <Button
          label={gt("Remove")}
          accessibilityLabel={gt("Remove {model} from council", { model })}
          size="compact"
          tone="text"
          disabled={disabled}
          onPress={onRemove}
        />
      </View>
      {inheritedPrompt && expanded ? (
        <View className="rounded-xl border border-border">
          <MobileRewritePromptOptions
            label={gt("Prompt source")}
            defaultLabel={inheritedPrompt.label}
            prompt={prompt}
            fallback={inheritedPrompt.text}
            loadLabel={inheritedPrompt.loadLabel}
            {...draft}
            supportsPromptNames={supportsPromptNames}
            previewInherited
            disabled={disabled}
            onChange={(prompt) => onChange({ ...seat, prompt })}
          />
        </View>
      ) : null}
    </View>
  );
}

function CouncilMenu({ disabled, ...props }: ComponentProps<typeof Menu> & { disabled: boolean }) {
  return disabled ? props.children : <Menu {...props} />;
}

function useRewritePromptDraft(prompt: RewritePromptSettings) {
  const [draft, setDraft] = useState<string | null>(null);
  const [nameDraft, setNameDraft] = useState<string | null>(null);
  const { customInstructions } = prompt;
  const name = prompt.name ?? "";
  if (draft !== null && (draft === customInstructions || prompt.mode === "default")) setDraft(null);
  if (nameDraft !== null && (nameDraft === name || prompt.mode === "default")) setNameDraft(null);
  const dirty =
    prompt.mode === "custom" &&
    ((draft ?? customInstructions).trim() !== customInstructions.trim() ||
      (nameDraft ?? name).trim() !== name);
  return { draft, setDraft, nameDraft, setNameDraft, dirty };
}

type MobileRewritePromptControl = ReturnType<typeof useRewritePromptDraft> & {
  prompt: RewritePromptSettings;
  fallback: string;
  loadLabel: string;
  supportsPromptNames: boolean;
  disabled: boolean;
  onChange: (prompt: RewritePromptSettings) => void;
};

function MobileRewritePromptOptions({
  label,
  defaultLabel,
  previewInherited = false,
  ...control
}: MobileRewritePromptControl & {
  label: string;
  defaultLabel: string;
  previewInherited?: boolean;
}) {
  const gt = useGT();
  const { prompt, fallback, disabled, onChange } = control;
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
        <MobileRewritePromptEditor {...control} />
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
  prompt,
  fallback,
  loadLabel,
  disabled,
  onChange,
  draft,
  setDraft,
  nameDraft,
  setNameDraft,
  supportsPromptNames,
  dirty,
}: MobileRewritePromptControl) {
  const gt = useGT();
  const value = prompt.customInstructions;
  const text = (draft ?? value).trim();
  const name = (nameDraft ?? prompt.name ?? "").trim();
  return (
    <View className="gap-2 px-3 pb-3">
      {supportsPromptNames ? (
        <AppTextInput
          accessibilityLabel={gt("Prompt name (optional)")}
          className="min-h-10 rounded-xl bg-subtle px-3 py-2 text-base text-foreground"
          editable={!disabled}
          maxLength={REWRITE_PROMPT_NAME_MAX_LENGTH}
          value={nameDraft ?? prompt.name ?? ""}
          placeholder={gt("Prompt name (optional)")}
          onChangeText={setNameDraft}
        />
      ) : null}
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
            label={loadLabel}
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
          onPress={() => {
            setDraft(text);
            setNameDraft(name);
            onChange({
              mode: "custom",
              customInstructions: text,
              ...(supportsPromptNames ? { name: name || null } : {}),
            });
          }}
        />
      </View>
    </View>
  );
}
