<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { RouterLink } from "vue-router";
import type { ReportDailyPoint, ReportResponse } from "../api/reports";
import {
  enrichActivityEnergyForDays,
  fetchFullDailyFallback,
} from "../utils/reportDaily";
import DailyBarChart from "./DailyBarChart.vue";

const props = defineProps<{
  report: ReportResponse;
  anchor: string;
}>();

const chartPeriod = computed<"week" | "month">(() =>
  props.report.period === "month" ? "month" : "week",
);

const hasAnyRecord = computed(
  () =>
    (props.report.diet?.mealCount ?? 0) > 0 ||
    (props.report.activity?.activitySessions ?? 0) > 0,
);
const isEmpty = computed(
  () =>
    props.report.empty === true ||
    (!hasAnyRecord.value && !Array.isArray(props.report.daily)),
);

const points = ref<ReportDailyPoint[]>([]);
const loading = ref(false);
const error = ref("");
let loadToken = 0;

/**
 * Newer backends embed a complete `daily` array. Older ones omit it (or, for
 * v7 payloads, omit `activityEnergyKcalKnown`), so the charts fill the gap on
 * the client instead of falling through to the per-card empty call-to-action.
 */
async function resolveDaily(report: ReportResponse): Promise<void> {
  const token = ++loadToken;
  error.value = "";

  if (report.empty === true) {
    loading.value = false;
    points.value = Array.isArray(report.daily) ? report.daily : [];
    return;
  }

  const embedded: ReportDailyPoint[] | null =
    Array.isArray(report.daily) && report.daily.length > 0
      ? report.daily
      : null;
  const needsActivityEnergy =
    embedded !== null &&
    embedded.some((point) => point.activityEnergyKcalKnown === undefined);

  if (embedded && !needsActivityEnergy) {
    loading.value = false;
    points.value = embedded;
    return;
  }

  loading.value = true;
  try {
    const next = embedded
      ? await enrichActivityEnergyForDays(embedded)
      : await fetchFullDailyFallback(report);
    if (token === loadToken) {
      points.value = next;
    }
  } catch (caught) {
    if (token === loadToken) {
      points.value = [];
      error.value =
        caught instanceof Error && caught.message
          ? caught.message
          : "每日图表数据加载失败";
    }
  } finally {
    if (token === loadToken) {
      loading.value = false;
    }
  }
}

function retry(): void {
  void resolveDaily(props.report);
}

watch(
  () => props.report,
  (report) => {
    void resolveDaily(report);
  },
  { immediate: true },
);
</script>

<template>
  <div class="daily-charts">
    <div
      v-if="loading"
      class="report-empty daily-charts-empty daily-charts-loading"
      aria-busy="true"
    >
      <p class="empty-emoji" aria-hidden="true">📊</p>
      <p class="empty-title">正在按日汇总图表数据…</p>
      <p class="muted">正在从每天的饮食与运动记录补齐柱状图，请稍候。</p>
    </div>

    <div
      v-else-if="error"
      class="report-empty daily-charts-empty daily-charts-error"
      role="alert"
    >
      <p class="empty-emoji" aria-hidden="true">⚠️</p>
      <p class="empty-title">每日图表暂时加载失败</p>
      <p class="muted">{{ error }}</p>
      <button
        type="button"
        class="ghost small daily-charts-cta"
        @click="retry"
      >
        重试加载图表
      </button>
    </div>

    <div v-else-if="isEmpty" class="report-empty daily-charts-empty">
      <p class="empty-emoji" aria-hidden="true">📊</p>
      <p class="empty-title">这个时段还没有饮食或运动记录</p>
      <p class="muted">
        记一餐或记运动后，这里会按天画出每日已知摄入热量和运动消耗热量，再给出联合解读。
      </p>
      <RouterLink
        class="primary daily-charts-cta"
        :to="{ name: 'meal-new', query: { date: anchor } }"
      >
        去记第一餐
      </RouterLink>
    </div>

    <template v-else>
      <DailyBarChart
        kind="diet"
        :points="points"
        :period="chartPeriod"
        :anchor="anchor"
      />
      <DailyBarChart
        kind="activity"
        :points="points"
        :period="chartPeriod"
        :anchor="anchor"
      />
    </template>
  </div>
</template>
