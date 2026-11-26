import {
  DEFAULT_REWRITE_PROMPT,
  DEFAULT_REWRITE_PROMPT_SETTINGS,
  REWRITE_PROMPT_MAX_LENGTH,
  isManagedSettingPath,
  resolveRewritePrompt,
  selectRewritePromptMode,
  type EnvironmentId,
  type RewriteCouncilEntry,
  type RewritePromptSettings,
  type ServerProvider,
} from "@t3tools/contracts";
import {
  createModelSelection,
  pickModelSelection,
  rewriteCouncilSeats,
} from "@t3tools/shared/model";
import { T, useGT } from "gt-react";
import { FilePenLineIcon, PlusIcon, XIcon } from "lucide-react";
import { useState } from "react";
import { getCustomModelOptionsByInstance } from "../../modelSelection";
import {
  providerInstanceEntriesFor,
  resolveDefaultProviderModelSelection,
} from "../../providerInstances";
import { ProviderModelPicker } from "../chat/ProviderModelPicker";
import { TraitsPicker } from "../chat/TraitsPicker";
import { Button } from "../ui/button";
import { Popover, PopoverPopup, PopoverTitle, PopoverTrigger } from "../ui/popover";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { Textarea } from "../ui/textarea";
import { SETTINGS_PICKER_TRIGGER_CLASSNAME, SettingsRow, SettingsSection } from "./settingsLayout";
import { useSearchableSetting } from "./settingsSearch";
import {
  useScopedSettings,
  useScopedSettingsMixed,
  useScopedSettingsWriteAllowed,
  useUpdateScopedSettings,
} from "./useScopedSettings";
import { useSettingsScope } from "./SettingsScopeContext";
import { useScopedModelDisabledReason } from "./useScopedModelAvailability";

export function RewriteCouncilSettings({
  environmentId,
  providers,
}: {
  environmentId: EnvironmentId | null;
  providers: ReadonlyArray<ServerProvider>;
}) {
  const gt = useGT();
  const setting = useSearchableSetting();
  const settings = useScopedSettings();
  const { connectedEnvironments, environment } = useSettingsScope();
  const mixed = useScopedSettingsMixed(["rewriteCouncil"]);
  const canWrite = useScopedSettingsWriteAllowed();
  const multipleEnvironments = connectedEnvironments.length > 1;
  const disabled = multipleEnvironments || !canWrite;
  const config = environment?.serverConfig;
  const supportsPrompts = config?.environment.capabilities.rewritePrompts === true;
  const promptDisabled =
    disabled || isManagedSettingPath(config?.managedPolicy ?? undefined, "rewritePrompt");
  const councilDisabled =
    disabled || isManagedSettingPath(config?.managedPolicy ?? undefined, "rewriteCouncil");
  const update = useUpdateScopedSettings();
  const entries = providerInstanceEntriesFor(providers, settings, null);
  const disabledReason = useScopedModelDisabledReason(settings, entries);
  const { rewriteCouncil: council, rewritePrompt } = settings;
  const seats = rewriteCouncilSeats(council);
  const councilPrompt = resolveRewritePrompt(rewritePrompt);
  const defaultSelection = resolveDefaultProviderModelSelection(
    providers,
    settings.defaultModelSelection,
  );
  const save = (entries: ReadonlyArray<RewriteCouncilEntry>, onFailed?: () => void) =>
    update(
      { rewriteCouncil: supportsPrompts ? { expected: council, entries } : entries },
      onFailed ? { onFailed } : undefined,
    );
  const savePrompt = (rewritePrompt: RewritePromptSettings, onFailed?: () => void) =>
    update({ rewritePrompt }, onFailed ? { onFailed } : undefined);
  const replace = (index: number, selection: RewriteCouncilEntry, onFailed?: () => void) =>
    save(
      council.map((seat, i) => (i === index ? selection : seat)),
      onFailed,
    );
  return (
    <SettingsSection title={gt("Rewrites")}>
      <SettingsRow
        serverScoped
        settingKeys={["rewriteCouncil"]}
        mixed={mixed}
        status={
          multipleEnvironments
            ? mixed
              ? gt(
                  "Council settings differ across environments. Select an environment to edit its council.",
                )
              : gt("Select an environment to configure its council.")
            : undefined
        }
        {...setting("rewrite-council")}
        description={gt(
          "Each member writes an independent answer when you choose Rewrites on a finished turn.",
        )}
        control={
          <Button
            size="sm"
            variant="outline"
            disabled={councilDisabled || !defaultSelection}
            onClick={() =>
              !councilDisabled && defaultSelection && save([...council, defaultSelection])
            }
          >
            <PlusIcon />
            <T>Add model</T>
          </Button>
        }
      >
        {!multipleEnvironments && seats.length > 0 ? (
          <div className="mt-2 divide-y divide-border/60 pb-1">
            {seats.map(({ selection: seat, key, duplicated }, index) => {
              const entry = entries.find((candidate) => candidate.instanceId === seat.instanceId);
              const name =
                entry?.models.find((model) => model.slug === seat.model)?.name ?? seat.model;
              const model = duplicated ? `${name} #${index + 1}` : name;
              return (
                <div
                  key={`${environmentId}:${key}`}
                  className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2"
                >
                  <ProviderModelPicker
                    disabled={councilDisabled}
                    environmentId={environmentId}
                    activeInstanceId={seat.instanceId}
                    model={seat.model}
                    lockedProvider={null}
                    instanceEntries={entries}
                    modelOptionsByInstance={getCustomModelOptionsByInstance(
                      settings,
                      providers,
                      seat.instanceId,
                      seat.model,
                    )}
                    getModelDisabledReason={disabledReason}
                    triggerClassName={SETTINGS_PICKER_TRIGGER_CLASSNAME}
                    onInstanceModelChange={(instance, model) =>
                      replace(index, {
                        ...pickModelSelection(seat, instance, model),
                        ...(seat.prompt === undefined ? {} : { prompt: seat.prompt }),
                      })
                    }
                  />
                  {entry && (
                    <TraitsPicker
                      disabled={councilDisabled}
                      provider={entry.driverKind}
                      models={entry.models}
                      model={seat.model}
                      modelOptions={seat.options ?? []}
                      allowPromptInjectedEffort={false}
                      triggerClassName={SETTINGS_PICKER_TRIGGER_CLASSNAME}
                      onModelOptionsChange={(options) =>
                        replace(index, {
                          ...createModelSelection(seat.instanceId, seat.model, options),
                          ...(seat.prompt === undefined ? {} : { prompt: seat.prompt }),
                        })
                      }
                    />
                  )}
                  <div className="ms-auto flex items-center gap-2">
                    {supportsPrompts ? (
                      <CouncilEntryPrompt
                        model={model}
                        prompt={seat.prompt ?? DEFAULT_REWRITE_PROMPT_SETTINGS}
                        fallback={councilPrompt}
                        disabled={councilDisabled}
                        onSave={(prompt, onFailed) => replace(index, { ...seat, prompt }, onFailed)}
                      />
                    ) : null}
                    <Button
                      variant="ghost-muted"
                      size="icon-xs"
                      disabled={councilDisabled}
                      aria-label={gt("Remove {model} from council", { model })}
                      onClick={() => save(council.filter((_, i) => i !== index))}
                    >
                      <XIcon />
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        ) : null}
      </SettingsRow>
      {supportsPrompts && !multipleEnvironments ? (
        <SettingsRow
          serverScoped
          settingKeys={["rewritePrompt"]}
          title={gt("Rewrite prompt")}
          description={gt("Council members use this by default.")}
          control={
            <RewritePromptModeSelect
              label={gt("Rewrite prompt")}
              defaultLabel={gt("Built-in")}
              mode={rewritePrompt.mode}
              disabled={promptDisabled}
              onChange={(mode) =>
                savePrompt(selectRewritePromptMode(rewritePrompt, mode, DEFAULT_REWRITE_PROMPT))
              }
            />
          }
        >
          {rewritePrompt.mode === "custom" ? (
            <div className="mt-3 max-w-2xl pb-3.5">
              <RewritePromptEditor
                key={environmentId}
                label={gt("Custom rewrite prompt")}
                value={rewritePrompt.customInstructions}
                fallback={DEFAULT_REWRITE_PROMPT}
                disabled={promptDisabled}
                onSave={(customInstructions, onFailed) =>
                  savePrompt({ mode: "custom", customInstructions }, onFailed)
                }
              />
            </div>
          ) : null}
        </SettingsRow>
      ) : null}
    </SettingsSection>
  );
}

function RewritePromptModeSelect({
  label,
  defaultLabel,
  mode,
  disabled,
  onChange,
}: {
  label: string;
  defaultLabel: string;
  mode: RewritePromptSettings["mode"];
  disabled: boolean;
  onChange: (mode: RewritePromptSettings["mode"]) => void;
}) {
  const gt = useGT();
  return (
    <Select
      value={mode}
      disabled={disabled}
      onValueChange={(value) => {
        if (value === "default" || value === "custom") onChange(value);
      }}
    >
      <SelectTrigger size="sm" aria-label={label}>
        <SelectValue>{mode === "default" ? defaultLabel : gt("Custom")}</SelectValue>
      </SelectTrigger>
      <SelectPopup align="end" alignItemWithTrigger={false}>
        <SelectItem value="default">{defaultLabel}</SelectItem>
        <SelectItem value="custom">
          <T>Custom</T>
        </SelectItem>
      </SelectPopup>
    </Select>
  );
}

function RewritePromptEditor({
  label,
  value,
  fallback,
  disabled,
  onSave,
}: {
  label: string;
  value: string;
  fallback: string;
  disabled: boolean;
  onSave: (text: string, onFailed: () => void) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const text = (draft ?? value).trim();
  const dirty = text !== value.trim();
  const canSave = !disabled && text.length > 0 && dirty;
  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (!canSave) return;
        setDraft(null);
        onSave(text, () => setDraft((current) => current ?? text));
      }}
    >
      <Textarea
        aria-label={label}
        rows={5}
        maxLength={REWRITE_PROMPT_MAX_LENGTH}
        value={draft ?? value}
        placeholder={fallback}
        disabled={disabled}
        onChange={(event) => setDraft(event.target.value)}
      />
      <div className="flex flex-wrap items-center justify-end gap-2">
        {dirty ? (
          <p role="status" className="me-auto text-xs text-muted-foreground">
            {text.length === 0 ? <T>Enter a prompt.</T> : <T>Unsaved changes</T>}
          </p>
        ) : null}
        {text !== fallback ? (
          <Button
            size="sm"
            variant="ghost-muted"
            disabled={disabled}
            onClick={() => setDraft(fallback)}
          >
            <T>Restore default text</T>
          </Button>
        ) : null}
        <Button size="sm" variant="outline" type="submit" disabled={!canSave}>
          <T>Save prompt</T>
        </Button>
      </div>
    </form>
  );
}

function CouncilEntryPrompt({
  model,
  prompt,
  fallback,
  disabled,
  onSave,
}: {
  model: string;
  prompt: RewritePromptSettings;
  fallback: string;
  disabled: boolean;
  onSave: (prompt: RewritePromptSettings, onFailed?: () => void) => void;
}) {
  const gt = useGT();
  const custom = prompt.mode === "custom";
  return (
    <Popover>
      <PopoverTrigger
        render={<Button size="xs" variant={custom ? "outline" : "ghost-muted"} />}
        aria-label={gt("{model}, {source}", {
          model,
          source: custom ? gt("Custom prompt") : gt("Council prompt"),
        })}
        disabled={disabled}
      >
        <FilePenLineIcon />
        {custom ? gt("Custom prompt") : gt("Prompt")}
      </PopoverTrigger>
      <PopoverPopup width="lg" side="top" align="end" keepMounted>
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <PopoverTitle>{gt("Rewrite prompt for {model}", { model })}</PopoverTitle>
            <div className="w-fit max-w-full">
              <RewritePromptModeSelect
                label={gt("Prompt source")}
                defaultLabel={gt("Council prompt")}
                mode={prompt.mode}
                disabled={disabled}
                onChange={(mode) => onSave(selectRewritePromptMode(prompt, mode, fallback))}
              />
            </div>
          </div>
          {custom ? (
            <RewritePromptEditor
              label={gt("Custom rewrite prompt")}
              value={prompt.customInstructions}
              fallback={fallback}
              disabled={disabled}
              onSave={(customInstructions, onFailed) =>
                onSave({ mode: "custom", customInstructions }, onFailed)
              }
            />
          ) : (
            <Textarea aria-label={gt("Council prompt")} rows={3} value={fallback} readOnly />
          )}
        </div>
      </PopoverPopup>
    </Popover>
  );
}
