<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { RouterLink, useRoute, useRouter } from "vue-router";
import MealForm from "../components/MealForm.vue";
import { ApiError, getMeal, type Meal } from "../api/meals";
import { useAppSession } from "../state/session";
import { showToast } from "../state/toast";
import { formatDayLabel, toDateString } from "../utils/date";

const route = useRoute();
const router = useRouter();
const { foods } = useAppSession();

const meal = ref<Meal | null>(null);
const loading = ref(true);
const loadError = ref("");
const notFound = ref(false);
let loadToken = 0;

const mealId = computed(() => String(route.params.id ?? ""));
const mealDate = computed(() => {
  if (!meal.value) {
    return null;
  }
  const parsed = new Date(meal.value.eatenAt);
  if (Number.isNaN(parsed.getTime())) {
    return null;
  }
  return toDateString(parsed);
});
const dayLabel = computed(() =>
  mealDate.value ? formatDayLabel(mealDate.value) : "",
);

const backLink = computed(() =>
  mealDate.value
    ? { name: "meals", query: { date: mealDate.value } }
    : { name: "meals" },
);

function describeError(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message) {
    return error.message;
  }
  return fallback;
}

async function loadMeal(): Promise<void> {
  const token = ++loadToken;
  loading.value = true;
  loadError.value = "";
  notFound.value = false;
  meal.value = null;

  try {
    const result = await getMeal(mealId.value);
    if (token !== loadToken) {
      return;
    }
    meal.value = result;
  } catch (error) {
    if (token !== loadToken) {
      return;
    }
    if (error instanceof ApiError) {
      if (error.code === "MEAL_NOT_FOUND" || error.status === 422) {
        notFound.value = true;
        loadError.value = "餐食不存在";
        return;
      }
      // An older backend deployment answers GET /api/meals/:id with the
      // generic NOT_FOUND "接口不存在" instead of MEAL_NOT_FOUND. Do not
      // misreport that as a deleted meal.
      if (error.status === 404 && error.code === "NOT_FOUND") {
        loadError.value =
          "当前后端服务尚未更新，暂时无法加载餐食。请确认 Railway 已部署最新后端后重试。";
        return;
      }
    }
    loadError.value = describeError(error, "餐食加载失败，请重试");
  } finally {
    if (token === loadToken) {
      loading.value = false;
    }
  }
}

function onSaved(): void {
  const date = mealDate.value ?? toDateString(new Date());
  showToast("这一餐已更新");
  void router.push({ name: "meals", query: { date } });
}

watch(
  mealId,
  () => {
    void loadMeal();
  },
  { immediate: true },
);
</script>

<template>
  <div class="page meal-new-page meal-edit-page">
    <div class="page-topbar">
      <RouterLink class="back-link" :to="backLink">
        ← 返回饮食记录
      </RouterLink>
    </div>

    <header class="page-head">
      <div>
        <p class="page-eyebrow">修改餐食</p>
        <h2 class="page-title">
          {{ mealDate ? `${dayLabel} 的这一餐` : "修改餐食" }}
        </h2>
        <p class="muted">
          修改餐次、时间、食物或份量后，会按最新内容重新保存营养快照；没有营养数据的食物由文本 Agent 分析每 100 克营养，再由后端按份量换算。保存后返回当天的饮食记录。
        </p>
      </div>
    </header>

    <div v-if="loading" class="card center-card" aria-busy="true">
      <p class="muted">正在加载餐食…</p>
    </div>

    <div v-else-if="loadError" class="card center-card">
      <p class="empty-emoji" aria-hidden="true">{{ notFound ? "🍽️" : "⚠️" }}</p>
      <p class="empty-title">{{ notFound ? "餐食不存在" : "餐食加载失败" }}</p>
      <p class="muted">
        {{
          notFound
            ? "这条餐食可能已被删除，或不属于当前会话。"
            : loadError
        }}
      </p>
      <button v-if="!notFound" type="button" class="ghost" @click="loadMeal">
        重试
      </button>
      <RouterLink class="ghost" :to="backLink">返回饮食记录</RouterLink>
    </div>

    <MealForm
      v-else-if="meal && mealDate"
      :date="mealDate"
      :foods="foods"
      :meal="meal"
      @saved="onSaved"
    />
  </div>
</template>
