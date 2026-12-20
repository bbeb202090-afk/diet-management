import { request, type Meal, type MealType } from "./meals";

export type MatchStatus = "matched" | "ambiguous" | "unmatched";

export type NutritionPer100g = {
  kcal: number | null;
  proteinG: number | null;
  carbsG: number | null;
  fatG: number | null;
};

export type DraftCandidateMatch = {
  status: MatchStatus;
  foodId: string | null;
  foodName: string | null;
  matchType: "alias" | "exact" | "contains" | null;
  score: number | null;
  nutritionPer100g: NutritionPer100g | null;
};

export type DraftCandidate = {
  candidateId: string;
  name: string;
  estimatedGrams: number | null;
  gramsRange: [number, number] | null;
  portionLabel: string | null;
  preparation: string | null;
  foodGroupHint: string | null;
  confidence: number;
  needsConfirmation: string[];
  notes: string | null;
  match: DraftCandidateMatch;
};

export type DraftStatus =
  | "processing"
  | "ready"
  | "confirmed"
  | "discarded"
  | "failed";

export type MealDraft = {
  id: string;
  status: DraftStatus;
  imageUrl: string | null;
  expiresAt: string;
  createdAt: string;
  candidates: DraftCandidate[];
  warnings: string[];
  errorCode: string | null;
};

export type ConfirmDraftItemInput = {
  candidateId?: string;
  foodId?: string;
  name?: string;
  portionGrams?: number;
  portionNote?: string;
  cookingStyle?: "less_oil" | "normal" | "more_oil";
  foodGroup?: string;
};

export type ConfirmDraftInput = {
  mealType: MealType;
  eatenAt: string;
  items: ConfirmDraftItemInput[];
};

/** Uploads the photo and returns the draft created by the vision Agent. */
export function uploadMealImage(file: File): Promise<MealDraft> {
  const form = new FormData();
  form.append("image", file, file.name);
  return request<MealDraft>("/api/meal-drafts", {
    method: "POST",
    body: form,
  });
}

export function getMealDraft(id: string): Promise<MealDraft> {
  return request<MealDraft>(`/api/meal-drafts/${encodeURIComponent(id)}`);
}

/**
 * Confirms a draft. The payload intentionally contains only names, food
 * references and portions; nutrition is recomputed by the backend from the
 * food library and can never be supplied by the browser.
 */
export function confirmMealDraft(
  id: string,
  input: ConfirmDraftInput,
): Promise<Meal> {
  return request<Meal>(`/api/meal-drafts/${encodeURIComponent(id)}/confirm`, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function discardMealDraft(id: string): Promise<void> {
  return request<void>(`/api/meal-drafts/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}
