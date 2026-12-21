<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from "vue";
import {
  ApiError,
  type MealType,
} from "../api/meals";
import {
  confirmMealDraft,
  uploadMealImage,
  type ConfirmDraftItemInput,
  type DraftCandidate,
  type MealDraft,
} from "../api/meal-drafts";
import {
  combineDateAndTime,
  nowTimeString,
  todayString,
} from "../utils/date";

const props = defineProps<{
  date: string;
}>();

const emit = defineEmits<{
  (event: "saved"): void;
}>();

const MEAL_TYPES: Array<{ value: MealType; label: string }> = [
  { value: "breakfast", label: "早餐" },
  { value: "lunch", label: "午餐" },
  { value: "dinner", label: "晚餐" },
  { value: "snack", label: "加餐" },
];

type CandidateEdit = {
  key: number;
  candidate: DraftCandidate;
  // Vue's v-model on <input type="number"> yields a number, an empty string,
  // or null depending on the browser, so normalize it when reading.
  grams: string | number | null;
  note: string;
};

type ErrorScope = "" | "upload" | "confirm";

function defaultMealType(date: string): MealType {
  if (date !== todayString()) {
    return "lunch";
  }
  const hour = new Date().getHours();
  if (hour < 10) {
    return "breakfast";
  }
  if (hour < 15) {
    return "lunch";
  }
  if (hour < 21) {
    return "dinner";
  }
  return "snack";
}

function defaultTime(date: string): string {
  return date === todayString() ? nowTimeString() : "12:00";
}

const fileInput = ref<HTMLInputElement | null>(null);
const selectedFile = ref<File | null>(null);
const previewUrl = ref("");
const mealType = ref<MealType>(defaultMealType(props.date));
const time = ref(defaultTime(props.date));
const draft = ref<MealDraft | null>(null);
const candidates = ref<CandidateEdit[]>([]);
const uploading = ref(false);
const confirming = ref(false);
const errorMessage = ref("");
const errorScope = ref<ErrorScope>("");
const fieldErrors = ref<Record<number, string>>({});

watch(
  () => props.date,
  (next) => {
    time.value = defaultTime(next);
    mealType.value = defaultMealType(next);
    fieldErrors.value = {};
    errorMessage.value = "";
    errorScope.value = "";
  },
);

function releasePreview(): void {
  if (previewUrl.value) {
    URL.revokeObjectURL(previewUrl.value);
    previewUrl.value = "";
  }
}

function clearDraft(): void {
  draft.value = null;
  candidates.value = [];
  fieldErrors.value = {};
  selectedFile.value = null;
  errorMessage.value = "";
  errorScope.value = "";
  releasePreview();
  if (fileInput.value) {
    fileInput.value.value = "";
  }
}

function onFileChange(event: Event): void {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0] ?? null;

  releasePreview();
  draft.value = null;
  candidates.value = [];
  fieldErrors.value = {};
  errorMessage.value = "";
  errorScope.value = "";
  selectedFile.value = file;
  if (file) {
    previewUrl.value = URL.createObjectURL(file);
  }
}

function matchSummary(candidate: DraftCandidate): string {
  const { match } = candidate;
  if (match.status === "matched" && match.foodName) {
    const kcal = match.nutritionPer100g?.kcal;
    return kcal === null || kcal === undefined
      ? `已匹配食物库：${match.foodName}（营养待估算）`
      : `已匹配食物库：${match.foodName}（约 ${Math.round(kcal)} 千卡/100g）`;
  }
  if (match.status === "ambiguous") {
    return "食物库有多个相近匹配，将按自定义食物保存，营养由文本 Agent 估算";
  }
  return "未匹配到食物库，将按自定义食物保存，营养由文本 Agent 估算";
}

function applyUploadError(error: unknown): void {
  if (!(error instanceof ApiError)) {
    errorMessage.value = "网络异常，请稍后重试";
    return;
  }
  if (error.status === 401) {
    errorMessage.value = "会话已失效，请刷新页面后重试。";
    return;
  }
  errorMessage.value = error.message || "识别失败，请重试";
}

async function recognize(): Promise<void> {
  if (uploading.value || confirming.value) {
    return;
  }

  const file = selectedFile.value;
  if (!file) {
    errorMessage.value = "请先选择一张餐食照片";
    errorScope.value = "upload";
    return;
  }

  uploading.value = true;
  errorMessage.value = "";
  errorScope.value = "";
  fieldErrors.value = {};
  draft.value = null;
  candidates.value = [];

  try {
    const result = await uploadMealImage(file);
    if (result.status !== "ready") {
      errorMessage.value =
        result.status === "failed"
          ? "照片识别失败，请重试"
          : "照片仍在识别中，请稍后再试";
      errorScope.value = "upload";
      return;
    }
    if (result.candidates.length === 0) {
      errorMessage.value = "没有识别到食物，请换一张清晰的照片重试";
      errorScope.value = "upload";
      return;
    }

    draft.value = result;
    candidates.value = result.candidates.map((candidate, index) => ({
      key: index + 1,
      candidate,
      grams: candidate.estimatedGrams ?? "",
      note: "",
    }));
  } catch (error) {
    applyUploadError(error);
    errorScope.value = "upload";
  } finally {
    uploading.value = false;
  }
}

function validateCandidates(): boolean {
  const errors: Record<number, string> = {};

  for (const item of candidates.value) {
    const gramsRaw = String(item.grams ?? "").trim();
    const note = item.note.trim();

    if (!gramsRaw && !note) {
      errors[item.key] = "克数和份量说明至少填写一项";
      continue;
    }

    if (gramsRaw) {
      const grams = Number(gramsRaw);
      if (!Number.isFinite(grams) || grams <= 0) {
        errors[item.key] = "克数必须大于 0";
        continue;
      }
      if (grams > 10000) {
        errors[item.key] = "克数不能超过 10000";
      }
    }
  }

  fieldErrors.value = errors;
  return Object.keys(errors).length === 0;
}

function toConfirmItem(item: CandidateEdit): ConfirmDraftItemInput {
  const gramsRaw = String(item.grams ?? "").trim();
  const note = item.note.trim();
  const payload: ConfirmDraftItemInput = {
    candidateId: item.candidate.candidateId,
    name: item.candidate.name,
  };

  // Only an explicit food-library match sends a foodId; everything else stays
  // a custom food and keeps its nutrition unknown.
  if (
    item.candidate.match.status === "matched" &&
    item.candidate.match.foodId
  ) {
    payload.foodId = item.candidate.match.foodId;
  }
  if (gramsRaw) {
    payload.portionGrams = Number(gramsRaw);
  }
  if (note) {
    payload.portionNote = note;
  }
  return payload;
}

function applyConfirmError(error: unknown): void {
  if (!(error instanceof ApiError)) {
    errorMessage.value = "网络异常，请稍后重试";
    return;
  }

  if (error.status === 401) {
    errorMessage.value = "会话已失效，请刷新页面后重试。";
    return;
  }

  const mapped: Record<number, string> = {};
  const topLevel: string[] = [];

  for (const [field, message] of Object.entries(error.fields)) {
    const match = /^items\.(\d+)\./.exec(field);
    const item = match ? candidates.value[Number(match[1])] : undefined;
    if (match && item) {
      mapped[item.key] = mapped[item.key]
        ? `${mapped[item.key]}；${message}`
        : message;
    } else {
      topLevel.push(message);
    }
  }

  fieldErrors.value = mapped;
  errorMessage.value =
    topLevel.length > 0
      ? Array.from(new Set(topLevel)).join("；")
      : error.message || "保存失败，请重试";
}

async function submitDraft(): Promise<void> {
  if (!draft.value || confirming.value || uploading.value) {
    return;
  }

  errorMessage.value = "";
  errorScope.value = "";

  if (!validateCandidates()) {
    errorMessage.value = "请检查候选份量后再保存";
    errorScope.value = "confirm";
    return;
  }

  confirming.value = true;
  try {
    await confirmMealDraft(draft.value.id, {
      mealType: mealType.value,
      eatenAt: combineDateAndTime(props.date, time.value || "12:00"),
      items: candidates.value.map(toConfirmItem),
    });
    const nextTime = defaultTime(props.date);
    const nextMealType = defaultMealType(props.date);
    clearDraft();
    time.value = nextTime;
    mealType.value = nextMealType;
    emit("saved");
  } catch (error) {
    applyConfirmError(error);
    errorScope.value = "confirm";
  } finally {
    confirming.value = false;
  }
}

onBeforeUnmount(releasePreview);
</script>

<template>
  <section class="card photo-card" aria-labelledby="photo-meal-title">
    <header class="card-head">
      <div>
        <h2 id="photo-meal-title">拍照记餐</h2>
        <p class="muted">上传餐盘照片，先识别为草稿；确认份量后才写入当天记录。</p>
      </div>
      <span class="pill">照片 → 草稿</span>
    </header>

    <form class="photo-form" novalidate @submit.prevent="recognize">
      <div class="row two">
        <label class="field">
          <span>照片餐别</span>
          <select v-model="mealType" :disabled="uploading || confirming">
            <option
              v-for="option in MEAL_TYPES"
              :key="option.value"
              :value="option.value"
            >
              {{ option.label }}
            </option>
          </select>
        </label>

        <label class="field">
          <span>拍照时间</span>
          <input
            v-model="time"
            type="time"
            required
            :disabled="uploading || confirming"
          />
        </label>
      </div>

      <label class="field photo-upload-field">
        <span>餐食照片</span>
        <input
          ref="fileInput"
          type="file"
          accept="image/jpeg,image/png,image/webp"
          :disabled="uploading || confirming"
          aria-describedby="photo-upload-hint"
          @change="onFileChange"
        />
      </label>
      <p id="photo-upload-hint" class="hint">
        支持 JPEG、PNG、WebP，最大 10MB。识别结果只是草稿，不会直接计入当天记录或报告。
      </p>

      <div v-if="previewUrl" class="photo-stage">
        <img :src="previewUrl" alt="餐食照片预览" class="photo-preview" />
      </div>

      <div class="form-actions">
        <span v-if="selectedFile" class="hint selected-file">
          {{ selectedFile.name }}
        </span>
        <span v-else class="hint">先选择一张餐食照片</span>
        <button
          type="submit"
          class="primary"
          :disabled="!selectedFile || uploading || confirming"
        >
          {{ uploading ? "识别中…" : draft ? "重新识别" : "识别照片" }}
        </button>
      </div>

      <div
        v-if="uploading"
        class="photo-progress"
        role="status"
        aria-live="polite"
      >
        <span class="skeleton short" aria-hidden="true"></span>
        <span class="hint">正在识别照片，请稍候…</span>
      </div>
    </form>

    <div v-if="candidates.length > 0" class="candidate-block">
      <div class="candidate-block-head">
        <h3>识别候选（{{ candidates.length }}）</h3>
        <p class="hint">
          营养值只来自食物库；未匹配或缺少克数的明细会保留未知。
        </p>
      </div>

      <ul v-if="draft && draft.warnings.length" class="photo-warnings">
        <li v-for="(warning, index) in draft.warnings" :key="index">
          {{ warning }}
        </li>
      </ul>

      <div class="candidate-list">
        <div
          v-for="(item, index) in candidates"
          :key="item.key"
          class="item-editor candidate-item"
        >
          <div class="item-head">
            <strong>{{ item.candidate.name }}</strong>
            <span class="hint">
              置信度 {{ Math.round(item.candidate.confidence * 100) }}%
            </span>
          </div>

          <p class="hint">{{ matchSummary(item.candidate) }}</p>

          <div class="row">
            <label class="field grow">
              <span>候选 {{ index + 1 }} 重量（克）</span>
              <input
                v-model="item.grams"
                type="number"
                inputmode="decimal"
                min="0"
                step="1"
                placeholder="例如 120"
                :disabled="uploading || confirming"
              />
            </label>

            <label class="field grow">
              <span>候选 {{ index + 1 }} 份量说明（可选）</span>
              <input
                v-model="item.note"
                maxlength="200"
                placeholder="例如：一小碗"
                :disabled="uploading || confirming"
              />
            </label>
          </div>

          <p v-if="item.candidate.notes" class="hint">
            {{ item.candidate.notes }}
          </p>
          <p v-if="fieldErrors[item.key]" class="field-error">
            {{ fieldErrors[item.key] }}
          </p>
        </div>
      </div>

      <div class="form-actions candidate-actions">
        <span class="hint">保存后由后端按食物库重算营养。</span>
        <button
          type="button"
          class="primary"
          :disabled="confirming || uploading"
          @click="submitDraft"
        >
          {{ confirming ? "保存中…" : "保存识别结果" }}
        </button>
      </div>
    </div>

    <p v-if="errorMessage" class="alert" role="alert">{{ errorMessage }}</p>
    <button
      v-if="errorScope === 'upload' && selectedFile && !uploading && !confirming"
      type="button"
      class="ghost photo-retry"
      @click="recognize"
    >
      重试识别
    </button>
  </section>
</template>
