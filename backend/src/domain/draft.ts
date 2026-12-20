import { z } from "zod";
import { eatenAtSchema, MEAL_TYPES, UUID_RE } from "./meal";

export const FOOD_GROUPS = [
  "staple",
  "vegetable",
  "fruit",
  "protein",
  "dairy",
  "mixed",
  "snack",
  "beverage",
  "other",
] as const;

export type FoodGroup = (typeof FOOD_GROUPS)[number];

export const COOKING_STYLES = ["less_oil", "normal", "more_oil"] as const;
export type CookingStyle = (typeof COOKING_STYLES)[number];

export const NEEDS_CONFIRMATION = [
  "name",
  "grams",
  "preparation",
  "oilLevel",
] as const;

export const DRAFT_STATUSES = [
  "processing",
  "ready",
  "confirmed",
  "discarded",
  "failed",
] as const;
export type DraftStatus = (typeof DRAFT_STATUSES)[number];

/**
 * Strict model output contract. Unknown keys (for example nutrition, foodId,
 * userId or mealType) are rejected so the model can only propose candidates.
 */
export const visionCandidateSchema = z
  .strictObject({
    candidateId: z.string().trim().min(1).max(64),
    name: z.string().trim().min(1).max(100),
    estimatedGrams: z
      .number()
      .finite()
      .min(0)
      .max(2000)
      .nullable(),
    gramsRange: z
      .tuple([
        z.number().finite().min(0).max(2000),
        z.number().finite().min(0).max(2000),
      ])
      .nullable(),
    portionLabel: z.string().trim().min(1).max(100).nullable(),
    preparation: z.string().trim().min(1).max(50).nullable(),
    foodGroupHint: z.enum(FOOD_GROUPS).nullable(),
    confidence: z.number().finite().min(0).max(1),
    needsConfirmation: z.array(z.enum(NEEDS_CONFIRMATION)).max(4),
    notes: z.string().trim().max(500).nullable(),
  })
  .superRefine((candidate, context) => {
    if (new Set(candidate.needsConfirmation).size !== candidate.needsConfirmation.length) {
      context.addIssue({
        code: "custom",
        path: ["needsConfirmation"],
        message: "needsConfirmation 不能重复",
      });
    }
    if (candidate.gramsRange) {
      const [low, high] = candidate.gramsRange;
      if (low > high) {
        context.addIssue({
          code: "custom",
          path: ["gramsRange"],
          message: "克数区间下限不能大于上限",
        });
      }
      if (
        candidate.estimatedGrams !== null &&
        (candidate.estimatedGrams < low || candidate.estimatedGrams > high)
      ) {
        context.addIssue({
          code: "custom",
          path: ["estimatedGrams"],
          message: "估算克数必须落在克数区间内",
        });
      }
    }
  });

export const visionOutputSchema = z
  .strictObject({
    schemaVersion: z.literal("meal-vision/v1"),
    overallConfidence: z.number().finite().min(0).max(1),
    items: z.array(visionCandidateSchema).min(1).max(20),
    warnings: z.array(z.string().trim().min(1).max(300)).max(10),
  })
  .superRefine((output, context) => {
    const ids = output.items.map((item) => item.candidateId);
    if (new Set(ids).size !== ids.length) {
      context.addIssue({
        code: "custom",
        path: ["items"],
        message: "candidateId 在草稿内必须唯一",
      });
    }
  });

export type VisionCandidate = z.infer<typeof visionCandidateSchema>;
export type VisionOutput = z.infer<typeof visionOutputSchema>;

export const MATCH_STATUSES = ["matched", "ambiguous", "unmatched"] as const;
export type MatchStatus = (typeof MATCH_STATUSES)[number];

export type NutritionPer100g = {
  kcal: number | null;
  proteinG: number | null;
  carbsG: number | null;
  fatG: number | null;
};

export type CandidateMatch = {
  status: MatchStatus;
  foodId: string | null;
  foodName: string | null;
  matchType: "alias" | "exact" | "contains" | null;
  score: number | null;
  nutritionPer100g: NutritionPer100g | null;
};

export type DraftCandidate = VisionCandidate & {
  match: CandidateMatch;
};

export type DraftDto = {
  id: string;
  status: DraftStatus;
  imageUrl: string | null;
  expiresAt: string;
  createdAt: string;
  candidates: DraftCandidate[];
  warnings: string[];
  errorCode: string | null;
};

export type StoredDraftMeta = {
  schemaVersion?: string;
  overallConfidence?: number;
  warnings?: string[];
};

export const draftParamsSchema = z.object({
  id: z.string().regex(UUID_RE, "草稿 ID 不合法"),
});

export const confirmDraftItemSchema = z
  .strictObject({
    candidateId: z.string().trim().min(1).max(64).optional(),
    foodId: z.string().regex(UUID_RE, "必须是合法的 UUID").optional(),
    name: z.string().trim().min(1, "食物名称不能为空").max(100).optional(),
    portionGrams: z
      .number()
      .finite("份量必须是有限数字")
      .gt(0, "份量必须大于 0")
      .lte(10000, "份量不能超过 10000 克")
      .optional(),
    portionNote: z
      .string()
      .trim()
      .min(1, "份量说明不能为空")
      .max(200, "份量说明不能超过 200 字")
      .optional(),
    cookingStyle: z.enum(COOKING_STYLES, { message: "烹饪方式不合法" }).optional(),
    foodGroup: z.enum(FOOD_GROUPS, { message: "食物分组不合法" }).optional(),
  })
  .superRefine((value, context) => {
    if (!value.foodId && !value.name) {
      context.addIssue({
        code: "custom",
        path: ["name"],
        message: "必须提供食物库引用或自定义名称",
      });
    }
    if (value.portionGrams == null && value.portionNote == null) {
      context.addIssue({
        code: "custom",
        path: ["portionGrams"],
        message: "克数和份量说明至少填写一项",
      });
    }
  });

export const confirmDraftSchema = z
  .strictObject({
    mealType: z.enum(MEAL_TYPES, { message: "餐次不合法" }),
    eatenAt: eatenAtSchema,
    items: z
      .array(confirmDraftItemSchema)
      .min(1, "至少添加一条明细")
      .max(50, "一餐最多 50 条明细"),
  })
  .strict();

export type ConfirmDraftInput = z.infer<typeof confirmDraftSchema>;
export type ConfirmDraftItem = z.infer<typeof confirmDraftItemSchema>;
