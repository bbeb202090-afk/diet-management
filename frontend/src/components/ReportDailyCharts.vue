<script setup lang="ts">
import { computed } from "vue";
import { RouterLink } from "vue-router";
import type { ReportDailyPoint, ReportResponse } from "../api/reports";
import DailyBarChart from "./DailyBarChart.vue";

const props = defineProps<{
  report: ReportResponse;
  anchor: string;
}>();

const chartPeriod = computed<"week" | "month">(() =>
  props.report.period === "month" ? "month" : "week",
);

// Tolerate a report payload without the new `daily` array so an older backend
// simply renders empty axes instead of crashing the page.
const daily = computed<ReportDailyPoint[]>(() =>
  Array.isArray(props.report.daily) ? props.report.daily : [],
);
</script>

<template>
  <div class="daily-charts">
    <div v-if="report.empty" class="report-empty daily-charts-empty">
      <p class="empty-emoji" aria-hidden="true">📊</p>
      <p class="empty-title">这个时段还没有饮食或运动记录</p>
      <p class="muted">
        记一餐或记运动后，这里会按天画出每日已知摄入热量和运动时长，再给出联合解读。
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
        :points="daily"
        :period="chartPeriod"
        :anchor="anchor"
      />
      <DailyBarChart
        kind="activity"
        :points="daily"
        :period="chartPeriod"
        :anchor="anchor"
      />
    </template>
  </div>
</template>
