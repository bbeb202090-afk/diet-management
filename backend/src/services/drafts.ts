import { randomUUID } from "node:crypto";
import { config } from "../config";
import { prisma } from "../db";
import type { AppDependencies } from "../agents/index";
import {
  AgentFailureError,
  AgentTimeoutError,
} from "../agents/types";
import {
  confirmDraftSchema,
  visionOutputSchema,
  type ConfirmDraftInput,
  type ConfirmDraftItem,
  type DraftCandidate,
  type DraftDto,
  type DraftStatus,
  type StoredDraftMeta,
} from "../domain/draft";
import {
  numericToNumber,
  toMealDto,
  type FoodReference,
  type MealDto,
  type NormalizedMealItem,
} from "../domain/meal";
import { ApiError, validationError } from "../http/errors";
import { parseInput } from "../lib/validation";
import { loadFoodMatcher } from "./matching";
import { resolveMealItems } from "./meal-nutrition";

const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const MAX_IMAGE_EDGE = 1280;
const VISION_TIMEOUT_MS = 25_000;
const DRAFT_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const SCHEMA_NAME_RE = /^[a-z_][a-z0-9_]*$/i;

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

export type UploadedImage = {
  buffer: Buffer;
  originalname: string;
  mimetype: string;
  size: number;
};

type SniffedImage = {
  mime: "image/jpeg" | "image/png" | "image/webp";
  ext: "jpg" | "png" | "webp";
};

function sniffImage(buffer: Buffer): SniffedImage | null {
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { mime: "image/jpeg", ext: "jpg" };
  }
  if (buffer.length >= 8 && buffer.subarray(0, 8).equals(PNG_SIGNATURE)) {
    return { mime: "image/png", ext: "png" };
  }
  if (
    buffer.length >= 12 &&
    buffer.toString("ascii", 0, 4) === "RIFF" &&
    buffer.toString("ascii", 8, 12) === "WEBP"
  ) {
    return { mime: "image/webp", ext: "webp" };
  }
  return null;
}

function validateUploadedImage(file: UploadedImage | undefined): {
  image: SniffedImage;
  buffer: Buffer;
} {
  if (!file || !file.buffer || file.buffer.length === 0) {
    throw validationError({ image: "请选择一张餐食照片" });
  }
  if (file.buffer.length > MAX_IMAGE_BYTES) {
    throw new ApiError(413, "IMAGE_TOO_LARGE", "图片不能超过 10MB");
  }
  const image = sniffImage(file.buffer);
  if (!image) {
    throw validationError({ image: "仅支持 JPEG、PNG、WebP 图片" });
  }
  return { image, buffer: file.buffer };
}

function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  agent: "vision" | "report",
): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new AgentTimeoutError(agent)), timeoutMs);
  });
  return Promise.race([promise, timeout]).finally(() => {
    if (timer) {
      clearTimeout(timer);
    }
  }) as Promise<T>;
}

function storedCandidates(value: unknown): DraftCandidate[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.filter(
    (item): item is DraftCandidate =>
      typeof item === "object" &&
      item !== null &&
      typeof (item as { candidateId?: unknown }).candidateId === "string" &&
      typeof (item as { name?: unknown }).name === "string",
  );
}

function storedWarnings(value: unknown): string[] {
  if (!value || typeof value !== "object") {
    return [];
  }
  const meta = value as StoredDraftMeta;
  return Array.isArray(meta.warnings)
    ? meta.warnings.filter((item): item is string => typeof item === "string")
    : [];
}

type DraftRecord = {
  id: string;
  status: string;
  candidates: unknown;
  agent_meta: unknown;
  expires_at: Date;
  created_at: Date;
  error_code: string | null;
};

function toDraftDto(record: DraftRecord): DraftDto {
  const status = record.status as DraftStatus;
  const imageAvailable = status !== "confirmed" && status !== "discarded";
  return {
    id: record.id,
    status,
    imageUrl: imageAvailable ? `/api/meal-drafts/${record.id}/image` : null,
    expiresAt: record.expires_at.toISOString(),
    createdAt: record.created_at.toISOString(),
    candidates: storedCandidates(record.candidates),
    warnings: storedWarnings(record.agent_meta),
    errorCode: record.error_code,
  };
}

export async function createDraft(
  userId: string,
  file: UploadedImage | undefined,
  testSignal: string | undefined,
  deps: AppDependencies,
): Promise<DraftDto> {
  const { image, buffer } = validateUploadedImage(file);
  const now = deps.clock();
  const draftId = randomUUID();
  const imageObjectKey = `${userId}/${draftId}.${image.ext}`;
  const startedAt = Date.now();

  await deps.imageStore.put(imageObjectKey, buffer, image.mime);

  await prisma.food_recognition_drafts.create({
    data: {
      id: draftId,
      user_id: userId,
      image_object_key: imageObjectKey,
      model_name: deps.visionAgent.modelName,
      candidates: [],
      status: "processing",
      image_mime: image.mime,
      image_bytes: buffer.length,
      expires_at: new Date(now.getTime() + DRAFT_TTL_MS),
      agent_meta: {},
      updated_at: now,
    },
  });

  try {
    const rawOutput = await withTimeout(
      deps.visionAgent.recognize({
        image: buffer,
        mimeType: image.mime,
        filename: file?.originalname,
        testSignal,
      }),
      VISION_TIMEOUT_MS,
      "vision",
    );
    const parsed = visionOutputSchema.safeParse(rawOutput);
    if (!parsed.success) {
      throw new AgentFailureError("vision", "模型输出未通过结构校验");
    }
    const output = parsed.data;

    const matcher = await loadFoodMatcher();
    const candidates: DraftCandidate[] = output.items.map((item) => ({
      ...item,
      match: matcher(item),
    }));

    const updated = await prisma.food_recognition_drafts.update({
      where: { id: draftId },
      data: {
        status: "ready",
        candidates,
        model_version: deps.visionAgent.modelName,
        latency_ms: Date.now() - startedAt,
        error_code: null,
        agent_meta: {
          schemaVersion: output.schemaVersion,
          overallConfidence: output.overallConfidence,
          warnings: output.warnings,
        },
        updated_at: deps.clock(),
      },
    });

    return toDraftDto(updated);
  } catch (error) {
    const timeout = error instanceof AgentTimeoutError;
    const errorCode = timeout
      ? "VISION_TIMEOUT"
      : error instanceof AgentFailureError
        ? "VISION_FAILED"
        : "VISION_ERROR";

    await prisma.food_recognition_drafts
      .update({
        where: { id: draftId },
        data: {
          status: "failed",
          error_code: errorCode,
          latency_ms: Date.now() - startedAt,
          updated_at: deps.clock(),
        },
      })
      .catch(() => undefined);

    if (timeout) {
      throw new ApiError(
        504,
        "VISION_TIMEOUT",
        "图片识别超时，请重试",
        undefined,
        true,
      );
    }
    console.error("[meal-drafts] vision agent failed", {
      draftId,
      errorCode,
      message: error instanceof Error ? error.message : String(error),
    });
    throw new ApiError(
      502,
      "VISION_FAILED",
      "图片识别失败，请重试",
      undefined,
      true,
    );
  }
}

export async function getDraft(
  userId: string,
  draftId: string,
): Promise<DraftDto> {
  const draft = await prisma.food_recognition_drafts.findFirst({
    where: { id: draftId, user_id: userId },
  });
  if (!draft) {
    throw new ApiError(404, "DRAFT_NOT_FOUND", "草稿不存在");
  }
  return toDraftDto(draft);
}

export async function getDraftImage(
  userId: string,
  draftId: string,
  deps: AppDependencies,
): Promise<{ data: Buffer; contentType: string }> {
  const draft = await prisma.food_recognition_drafts.findFirst({
    where: { id: draftId, user_id: userId },
  });
  if (!draft || draft.status === "discarded") {
    throw new ApiError(404, "DRAFT_NOT_FOUND", "草稿不存在");
  }
  const stored = await deps.imageStore.get(draft.image_object_key);
  if (!stored) {
    throw new ApiError(404, "IMAGE_NOT_FOUND", "图片不存在或已清理");
  }
  return stored;
}

export async function discardDraft(
  userId: string,
  draftId: string,
  deps: AppDependencies,
): Promise<void> {
  const draft = await prisma.food_recognition_drafts.findFirst({
    where: { id: draftId, user_id: userId },
  });
  if (!draft) {
    throw new ApiError(404, "DRAFT_NOT_FOUND", "草稿不存在");
  }
  if (draft.status === "confirmed") {
    throw new ApiError(409, "DRAFT_ALREADY_CONFIRMED", "草稿已确认，不能丢弃");
  }
  if (draft.status !== "discarded") {
    await prisma.food_recognition_drafts.update({
      where: { id: draftId },
      data: { status: "discarded", updated_at: deps.clock() },
    });
  }
  await deps.imageStore.remove(draft.image_object_key).catch(() => undefined);
}

export type ConfirmDraftResult = {
  meal: MealDto;
  alreadyConfirmed: boolean;
};

type LockedDraftRow = {
  id: string;
};

async function findMealByDraftId(
  client: Pick<typeof prisma, "meal_logs">,
  draftId: string,
): Promise<MealDto | null> {
  const meal = await client.meal_logs.findUnique({
    where: { recognition_draft_id: draftId },
    include: { meal_items: { orderBy: [{ position: "asc" }, { id: "asc" }] } },
  });
  return meal ? toMealDto(meal) : null;
}

function validateConfirmCandidateIds(
  candidateIds: Set<string>,
  items: ConfirmDraftItem[],
): void {
  const missingCandidate: Record<string, string> = {};
  items.forEach((item, index) => {
    if (item.candidateId && !candidateIds.has(item.candidateId)) {
      missingCandidate[`items.${index}.candidateId`] = "候选不存在";
    }
  });
  if (Object.keys(missingCandidate).length > 0) {
    throw validationError(missingCandidate);
  }
}

async function loadConfirmFoods(
  client: Pick<typeof prisma, "foods">,
  items: ConfirmDraftItem[],
): Promise<{
  foodMap: Map<string, FoodReference>;
  foodGroups: Map<string, string | null>;
}> {
  const foodIds = [
    ...new Set(items.flatMap((item) => (item.foodId ? [item.foodId] : []))),
  ];
  const foods = foodIds.length
    ? await client.foods.findMany({ where: { id: { in: foodIds } } })
    : [];
  const foodMap = new Map<string, FoodReference>(
    foods.map((food) => [food.id, food]),
  );
  const foodGroups = new Map<string, string | null>(
    foods.map((food) => [food.id, food.food_group]),
  );

  const missingFoods: Record<string, string> = {};
  items.forEach((item, index) => {
    if (item.foodId && !foodMap.has(item.foodId)) {
      missingFoods[`items.${index}.foodId`] = "食物不存在";
    }
  });
  if (Object.keys(missingFoods).length > 0) {
    throw validationError(missingFoods);
  }

  return { foodMap, foodGroups };
}

/**
 * Confirms a draft in one transaction:
 *   lock draft row -> verify owner/status/expiry -> recompute nutrition from
 *   the food library (and ask the text Agent for items without a reference) ->
 *   insert meal + items -> mark confirmed.
 * Repeating a confirm for an already confirmed draft returns the same meal.
 *
 * Nutrition estimation is pre-resolved outside the transaction so a slow or
 * failing Agent never holds the draft row lock; the transaction re-checks
 * every condition under the lock and only resolves again in the rare case a
 * draft became ready between preflight and lock.
 */
export async function confirmDraft(
  userId: string,
  draftId: string,
  rawInput: unknown,
  deps: AppDependencies,
  testSignal?: string,
): Promise<ConfirmDraftResult> {
  const input = parseInput(confirmDraftSchema, rawInput);
  const schema = config.dbSchema;
  if (!SCHEMA_NAME_RE.test(schema)) {
    throw new Error(`DB_SCHEMA 不合法: ${schema}`);
  }

  let preResolvedItems: NormalizedMealItem[] | null = null;
  const preflightDraft = await prisma.food_recognition_drafts.findFirst({
    where: { id: draftId, user_id: userId },
  });
  if (
    preflightDraft &&
    preflightDraft.status === "ready" &&
    preflightDraft.expires_at.getTime() > deps.clock().getTime()
  ) {
    validateConfirmCandidateIds(
      new Set(
        storedCandidates(preflightDraft.candidates).map(
          (candidate) => candidate.candidateId,
        ),
      ),
      input.items,
    );
    const { foodMap } = await loadConfirmFoods(prisma, input.items);
    preResolvedItems = await resolveMealItems(
      input.items,
      foodMap,
      deps,
      testSignal,
    );
  }

  let result: ConfirmDraftResult & { imageObjectKey: string | null };
  try {
    result = await prisma.$transaction(async (transaction) => {
      // Row lock + ownership check in one statement; another user's draft
      // simply yields zero rows and therefore the same 404 as a missing one.
      const locked = await transaction.$queryRawUnsafe<LockedDraftRow[]>(
        `SELECT id FROM "${schema}".food_recognition_drafts
          WHERE id = $1::uuid AND user_id = $2::uuid
          FOR UPDATE`,
        draftId,
        userId,
      );
      if (locked.length === 0) {
        throw new ApiError(404, "DRAFT_NOT_FOUND", "草稿不存在");
      }

      const draft = await transaction.food_recognition_drafts.findUniqueOrThrow({
        where: { id: draftId },
      });

      if (draft.status === "confirmed") {
        const existing = await findMealByDraftId(transaction, draftId);
        if (!existing) {
          throw new ApiError(409, "DRAFT_NOT_AVAILABLE", "草稿状态异常，请重新拍照");
        }
        return {
          meal: existing,
          alreadyConfirmed: true,
          imageObjectKey: null,
        };
      }

      const now = deps.clock();
      if (draft.expires_at.getTime() <= now.getTime()) {
        throw new ApiError(410, "DRAFT_EXPIRED", "草稿已过期，请重新拍照");
      }
      if (draft.status === "processing") {
        throw new ApiError(409, "DRAFT_NOT_READY", "草稿还在识别中，请稍候");
      }
      if (draft.status === "failed" || draft.status === "discarded") {
        throw new ApiError(409, "DRAFT_NOT_AVAILABLE", "草稿已失效，请重新上传");
      }
      if (draft.status !== "ready") {
        throw new ApiError(409, "DRAFT_NOT_AVAILABLE", "草稿当前不可确认");
      }

      validateConfirmCandidateIds(
        new Set(
          storedCandidates(draft.candidates).map(
            (candidate) => candidate.candidateId,
          ),
        ),
        input.items,
      );

      const { foodMap, foodGroups } = await loadConfirmFoods(
        transaction,
        input.items,
      );
      const items =
        preResolvedItems ??
        (await resolveMealItems(input.items, foodMap, deps, testSignal));

      const meal = await transaction.meal_logs.create({
        data: {
          user_id: userId,
          recognition_draft_id: draftId,
          meal_type: input.mealType,
          eaten_at: new Date(input.eatenAt),
          source: "photo",
        },
      });

      await transaction.meal_items.createMany({
        data: items.map((item, index) => {
          const source = input.items[index]!;
          return {
            meal_id: meal.id,
            food_id: item.foodId,
            food_name: item.foodName,
            portion_grams: item.portionGrams,
            portion_note: item.portionNote,
            nutrition_source: item.nutritionSource,
            energy_kcal: item.energyKcal,
            protein_g: item.proteinG,
            carbs_g: item.carbsG,
            fat_g: item.fatG,
            position: index,
            food_group:
              (item.foodId ? foodGroups.get(item.foodId) : null) ??
              source.foodGroup ??
              null,
            cooking_style: source.cookingStyle ?? null,
            source_candidate_id: source.candidateId ?? null,
          };
        }),
      });

      await transaction.food_recognition_drafts.update({
        where: { id: draftId },
        data: {
          status: "confirmed",
          confirmed_at: now,
          error_code: null,
          updated_at: now,
        },
      });

      const saved = await transaction.meal_logs.findUniqueOrThrow({
        where: { id: meal.id },
        include: { meal_items: { orderBy: [{ position: "asc" }, { id: "asc" }] } },
      });

      return {
        meal: toMealDto(saved),
        alreadyConfirmed: false,
        imageObjectKey: draft.image_object_key,
      };
    }, { timeout: 20_000 });
  } catch (error) {
    // Last-resort idempotency: if a unique conflict somehow slips past the
    // lock, return the meal that already owns this draft.
    if ((error as { code?: string }).code === "P2002") {
      const existing = await findMealByDraftId(prisma, draftId);
      if (existing) {
        return { meal: existing, alreadyConfirmed: true };
      }
    }
    throw error;
  }

  if (result.imageObjectKey && !result.alreadyConfirmed) {
    await deps.imageStore.remove(result.imageObjectKey).catch((error) => {
      console.warn("[meal-drafts] image cleanup failed", {
        draftId,
        message: error instanceof Error ? error.message : String(error),
      });
    });
  }

  return { meal: result.meal, alreadyConfirmed: result.alreadyConfirmed };
}

// Exposed for tests/future service reuse without duplicating numeric parsing.
export { numericToNumber };
export { MAX_IMAGE_EDGE };
