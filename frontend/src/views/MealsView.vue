<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { RouterLink, useRoute, useRouter } from "vue-router";
import DateNavigator from "../components/DateNavigator.vue";
import MealList from "../components/MealList.vue";
import { getMeals, type Meal } from "../api/meals";
import { normalizeDateQuery } from "../utils/date";

const route = useRoute();
const router = useRouter();

// The selected day lives in ?date=YYYY-MM-DD so refresh and back/forward keep
// the same list, and "记一餐" carries it to /meals/new?date=...
const selectedDate = computed(() => normalizeDateQuery(route.query.date));

const meals = ref<Meal[]>([]);
const loading = ref(true);
const loadError = ref("");
let loadToken = 0;

async function loadMeals(): Promise<void> {
  const token = ++loadToken;
  const date = selectedDate.value;
  loading.value = true;
  loadError.value = "";

  try {
    const result = await getMeals(date);
    if (token !== loadToken) {
      return;
    }
    meals.value = result;
  } catch (error) {
    if (token !== loadToken) {
      return;
    }
    meals.value = [];
    loadError.value =
      error instanceof Error && error.message
        ? error.message
        : "当天饮食记录加载失败";
  } finally {
    if (token === loadToken) {
      loading.value = false;
    }
  }
}

function onDateChange(next: string): void {
  if (next === selectedDate.value) {
    return;
  }
  void router.push({ name: "meals", query: { date: next } });
}

watch(
  () => route.query.date,
  () => {
    void loadMeals();
  },
  { immediate: true },
);
</script>

<template>
  <div class="page meals-page">
    <header class="page-head">
      <div>
        <p class="page-eyebrow">饮食记录</p>
        <h2 class="page-title">按日期查看每一餐</h2>
        <p class="muted">
          {{ selectedDate }} 的完整列表。点击「记一餐」，录入日期会默认跟随当前所选日期，保存后回到这一天的列表。
        </p>
      </div>
      <div class="page-actions">
        <RouterLink
          class="ghost page-action"
          :to="{ name: 'meal-new', query: { date: selectedDate, mode: 'photo' } }"
        >
          拍照记餐
        </RouterLink>
        <RouterLink
          class="primary page-action"
          :to="{ name: 'meal-new', query: { date: selectedDate } }"
        >
          + 记一餐
        </RouterLink>
      </div>
    </header>

    <DateNavigator :date="selectedDate" @change="onDateChange" />

    <MealList
      :meals="meals"
      :loading="loading"
      :error="loadError"
      @retry="loadMeals"
    />
  </div>
</template>
