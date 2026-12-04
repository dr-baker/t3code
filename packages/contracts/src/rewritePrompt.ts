import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as SchemaTransformation from "effect/SchemaTransformation";
import { TrimmedNonEmptyString } from "./baseSchemas.ts";
import { ModelSelection } from "./modelSelection.ts";

export const REWRITE_PROMPT_MAX_LENGTH = 10_000;
export const REWRITE_PROMPT_NAME_MAX_LENGTH = 80;

export const RewritePromptName = TrimmedNonEmptyString.check(
  Schema.isMaxLength(REWRITE_PROMPT_NAME_MAX_LENGTH),
);

export const RewritePromptSettings = Schema.Struct({
  mode: Schema.Literals(["default", "custom"]),
  name: Schema.optionalKey(Schema.NullOr(RewritePromptName)),
  customInstructions: Schema.String.check(Schema.isMaxLength(REWRITE_PROMPT_MAX_LENGTH)),
});
export type RewritePromptSettings = typeof RewritePromptSettings.Type;

export const DEFAULT_REWRITE_PROMPT_SETTINGS: RewritePromptSettings = {
  mode: "default",
  customInstructions: "",
};

export const DEFAULT_REWRITE_PROMPT =
  "Rewrite the last assistant answer to give the user the information they need. Choose your own structure, examples, and level of detail. Use the original request as context for writing the answer. Do not repeat the underlying task or change project files. Use any available skills that improve the presentation, including visualizations when helpful. End with a Skills used line listing the skills you actually used, or None.";

export function readCustomRewritePrompt(settings: RewritePromptSettings | undefined) {
  return settings?.mode === "custom" ? settings.customInstructions.trim() || undefined : undefined;
}

export function resolveRewritePrompt(
  settings: RewritePromptSettings | undefined,
  fallback = DEFAULT_REWRITE_PROMPT,
): string {
  return readCustomRewritePrompt(settings) ?? fallback;
}

export function selectRewritePromptMode(
  settings: RewritePromptSettings,
  mode: RewritePromptSettings["mode"],
  fallback: string,
): RewritePromptSettings {
  return {
    ...settings,
    mode,
    customInstructions:
      mode === "custom" && !settings.customInstructions.trim()
        ? fallback
        : settings.customInstructions,
  };
}

const decodeSelection = Schema.decodeEffect(ModelSelection);
const seatFields = {
  seatId: Schema.optionalKey(TrimmedNonEmptyString),
  prompt: Schema.optionalKey(RewritePromptSettings),
};
export const RewriteCouncilEntry = Schema.Struct({
  ...ModelSelection.from.fields,
  ...seatFields,
}).pipe(
  Schema.decodeTo(
    Schema.toType(Schema.Struct({ ...ModelSelection.to.fields, ...seatFields })),
    SchemaTransformation.transformEffect({
      decode: ({ seatId, prompt, ...selection }, options) =>
        decodeSelection(selection, options).pipe(
          Effect.mapError((error) => error.issue),
          Effect.map((value) => ({
            ...value,
            ...(seatId === undefined ? {} : { seatId }),
            ...(prompt === undefined ? {} : { prompt }),
          })),
        ),
      encode: Effect.succeed,
    }),
  ),
);
export type RewriteCouncilEntry = typeof RewriteCouncilEntry.Type;
