<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import MealForm from "./components/MealForm.vue";
import MealList from "./components/MealList.vue";
import {
  ensureSession,
  getFoods,
  getMeals,
  type Food,
  type Meal,
  type SessionUser,
} from "./api/meals";
import {
  addDays,
  browserTimeZone,
  formatDayLabel,
  relativeDayLabel,
  todayString,
} from "./utils/date";

const user = ref<SessionUser | null>(null);
const foods = ref<Food[]>([]);
const meals = ref<Meal[]>([]);
const selectedDate = ref(todayString());
const loading = ref(true);
const listLoading = ref(false);
const listError = ref("");
const bootError = ref("");
const savedNotice = ref("");

let loadToken = 0;
let noticeTimer: number | undefined;

const dayLabel = computed(() => formatDayLabel(selectedDate.value));
const relativeLabel = computed(() => relativeDayLabel(selectedDate.value));

const summary = computed(() => {
  let energy = 0;
  let protein = 0;
  let knownEnergy = 0;
  let knownProtein = 0;
  let unknown = 0;
  let itemCount = 0;

  for (const meal of meals.value) {
    for (const item of meal.items) {
      itemCount += 1;
      if (item.energyKcal === null) {
        unknown += 1;
      } else {
        energy += item.energyKcal;
        knownEnergy += 1;
      }
      if (item.proteinG !== null) {
        protein += item.proteinG;
        knownProtein += 1;
      }
    }
  }

  return {
    meals: meals.value.length,
    items: itemCount,
    energy: knownEnergy > 0 ? Math.round(energy) : null,
    protein: knownProtein > 0 ? Math.round(protein * 10) / 10 : null,
    unknown,
  };
});

async function loadMeals(): Promise<void> {
  const token = ++loadToken;
  listLoading.value = true;
  listError.value = "";

  try {
    const result = await getMeals(selectedDate.value);
    if (token === loadToken) {
      meals.value = result;
    }
  } catch (error) {
    if (token === loadToken) {
      meals.value = [];
      listError.value =
        error instanceof Error ? error.message : "当天记录加载失败";
    }
  } finally {
    if (token === loadToken) {
      listLoading.value = false;
    }
  }
}

async function bootstrap(): Promise<void> {
  loading.value = true;
  bootError.value = "";

  try {
    const session = await ensureSession(browserTimeZone());
    user.value = session.user;
    foods.value = await getFoods();
  } catch (error) {
    bootError.value =
      error instanceof Error ? error.message : "无法连接后端，请稍后重试";
    loading.value = false;
    return;
  }

  loading.value = false;
  await loadMeals();
}

function shiftDate(days: number): void {
  selectedDate.value = addDays(selectedDate.value, days);
  void loadMeals();
}

function goToday(): void {
  if (selectedDate.value === todayString()) {
    return;
  }
  selectedDate.value = todayString();
  void loadMeals();
}

function onDateInput(event: Event): void {
  const value = (event.target as HTMLInputElement).value;
  if (!value || value === selectedDate.value) {
    return;
  }
  selectedDate.value = value;
  void loadMeals();
}

function onSaved(): void {
  savedNotice.value = "这一餐已保存";
  if (noticeTimer !== undefined) {
    window.clearTimeout(noticeTimer);
  }
  noticeTimer = window.setTimeout(() => {
    savedNotice.value = "";
  }, 2600);
  void loadMeals();
}

onMounted(bootstrap);
</script>

<template>
  <div class="app-shell">
    <header class="topbar">
      <div class="brand">
        <span class="brand-mark" aria-hidden="true">🍚</span>
        <div>
          <h1>饮食记录</h1>
          <p>估填份量，按日回看</p>
        </div>
      </div>
      <span v-if="user" class="tag">{{ user.timeZone }}</span>
    </header>

    <main>
      <div v-if="loading" class="card center-card" aria-busy="true">
        <p class="muted">正在准备会话…</p>
      </div>

      <div v-else-if="bootError" class="card center-card">
        <p class="empty-emoji">🔌</p>
        <p class="empty-title">连接失败</p>
        <p class="muted">{{ bootError }}</p>
        <button type="button" class="primary" @click="bootstrap">重试</button>
      </div>

      <template v-else>
        <section class="card date-card" aria-label="按日期查看">
          <button
            type="button"
            class="date-arrow"
            aria-label="前一天"
            @click="shiftDate(-1)"
          >
            ‹
          </button>

          <div class="date-center">
            <input
              class="date-input"
              type="date"
              :value="selectedDate"
              aria-label="选择日期"
              @change="onDateInput"
            />
            <span class="date-label">
              {{ dayLabel }}
              <em v-if="relativeLabel">{{ relativeLabel }}</em>
            </span>
          </div>

          <button
            type="button"
            class="date-arrow"
            aria-label="后一天"
            @click="shiftDate(1)"
          >
            ›
          </button>
        </section>

        <div class="today-row">
          <button
            type="button"
            class="ghost small"
            :disabled="selectedDate === todayString()"
            @click="goToday"
          >
            回到今天
          </button>
        </div>

        <section class="summary" aria-label="当天汇总">
          <div class="metric">
            <span class="metric-value">{{ summary.meals }}</span>
            <span class="metric-label">餐次</span>
          </div>
          <div class="metric">
            <span class="metric-value">{{ summary.items }}</span>
            <span class="metric-label">条明细</span>
          </div>
          <div class="metric">
            <span class="metric-value">{{ summary.energy ?? "—" }}</span>
            <span class="metric-label">千卡（已知）</span>
          </div>
          <div class="metric">
            <span class="metric-value">{{ summary.protein ?? "—" }}</span>
            <span class="metric-label">克蛋白质</span>
          </div>
        </section>

        <p v-if="summary.unknown > 0" class="unknown-note">
          有 {{ summary.unknown }} 条明细没有可用的营养数据，未计入热量汇总。
        </p>

        <MealList
          :meals="meals"
          :loading="listLoading"
          :error="listError"
          @retry="loadMeals"
        />

        <MealForm
          :date="selectedDate"
          :foods="foods"
          @saved="onSaved"
        />
      </template>
    </main>

    <footer class="footer">
      营养未知的食物不会被估算。照片识别和运动记录将在后续版本接入。
    </footer>

    <div v-if="savedNotice" class="toast" role="status" aria-live="polite">
      {{ savedNotice }}
    </div>
  </div>
</template>
