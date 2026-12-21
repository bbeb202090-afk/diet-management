<script setup lang="ts">
import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  ref,
  watch,
} from "vue";
import { useRoute, useRouter } from "vue-router";
import ActivityForm from "../components/ActivityForm.vue";
import ActivityList from "../components/ActivityList.vue";
import DateNavigator from "../components/DateNavigator.vue";
import { getActivities, type Activity } from "../api/activities";
import { showToast } from "../state/toast";
import { activityEnergyKcal, round2 } from "../utils/activityEnergy";
import {
  formatDayLabel,
  formatNumber,
  normalizeDateQuery,
} from "../utils/date";

const route = useRoute();
const router = useRouter();

const selectedDate = computed(() => normalizeDateQuery(route.query.date));
const dayLabel = computed(() => formatDayLabel(selectedDate.value));

const activities = ref<Activity[]>([]);
const loading = ref(true);
const loadError = ref("");
const showForm = ref(false);
const drawerBody = ref<HTMLElement | null>(null);
let loadToken = 0;

const totals = computed(() => {
  let minutes = 0;
  let energySum = 0;
  let energyKnown = 0;
  for (const activity of activities.value) {
    minutes += activity.durationMinutes;
    const kcal = activityEnergyKcal(activity);
    if (kcal !== null) {
      energySum += kcal;
      energyKnown += 1;
    }
  }
  return {
    minutes,
    sessions: activities.value.length,
    energyKcal: energyKnown > 0 ? round2(energySum) : null,
  };
});

// Group the day's activities by name so the summary card can show how the
// total minutes break down across activities.
const breakdown = computed(() => {
  const byName = new Map<string, number>();
  for (const activity of activities.value) {
    byName.set(
      activity.activityName,
      (byName.get(activity.activityName) ?? 0) + activity.durationMinutes,
    );
  }
  const total = totals.value.minutes;
  return [...byName.entries()]
    .map(([name, minutes]) => ({
      name,
      minutes,
      percent:
        total > 0 ? Math.max(1, Math.round((minutes / total) * 100)) : 0,
    }))
    .sort((a, b) => b.minutes - a.minutes);
});

async function loadActivities(): Promise<void> {
  const token = ++loadToken;
  const date = selectedDate.value;
  loading.value = true;
  loadError.value = "";

  try {
    const result = await getActivities(date);
    if (token !== loadToken) {
      return;
    }
    activities.value = result;
  } catch (error) {
    if (token !== loadToken) {
      return;
    }
    activities.value = [];
    loadError.value =
      error instanceof Error && error.message
        ? error.message
        : "当天运动记录加载失败";
  } finally {
    if (token === loadToken) {
      loading.value = false;
    }
  }
}

watch(
  () => route.query.date,
  () => {
    void loadActivities();
  },
  { immediate: true },
);

function onDateChange(next: string): void {
  if (next === selectedDate.value) {
    return;
  }
  void router.push({ name: "activities", query: { date: next } });
}

function dropNewQuery(): void {
  if (route.query.new === "1") {
    void router.replace({ name: "activities", query: { date: selectedDate.value } });
  }
}

async function openForm(): Promise<void> {
  showForm.value = true;
  await nextTick();
  drawerBody.value?.querySelector<HTMLElement>("select, input")?.focus();
}

function closeForm(): void {
  showForm.value = false;
  dropNewQuery();
}

function onSaved(): void {
  showForm.value = false;
  showToast("这次运动已保存");
  dropNewQuery();
  void loadActivities();
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key === "Escape" && showForm.value) {
    closeForm();
  }
}

watch(showForm, (open) => {
  document.body.style.overflow = open ? "hidden" : "";
});

onMounted(() => {
  window.addEventListener("keydown", onKeydown);
  if (route.query.new === "1") {
    void openForm();
  }
});

onBeforeUnmount(() => {
  window.removeEventListener("keydown", onKeydown);
  document.body.style.overflow = "";
});
</script>

<template>
  <div class="page activities-page">
    <header class="page-head">
      <div>
        <p class="page-eyebrow">运动记录</p>
        <h2 class="page-title">按日期查看运动</h2>
        <p class="muted">
          运动消耗按活动类型、强度与时长用 MET 估算（默认体重 60kg），仅作参考；也可以只记录活动与时长。
        </p>
      </div>
      <div class="page-actions">
        <button type="button" class="primary page-action" @click="openForm">
          + 记运动
        </button>
      </div>
    </header>

    <DateNavigator :date="selectedDate" @change="onDateChange" />

    <div class="activities-board">
      <section class="activity-summary" aria-label="当天运动汇总">
        <article class="card stat-card stat-card--activity">
          <div class="stat-head">
            <div class="stat-copy">
              <span class="stat-label">当天运动时长</span>
              <div class="stat-value">
                {{ totals.minutes }}<span class="stat-unit">分钟</span>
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
            <strong>{{ totals.sessions }} 次运动</strong>
            <span v-if="totals.energyKcal !== null">
              估算消耗约 {{ formatNumber(totals.energyKcal) }} 千卡（MET，仅参考）
            </span>
            <span v-else>消耗按 MET 估算（默认 60kg）</span>
          </p>

          <div
            v-if="!loading && !loadError && breakdown.length > 1"
            class="activity-breakdown"
          >
            <p class="breakdown-caption">各项目时长占比</p>
            <ul class="breakdown-list">
              <li
                v-for="row in breakdown"
                :key="row.name"
                class="breakdown-row"
              >
                <div class="breakdown-top">
                  <span class="breakdown-name">{{ row.name }}</span>
                  <span class="breakdown-min">
                    {{ row.minutes }} 分钟 · {{ row.percent }}%
                  </span>
                </div>
                <div class="breakdown-track" aria-hidden="true">
                  <span
                    class="breakdown-fill"
                    :style="{ width: `${row.percent}%` }"
                  ></span>
                </div>
              </li>
            </ul>
          </div>

          <div
            v-else-if="!loading && !loadError && activities.length === 0"
            class="activity-summary-empty"
          >
            <p>记录运动后，这里会展示各项目时长占比。</p>
          </div>
        </article>
      </section>

      <ActivityList
        :activities="activities"
        :loading="loading"
        :error="loadError"
        @retry="loadActivities"
        @create="openForm"
      />
    </div>

    <Teleport to="body">
      <div v-if="showForm" class="drawer-backdrop" @click.self="closeForm">
        <aside
          class="drawer-panel"
          role="dialog"
          aria-modal="true"
          aria-labelledby="activity-drawer-title"
        >
          <header class="drawer-bar">
            <div>
              <p class="page-eyebrow">新增运动</p>
              <h2 id="activity-drawer-title">记运动 · {{ dayLabel }}</h2>
            </div>
            <button
              type="button"
              class="ghost small"
              aria-label="关闭运动表单"
              @click="closeForm"
            >
              关闭
            </button>
          </header>
          <div ref="drawerBody" class="drawer-body">
            <ActivityForm compact :date="selectedDate" @saved="onSaved" />
          </div>
        </aside>
      </div>
    </Teleport>
  </div>
</template>
