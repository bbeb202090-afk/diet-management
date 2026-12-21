export type MealType = "breakfast" | "lunch" | "dinner" | "snack";

export type Food = {
  id: string;
  name: string;
  source_name: string;
  source_reference: string | null;
  kcal_per_100g: number | null;
  protein_g_per_100g: number | null;
  carbs_g_per_100g: number | null;
  fat_g_per_100g: number | null;
  created_at: string;
};

export type MealItem = {
  id: string;
  foodId: string | null;
  foodName: string;
  portionGrams: number | null;
  portionNote: string | null;
  nutritionSource: string | null;
  energyKcal: number | null;
  proteinG: number | null;
  carbsG: number | null;
  fatG: number | null;
};

export type Meal = {
  id: string;
  mealType: MealType;
  eatenAt: string;
  createdAt: string;
  items: MealItem[];
};

export type SessionUser = {
  id: string;
  displayName: string;
  timeZone: string;
};

export type SessionResponse = {
  created: boolean;
  user: SessionUser;
  expiresAt: string;
};

export type MealItemInput = {
  /** Existing meal_items id when editing a meal (keeps photo metadata). */
  id?: string;
  foodId?: string;
  name?: string;
  portionGrams?: number;
  portionNote?: string;
};

export type CreateMealInput = {
  mealType: MealType;
  eatenAt: string;
  items: MealItemInput[];
};

type ErrorPayload = {
  error?: {
    code?: string;
    message?: string;
    fields?: Record<string, string>;
    retryable?: boolean;
  };
};

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly fields: Record<string, string>;
  readonly retryable: boolean;

  constructor(
    message: string,
    status: number,
    code = "REQUEST_FAILED",
    fields: Record<string, string> = {},
    retryable = false,
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.fields = fields;
    this.retryable = retryable;
  }
}

export async function request<T>(
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const headers = new Headers(init.headers);
  // FormData must let the browser generate the multipart boundary itself.
  if (init.body && !(init.body instanceof FormData) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  let response: Response;
  try {
    response = await fetch(path, {
      credentials: "same-origin",
      ...init,
      headers,
    });
  } catch {
    throw new ApiError("网络连接失败，请稍后重试", 0, "NETWORK_ERROR");
  }

  if (response.status === 204) {
    return undefined as T;
  }

  const contentType = response.headers.get("content-type") ?? "";
  const payload = contentType.includes("application/json")
    ? ((await response.json()) as T & ErrorPayload)
    : null;

  if (!response.ok) {
    const error = (payload as ErrorPayload | null)?.error;
    throw new ApiError(
      error?.message ?? `请求失败（${response.status}）`,
      response.status,
      error?.code ?? "REQUEST_FAILED",
      error?.fields ?? {},
      error?.retryable ?? response.status >= 500,
    );
  }

  return payload as T;
}

export function ensureSession(timeZone?: string): Promise<SessionResponse> {
  return request<SessionResponse>("/api/session", {
    method: "POST",
    body: JSON.stringify(timeZone ? { timeZone } : {}),
  });
}

export function getSession(): Promise<{
  user: SessionUser;
  expiresAt: string;
}> {
  return request("/api/session");
}

export async function getFoods(): Promise<Food[]> {
  return request<Food[]>("/api/foods");
}

export async function getMeals(date: string): Promise<Meal[]> {
  return request<Meal[]>(`/api/meals?date=${encodeURIComponent(date)}`);
}

export function createMeal(input: CreateMealInput): Promise<Meal> {
  return request<Meal>("/api/meals", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function getMeal(id: string): Promise<Meal> {
  return request<Meal>(`/api/meals/${encodeURIComponent(id)}`);
}

export function updateMeal(
  id: string,
  input: CreateMealInput,
): Promise<Meal> {
  return request<Meal>(`/api/meals/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}
