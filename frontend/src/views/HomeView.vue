<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { RouterLink } from "vue-router";
import MealCard from "../components/MealCard.vue";
import { getActivities, type Activity } from "../api/activities";
import { getMeals, type Meal } from "../api/meals";
import { activityEnergyKcal, round2 } from "../utils/activityEnergy";
import {
  formatDayLabel,
  formatNumber,
  relativeDayLabel,
  todayString,
} from "../utils/date";

type Footnote = {
  lead: string;
  rest: string;
};

const today = todayString();
const dayLabel = formatDayLabel(today);
const relativeLabel = relativeDayLabel(today);

const meals = ref<Meal[]>([]);
const activities = ref<Activity[]>([]);
const loading = ref(true);
const loadError = ref("");
let loadToken = 0;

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

  let activityMinutes = 0;
  let activityEnergySum = 0;
  let activityEnergyKnown = 0;
  for (const activity of activities.value) {
    activityMinutes += activity.durationMinutes;
    const kcal = activityEnergyKcal(activity);
    if (kcal !== null) {
      activityEnergySum += kcal;
      activityEnergyKnown += 1;
    }
  }

  return {
    meals: meals.value.length,
    items: itemCount,
    energy: knownEnergy > 0 ? Math.round(energy) : null,
    protein: knownProtein > 0 ? Math.round(protein * 10) / 10 : null,
    unknown,
    activityMinutes,
    activitySessions: activities.value.length,
    activityEnergyKcal:
      activityEnergyKnown > 0 ? round2(activityEnergySum) : null,
  };
});

function mealTime(meal: Meal): number {
  const timestamp = new Date(meal.eatenAt).getTime();
  return Number.isNaN(timestamp) ? 0 : timestamp;
}

// The API already returns meals oldest-first, but the home list sorts
// explicitly so the top-to-bottom order always follows eatenAt even if an
// older backend returns records in insertion order.
const todayMeals = computed<Meal[]>(() =>
  [...meals.value].sort((left, right) => {
    const byEatenAt = mealTime(left) - mealTime(right);
    if (byEatenAt !== 0) {
      return byEatenAt;
    }
    const byCreatedAt = left.createdAt.localeCompare(right.createdAt);
    if (byCreatedAt !== 0) {
      return byCreatedAt;
    }
    return left.id.localeCompare(right.id);
  }),
);

const itemsFootnote = computed<Footnote>(() => {
  if (summary.value.items === 0) {
    return { lead: "暂无明细", rest: "记一餐后统计" };
  }
  if (summary.value.unknown > 0) {
    return { lead: `未知 ${summary.value.unknown} 条`, rest: "未按 0 计" };
  }
  return { lead: "全部已知", rest: "营养数据完整" };
});

const energyFootnote = computed<Footnote>(() => {
  if (summary.value.energy === null) {
    return { lead: "暂无已知热量", rest: "未知不按 0 计" };
  }
  if (summary.value.unknown > 0) {
    return {
      lead: "仅已知部分",
      rest: `${summary.value.unknown} 条未计入`,
    };
  }
  return { lead: "全部明细已知", rest: "按食物快照合计" };
});

const proteinFootnote = computed<Footnote>(() => {
  if (summary.value.protein === null) {
    return { lead: "暂无已知蛋白", rest: "未知不按 0 计" };
  }
  return { lead: "已知部分合计", rest: "单位：克" };
});

async function loadToday(): Promise<void> {
  const token = ++loadToken;
  loading.value = true;
  loadError.value = "";

  const [mealsResult, activitiesResult] = await Promise.allSettled([
    getMeals(today),
    getActivities(today),
  ]);

  if (token !== loadToken) {
    return;
  }

  if (mealsResult.status === "fulfilled") {
    meals.value = mealsResult.value;
  } else {
    meals.value = [];
    loadError.value =
      mealsResult.reason instanceof Error && mealsResult.reason.message
        ? mealsResult.reason.message
        : "今日饮食记录加载失败";
  }

  if (activitiesResult.status === "fulfilled") {
    activities.value = activitiesResult.value;
  } else {
    activities.value = [];
    if (!loadError.value) {
      loadError.value =
        activitiesResult.reason instanceof Error &&
        activitiesResult.reason.message
          ? activitiesResult.reason.message
          : "今日运动记录加载失败";
    }
  }

  loading.value = false;
}

onMounted(() => {
  void loadToday();
});
</script>

<template>
  <div class="page home-page">
    <header class="page-head">
      <div>
        <p class="page-eyebrow">今日概览</p>
        <h2 class="page-title">
          今天 · {{ dayLabel }}
          <span v-if="relativeLabel" class="page-title-badge">{{
            relativeLabel
          }}</span>
        </h2>
        <p class="muted">
          按你的本地时区统计今日已记录的餐食与运动；没有营养数据的食物由文本 Agent 估算，历史遗留的未知明细保持未知、不按 0 估算；运动消耗按 MET 与默认体重 60kg 估算，仅作参考。
        </p>
      </div>
    </header>

    <div v-if="loading" class="card center-card" aria-busy="true">
      <p class="muted">正在加载今日摘要…</p>
    </div>

    <div v-else-if="loadError" class="card center-card">
      <p class="empty-emoji" aria-hidden="true">🔌</p>
      <p class="empty-title">今日摘要加载失败</p>
      <p class="muted">{{ loadError }}</p>
      <button type="button" class="primary" @click="loadToday">重试</button>
    </div>

    <template v-else>
      <section class="stats-grid" aria-label="今日汇总">
        <article class="card stat-card stat-card--activity">
          <div class="stat-head">
            <div class="stat-copy">
              <span class="stat-label">运动时长</span>
              <div class="stat-value">
                {{ summary.activityMinutes
                }}<span class="stat-unit">分钟</span>
              </div>
            </div>
            <div class="stat-icon stat-icon--activity" aria-hidden="true">
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="1.8"
                stroke-linecap="round"
                stroke-linejoin="round"
              >
                <circle cx="12" cy="13" r="8" />
                <path d="M12 9v4l2.6 1.6" />
                <path d="M9 2h6" />
              </svg>
            </div>
          </div>
          <p class="stat-foot">
            <strong>{{ summary.activitySessions }} 次运动</strong>
            <span v-if="summary.activityEnergyKcal !== null">
              估算消耗约 {{ formatNumber(summary.activityEnergyKcal) }} 千卡（MET，仅参考）
            </span>
            <span v-else>消耗按 MET 估算（默认 60kg）</span>
          </p>
        </article>

        <article class="card stat-card">
          <div class="stat-head">
            <div class="stat-copy">
              <span class="stat-label">餐次</span>
              <div class="stat-value">{{ summary.meals }}</div>
            </div>
            <div class="stat-icon stat-icon--meals" aria-hidden="true">
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="1.8"
                stroke-linecap="round"
                stroke-linejoin="round"
              >
                <path d="M6 3v5a2 2 0 0 0 4 0V3" />
                <path d="M8 3v18" />
                <path
                  d="M16 3c-1.4 1.8-2 3.8-2 5.8 0 1.3.8 2.2 2 2.2s2-.9 2-2.2C18 6.8 17.4 4.8 16 3Z"
                />
                <path d="M16 11v10" />
              </svg>
            </div>
          </div>
          <p class="stat-foot">
            <strong>本地日统计</strong>
            <span>按会话时区</span>
          </p>
        </article>

        <article class="card stat-card">
          <div class="stat-head">
            <div class="stat-copy">
              <span class="stat-label">明细数</span>
              <div class="stat-value">{{ summary.items }}</div>
            </div>
            <div class="stat-icon stat-icon--items" aria-hidden="true">
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="1.8"
                stroke-linecap="round"
                stroke-linejoin="round"
              >
                <rect x="5" y="4" width="14" height="17" rx="2.5" />
                <path d="M9 9h6M9 13h6M9 17h4" />
              </svg>
            </div>
          </div>
          <p class="stat-foot">
            <strong>{{ itemsFootnote.lead }}</strong>
            <span>{{ itemsFootnote.rest }}</span>
          </p>
        </article>

        <article class="card stat-card">
          <div class="stat-head">
            <div class="stat-copy">
              <span class="stat-label">已知热量</span>
              <div class="stat-value">
                <template v-if="summary.energy !== null">
                  {{ summary.energy }}<span class="stat-unit">kcal</span>
                </template>
                <template v-else>—</template>
              </div>
            </div>
            <div class="stat-icon stat-icon--energy" aria-hidden="true">
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="1.8"
                stroke-linecap="round"
                stroke-linejoin="round"
              >
                <path
                  d="M12 3c1 3.2 5 4.8 5 9.2A5 5 0 0 1 7 12.2c0-1.6.6-2.9 1.5-3.9.2 1.5 1 2.3 1.7 2.3 0-2.6.6-5 1.8-7.6Z"
                />
              </svg>
            </div>
          </div>
          <p class="stat-foot">
            <strong>{{ energyFootnote.lead }}</strong>
            <span>{{ energyFootnote.rest }}</span>
          </p>
        </article>

        <article class="card stat-card">
          <div class="stat-head">
            <div class="stat-copy">
              <span class="stat-label">蛋白质</span>
              <div class="stat-value">
                <template v-if="summary.protein !== null">
                  {{ summary.protein }}<span class="stat-unit">g</span>
                </template>
                <template v-else>—</template>
              </div>
            </div>
            <div class="stat-icon stat-icon--protein" aria-hidden="true">
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="1.8"
                stroke-linecap="round"
                stroke-linejoin="round"
              >
                <path d="M6.5 8v8M3.5 10v4M17.5 8v8M20.5 10v4M6.5 12h11" />
              </svg>
            </div>
          </div>
          <p class="stat-foot">
            <strong>{{ proteinFootnote.lead }}</strong>
            <span>{{ proteinFootnote.rest }}</span>
          </p>
        </article>
      </section>

      <p v-if="summary.unknown > 0" class="unknown-note" role="note">
        有 {{ summary.unknown }} 条明细没有可用的营养数据，未计入热量汇总。
      </p>

      <div class="home-grid">
        <section class="home-recent today-meals" aria-labelledby="today-meals-title">
          <div class="section-head">
            <h2 id="today-meals-title">今日餐饮</h2>
            <RouterLink
              class="link"
              :to="{ name: 'meals', query: { date: today } }"
            >
              查看今日饮食 →
            </RouterLink>
          </div>

          <div v-if="todayMeals.length > 0" class="card today-meals-card">
            <div
              class="today-meals-scroll"
              role="region"
              aria-label="今日餐饮列表，按用餐时间从早到晚排列"
              tabindex="0"
            >
              <MealCard
                v-for="meal in todayMeals"
                :key="meal.id"
                :meal="meal"
              />
            </div>
            <footer class="home-recent-foot">
              <span class="home-recent-foot-count">
                今日共 {{ summary.meals }} 餐 · {{ summary.items }} 条明细
              </span>
              <span class="home-recent-foot-note">
                按用餐时间从早到晚 · 可上下滚动查看
              </span>
            </footer>
          </div>

          <div v-else class="card empty-state">
            <p class="empty-emoji" aria-hidden="true">🥗</p>
            <p class="empty-title">今天还没有记录</p>
            <p class="muted">
              记下第一餐后，今天的每一餐会按用餐时间显示在这里；完整列表在「饮食」页。
            </p>
            <RouterLink
              class="primary"
              :to="{ name: 'meal-new', query: { date: today } }"
            >
              记一餐
            </RouterLink>
          </div>
        </section>

        <section class="home-quick" aria-labelledby="quick-entry-title">
          <div class="section-head">
            <h2 id="quick-entry-title">快捷入口</h2>
          </div>

          <div class="quick-grid">
            <RouterLink
              class="quick-card quick-card--primary"
              :to="{ name: 'meal-new', query: { date: today } }"
            >
              <span class="quick-icon" aria-hidden="true">🍚</span>
              <strong>记一餐</strong>
              <span class="quick-desc">手动填写或拍照识别</span>
            </RouterLink>

            <RouterLink
              class="quick-card quick-card--photo"
              :to="{ name: 'meal-new', query: { date: today, mode: 'photo' } }"
            >
              <span class="quick-icon" aria-hidden="true">📷</span>
              <strong>拍照记餐</strong>
              <span class="quick-desc">先识别草稿，确认后入账</span>
            </RouterLink>

            <RouterLink
              class="quick-card quick-card--move"
              :to="{ name: 'activities', query: { date: today, new: '1' } }"
            >
              <span class="quick-icon" aria-hidden="true">🏃</span>
              <strong>记运动</strong>
              <span class="quick-desc">打开运动表单，只记时长</span>
            </RouterLink>

            <RouterLink
              class="quick-card quick-card--meals"
              :to="{ name: 'meals', query: { date: today } }"
            >
              <span class="quick-icon" aria-hidden="true">📋</span>
              <strong>饮食记录</strong>
              <span class="quick-desc">按日期查看每一餐</span>
            </RouterLink>

            <RouterLink
              class="quick-card quick-card--activity"
              :to="{ name: 'activities', query: { date: today } }"
            >
              <span class="quick-icon" aria-hidden="true">⏱️</span>
              <strong>运动记录</strong>
              <span class="quick-desc">查看当天运动与时长</span>
            </RouterLink>

            <RouterLink
              class="quick-card quick-card--report"
              :to="{ name: 'reports', query: { period: 'week', anchor: today } }"
            >
              <span class="quick-icon" aria-hidden="true">📊</span>
              <strong>报告</strong>
              <span class="quick-desc">周报与月报的联合解读</span>
            </RouterLink>
          </div>
        </section>
      </div>
    </template>
  </div>
</template>
