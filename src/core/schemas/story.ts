import { z } from "zod";

/** Scenario of one round. Prompt asks for 80–140 words; Zod allows ~2×. */
export const scenarioSchema = z.object({
  title: z.string().min(3).max(120),
  setting: z.string().min(3).max(300),
  narrative: z.string().min(100).max(2_000),
  stakeholders: z.array(z.string().min(2).max(120)).min(1).max(5),
  pressure: z.string().min(5).max(400),
  // Prompt asks for 3; 2–4 is accepted so an off-by-one does not cost a repair call.
  suggestedOptions: z.array(z.string().min(3).max(200)).min(2).max(4),
});

export const metricsSchema = z.object({
  reputation: z.number().int().min(-2).max(2),
  cash: z.number().int().min(-2).max(2),
  morale: z.number().int().min(-2).max(2),
});

const consequenceCore = {
  decisionAccepted: z.boolean(),
  nudge: z.string().max(400).nullable(),
  outcome: z.string().max(2_000),
  metrics: metricsSchema,
};

type Consequence = {
  decisionAccepted: boolean;
  nudge: string | null;
  outcome: string;
};

/**
 * Cross-field rules JSON Schema cannot express: an accepted decision must carry a real
 * outcome and the continuation; a rejected one must carry a nudge. A failed refinement
 * makes the SDK throw NoObjectGeneratedError, which triggers the repair/fallback path.
 */
function requireContinuation(
  value: Consequence,
  continuation: unknown,
  field: string,
  ctx: z.RefinementCtx,
) {
  if (value.decisionAccepted) {
    if (!continuation) {
      ctx.addIssue({
        code: "custom",
        path: [field],
        message: "required when decisionAccepted is true",
      });
    }
    if (value.outcome.trim().length < 50) {
      ctx.addIssue({
        code: "custom",
        path: ["outcome"],
        message: "at least 50 characters when decisionAccepted is true",
      });
    }
  } else if (!value.nudge?.trim()) {
    ctx.addIssue({
      code: "custom",
      path: ["nudge"],
      message: "required when decisionAccepted is false",
    });
  }
}

/** Rounds 1..N-1: consequence of the decision plus the next scenario (one call). */
export const consequenceWithNextScenarioSchema = z
  .object({
    ...consequenceCore,
    nextScenario: scenarioSchema.nullable(),
  })
  .superRefine((v, ctx) =>
    requireContinuation(v, v.nextScenario, "nextScenario", ctx),
  );

/** Round N: the server, not the model, decides that the story ends here. */
export const finalConsequenceSchema = z
  .object({
    ...consequenceCore,
    ending: z
      .object({
        epilogue: z.string().min(50).max(2_000),
        verdict: z.string().min(10).max(600),
        historyComparison: z.string().min(30).max(1_200),
      })
      .nullable(),
  })
  .superRefine((v, ctx) => requireContinuation(v, v.ending, "ending", ctx));

export type Scenario = z.infer<typeof scenarioSchema>;
export type ConsequenceWithNextScenario = z.infer<
  typeof consequenceWithNextScenarioSchema
>;
export type FinalConsequence = z.infer<typeof finalConsequenceSchema>;

export type Metrics = z.infer<typeof metricsSchema>;
export type Ending = NonNullable<FinalConsequence["ending"]>;
/** What is stored per decided round (the continuation lives in the next round / ending). */
export type StoredConsequence = { outcome: string; metrics: Metrics };
