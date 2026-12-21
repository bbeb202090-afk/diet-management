<script setup lang="ts">
import { computed, ref, watch } from "vue";
import {
  ACTIVITY_OPTIONS,
  INTENSITY_OPTIONS,
  createActivity,
  type ActivityIntensity,
  type ActivityType,
} from "../api/activities";
import { ApiError } from "../api/meals";
import {
  combineDateAndTime,
  formatDayLabel,
  nowTimeString,
  todayString,
} from "../utils/date";

const props = withDefaults(
  defineProps<{
    date: string;
    /** Hides the duplicate card header when the form is placed in a drawer. */
    compact?: boolean;
  }>(),
  { compact: false },
);

const emit = defineEmits<{
  (event: "saved"): void;
}>();

function defaultTime(date: string): string {
  return date === todayString() ? nowTimeString() : "12:00";
}

const activityType = ref<ActivityType>("brisk_walking");
// Vue's v-model on <input type="number"> yields a number, an empty string, or
// null depending on the browser, so keep the raw value and normalize it.
const duration = ref<string | number | null>("");
const time = ref(defaultTime(props.date));
const intensity = ref<"" | ActivityIntensity>("");
const submitting = ref(false);
const errorMessage = ref("");
const durationError = ref("");

const activityLabel = computed(
  () =>
    ACTIVITY_OPTIONS.find((option) => option.value === activityType.value)
      ?.label ?? "运动",
);

watch(
  () => props.date,
  (next) => {
    time.value = defaultTime(next);
    durationError.value = "";
    errorMessage.value = "";
  },
);

function validateDuration(): boolean {
  const raw = String(duration.value ?? "").trim();
  if (!raw) {
    durationError.value = "请填写运动时长";
    return false;
  }
  const minutes = Number(raw);
  if (!Number.isFinite(minutes)) {
    durationError.value = "运动时长必须是数字";
    return false;
  }
  if (!Number.isInteger(minutes)) {
    durationError.value = "运动时长必须是整数分钟";
    return false;
  }
  if (minutes < 1) {
    durationError.value = "运动时长至少 1 分钟";
    return false;
  }
  if (minutes > 1440) {
    durationError.value = "运动时长不能超过 1440 分钟";
    return false;
  }
  durationError.value = "";
  return true;
}

function applyServerError(error: unknown): void {
  if (!(error instanceof ApiError)) {
    errorMessage.value = "网络异常，请稍后重试";
    return;
  }
  if (error.status === 401) {
    errorMessage.value = "会话已失效，请刷新页面后重试。";
    return;
  }
  if (error.fields.durationMinutes) {
    durationError.value = error.fields.durationMinutes;
  }
  const otherMessages = Object.entries(error.fields)
    .filter(([field]) => field !== "durationMinutes")
    .map(([, message]) => message);
  errorMessage.value =
    otherMessages.length > 0
      ? Array.from(new Set(otherMessages)).join("；")
      : error.fields.durationMinutes
        ? "请检查运动时长后再保存"
        : error.message || "保存失败，请重试";
}

async function submit(): Promise<void> {
  if (submitting.value) {
    return;
  }

  errorMessage.value = "";
  if (!validateDuration()) {
    errorMessage.value = "请检查运动时长后再保存";
    return;
  }

  submitting.value = true;
  try {
    const payload = {
      activityType: activityType.value,
      startedAt: combineDateAndTime(props.date, time.value || "12:00"),
      durationMinutes: Number(String(duration.value ?? "").trim()),
      ...(intensity.value ? { intensity: intensity.value } : {}),
    };
    await createActivity(payload);
    duration.value = "";
    intensity.value = "";
    time.value = defaultTime(props.date);
    durationError.value = "";
    errorMessage.value = "";
    emit("saved");
  } catch (error) {
    applyServerError(error);
  } finally {
    submitting.value = false;
  }
}
</script>

<template>
  <section
    id="activity-form"
    class="card form-card activity-form-card"
    aria-labelledby="activity-form-title"
  >
    <header v-if="!props.compact" class="card-head">
      <div>
        <h2 id="activity-form-title">记运动</h2>
        <p class="muted">{{ formatDayLabel(props.date) }} · {{ activityLabel }}</p>
      </div>
      <span class="pill activity-pill">{{ activityLabel }}</span>
    </header>

    <form novalidate @submit.prevent="submit">
      <div class="row two">
        <label class="field">
          <span>运动项目</span>
          <select v-model="activityType" :disabled="submitting">
            <option
              v-for="option in ACTIVITY_OPTIONS"
              :key="option.value"
              :value="option.value"
            >
              {{ option.label }}
            </option>
          </select>
        </label>

        <label class="field">
          <span>运动时间</span>
          <input v-model="time" type="time" required :disabled="submitting" />
        </label>
      </div>

      <div class="row two activity-fields">
        <label class="field">
          <span>运动时长（分钟）</span>
          <input
            v-model="duration"
            type="number"
            inputmode="numeric"
            min="1"
            max="1440"
            step="1"
            placeholder="例如 30"
            :disabled="submitting"
          />
        </label>

        <label class="field">
          <span>强度（可选）</span>
          <select v-model="intensity" :disabled="submitting">
            <option value="">不指定</option>
            <option
              v-for="option in INTENSITY_OPTIONS"
              :key="option.value"
              :value="option.value"
            >
              {{ option.label }}
            </option>
          </select>
        </label>
      </div>

      <p class="hint">
        运动消耗会按运动项目、强度与时长用 MET 估算（默认体重 60kg），仅作参考，不代表实测消耗；强度不指定时按基础 MET 估算。
      </p>
      <p v-if="durationError" class="field-error">{{ durationError }}</p>
      <p v-if="errorMessage" class="alert" role="alert">{{ errorMessage }}</p>

      <div class="form-actions">
        <span class="hint">按开始时间归入所选本地日</span>
        <button type="submit" class="primary" :disabled="submitting">
          {{ submitting ? "保存中…" : "保存运动" }}
        </button>
      </div>
    </form>
  </section>
</template>
