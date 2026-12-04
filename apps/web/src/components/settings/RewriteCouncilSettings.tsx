import {
  DEFAULT_REWRITE_PROMPT,
  DEFAULT_REWRITE_PROMPT_SETTINGS,
  REWRITE_PROMPT_MAX_LENGTH,
  REWRITE_PROMPT_NAME_MAX_LENGTH,
  isManagedSettingPath,
  readCustomRewritePrompt,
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
import { useState, type Dispatch, type SetStateAction } from "react";
import { randomUUID } from "../../lib/utils";
import { getCustomModelOptionsByInstance } from "../../modelSelection";
import {
  providerInstanceEntriesFor,
  resolveDefaultProviderModelSelection,
} from "../../providerInstances";
import { ProviderModelPicker } from "../chat/ProviderModelPicker";
import { TraitsPicker } from "../chat/TraitsPicker";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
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

type RewritePromptControl = {
  prompt: RewritePromptSettings;
  fallback: string;
  loadLabel: string;
  supportsPromptNames: boolean;
  disabled: boolean;
  onSave: (prompt: RewritePromptSettings, onFailed?: () => void) => void;
};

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
  const supportsPromptNames = config?.environment.capabilities.rewritePromptNames === true;
  const supportsSeatIds = config?.environment.capabilities.rewriteCouncilSeatIds === true;
  const promptDisabled =
    disabled || isManagedSettingPath(config?.managedPolicy ?? undefined, "rewritePrompt");
  const councilDisabled =
    disabled || isManagedSettingPath(config?.managedPolicy ?? undefined, "rewriteCouncil");
  const update = useUpdateScopedSettings();
  const entries = providerInstanceEntriesFor(providers, settings, null);
  const disabledReason = useScopedModelDisabledReason(settings, entries);
  const { rewriteCouncil: council, rewritePrompt } = settings;
  const seats = rewriteCouncilSeats(council);
  const identifiedCouncil = seats.map(({ selection, key }) =>
    supportsSeatIds ? { ...selection, seatId: key } : selection,
  );
  const councilPrompt = resolveRewritePrompt(rewritePrompt);
  const usesSharedCustom = readCustomRewritePrompt(rewritePrompt) !== undefined;
  const inheritedLabel = usesSharedCustom
    ? (rewritePrompt.name ?? gt("Shared prompt"))
    : gt("Built-in prompt");
  const loadBuiltIn = gt("Load built-in text");
  const loadInherited = usesSharedCustom ? gt("Load shared text") : loadBuiltIn;
  const defaultSelection = resolveDefaultProviderModelSelection(
    providers,
    settings.defaultModelSelection,
  );
  const save = (entries: ReadonlyArray<RewriteCouncilEntry>, onFailed?: () => void) =>
    update(
      { rewriteCouncil: supportsPrompts ? { expected: council, entries } : entries },
      onFailed ? { onFailed } : undefined,
    );
  const sharedPrompt: RewritePromptControl = {
    prompt: rewritePrompt,
    fallback: DEFAULT_REWRITE_PROMPT,
    loadLabel: loadBuiltIn,
    supportsPromptNames,
    disabled: promptDisabled,
    onSave: (rewritePrompt, onFailed) =>
      update({ rewritePrompt }, onFailed ? { onFailed } : undefined),
  };
  const replace = (index: number, selection: RewriteCouncilEntry, onFailed?: () => void) =>
    save(
      identifiedCouncil.map((seat, i) =>
        i === index ? { ...selection, ...(seat.seatId ? { seatId: seat.seatId } : {}) } : seat,
      ),
      onFailed,
    );
  return (
    <SettingsSection title={gt("Rewrites")}>
      <SettingsRow
        serverScoped
        allowReadOnlyChildren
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
              !councilDisabled &&
              defaultSelection &&
              save([
                ...identifiedCouncil,
                supportsSeatIds ? { ...defaultSelection, seatId: randomUUID() } : defaultSelection,
              ])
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
                    {...(duplicated ? { triggerAriaLabel: model } : {})}
                    triggerSuffix={
                      duplicated ? (
                        <span aria-hidden className="shrink-0 text-muted-foreground">
                          {`#${index + 1}`}
                        </span>
                      ) : null
                    }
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
                        inheritedLabel={inheritedLabel}
                        loadLabel={loadInherited}
                        supportsPromptNames={supportsPromptNames}
                        disabled={councilDisabled}
                        onSave={(prompt, onFailed) => replace(index, { ...seat, prompt }, onFailed)}
                      />
                    ) : null}
                    <Button
                      variant="ghost-muted"
                      size="icon-xs"
                      disabled={councilDisabled}
                      aria-label={gt("Remove {model} from council", { model })}
                      onClick={() => save(identifiedCouncil.filter((_, i) => i !== index))}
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
        <SharedRewritePromptEditor key={environmentId} label={inheritedLabel} {...sharedPrompt} />
      ) : null}
    </SettingsSection>
  );
}

function RewritePromptModeSelect({
  label,
  defaultLabel,
  prompt,
  fallback,
  disabled,
  onSave,
  draft,
  setDraft,
}: RewritePromptControl & {
  label: string;
  defaultLabel: string;
  draft: string | null;
  setDraft: Dispatch<SetStateAction<string | null>>;
}) {
  const gt = useGT();
  const { mode } = prompt;
  return (
    <Select
      value={mode}
      disabled={disabled}
      onValueChange={(value) => {
        if (value === "default" || value === "custom") {
          setDraft(null);
          onSave(selectRewritePromptMode(prompt, value, fallback), () =>
            setDraft((current) => current ?? draft),
          );
        }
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

function SharedRewritePromptEditor({
  label,
  ...control
}: RewritePromptControl & { label: string }) {
  const gt = useGT();
  const [draft, setDraft] = useState<string | null>(null);
  const [nameDraft, setNameDraft] = useState<string | null>(null);
  return (
    <SettingsRow
      serverScoped
      settingKeys={["rewritePrompt"]}
      title={label}
      description={gt("Council members use this by default.")}
      control={
        <RewritePromptModeSelect
          label={label}
          defaultLabel={gt("Built-in")}
          draft={draft}
          setDraft={(value) => {
            setNameDraft(null);
            setDraft(value);
          }}
          {...control}
        />
      }
    >
      {control.prompt.mode === "custom" ? (
        <div className="mt-3 max-w-2xl pb-3.5">
          <RewritePromptEditor
            {...control}
            draft={draft}
            setDraft={setDraft}
            nameDraft={nameDraft}
            setNameDraft={setNameDraft}
          />
        </div>
      ) : null}
    </SettingsRow>
  );
}

function RewritePromptEditor({
  prompt,
  fallback,
  loadLabel,
  supportsPromptNames,
  disabled,
  onSave,
  draft,
  setDraft,
  nameDraft,
  setNameDraft,
}: RewritePromptControl & {
  draft: string | null;
  setDraft: Dispatch<SetStateAction<string | null>>;
  nameDraft: string | null;
  setNameDraft: Dispatch<SetStateAction<string | null>>;
}) {
  const gt = useGT();
  const value = prompt.customInstructions;
  const text = (draft ?? value).trim();
  const name = (nameDraft ?? prompt.name ?? "").trim();
  const dirty = text !== value.trim() || name !== (prompt.name ?? "");
  const canSave = !disabled && text.length > 0 && dirty;
  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (!canSave) return;
        setDraft(null);
        setNameDraft(null);
        onSave(
          {
            mode: "custom",
            customInstructions: text,
            ...(supportsPromptNames ? { name: name || null } : {}),
          },
          () => {
            setDraft((current) => current ?? text);
            setNameDraft((current) => current ?? name);
          },
        );
      }}
    >
      {supportsPromptNames ? (
        <Input
          aria-label={gt("Prompt name (optional)")}
          maxLength={REWRITE_PROMPT_NAME_MAX_LENGTH}
          value={nameDraft ?? prompt.name ?? ""}
          placeholder={gt("Prompt name (optional)")}
          readOnly={disabled}
          onChange={(event) => setNameDraft(event.target.value)}
        />
      ) : null}
      <Textarea
        aria-label={gt("Custom rewrite prompt")}
        rows={5}
        maxLength={REWRITE_PROMPT_MAX_LENGTH}
        value={draft ?? value}
        placeholder={fallback}
        readOnly={disabled}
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
            {loadLabel}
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
  inheritedLabel,
  ...control
}: RewritePromptControl & { model: string; inheritedLabel: string }) {
  const gt = useGT();
  const { prompt, fallback } = control;
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<string | null>(null);
  const [nameDraft, setNameDraft] = useState<string | null>(null);
  const custom = prompt.mode === "custom";
  const source =
    readCustomRewritePrompt(prompt) === undefined
      ? inheritedLabel
      : (prompt.name ?? gt("Custom prompt"));
  const unsaved =
    !open &&
    custom &&
    ((draft ?? prompt.customInstructions).trim() !== prompt.customInstructions.trim() ||
      (nameDraft ?? prompt.name ?? "").trim() !== (prompt.name ?? ""))
      ? gt("Unsaved")
      : null;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={<Button size="xs" variant={custom ? "outline" : "ghost-muted"} />}
        aria-label={gt("{model}, {source}", {
          model,
          source: unsaved ? `${source}, ${unsaved}` : source,
        })}
      >
        <FilePenLineIcon />
        {unsaved && source !== inheritedLabel ? gt("Custom") : source}
        {unsaved ? (
          <span className="text-warning-foreground" aria-hidden>
            {unsaved}
          </span>
        ) : null}
      </PopoverTrigger>
      <PopoverPopup width="lg" side="top" align="end">
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <PopoverTitle>{gt("Rewrite prompt for {model}", { model })}</PopoverTitle>
            <div className="w-fit max-w-full">
              <RewritePromptModeSelect
                label={gt("Prompt source")}
                defaultLabel={inheritedLabel}
                draft={draft}
                setDraft={(value) => {
                  setNameDraft(null);
                  setDraft(value);
                }}
                {...control}
              />
            </div>
          </div>
          {custom ? (
            <RewritePromptEditor
              {...control}
              draft={draft}
              setDraft={setDraft}
              nameDraft={nameDraft}
              setNameDraft={setNameDraft}
            />
          ) : (
            <Textarea aria-label={inheritedLabel} rows={3} value={fallback} readOnly />
          )}
        </div>
      </PopoverPopup>
    </Popover>
  );
}
