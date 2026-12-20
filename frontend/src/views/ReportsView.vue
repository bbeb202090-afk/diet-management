<script setup lang="ts">
import { computed } from "vue";
import { useRoute, useRouter } from "vue-router";
import DateNavigator from "../components/DateNavigator.vue";
import ReportPanel from "../components/ReportPanel.vue";
import type { ReportPeriod } from "../api/reports";
import { normalizeDateQuery } from "../utils/date";

type TogglePeriod = Exclude<ReportPeriod, "year">;

const route = useRoute();
const router = useRouter();

// Both the report period and its anchor day live in the URL query:
//   /reports?period=week&anchor=2026-12-20
// so reloading or using browser back/forward restores the same report.
const period = computed<TogglePeriod>(() =>
  route.query.period === "month" ? "month" : "week",
);
const anchor = computed(() => normalizeDateQuery(route.query.anchor));

function setPeriod(next: ReportPeriod): void {
  if (next === "year" || next === period.value) {
    return;
  }
  void router.push({
    name: "reports",
    query: { period: next, anchor: anchor.value },
  });
}

function setAnchor(next: string): void {
  if (next === anchor.value) {
    return;
  }
  void router.push({
    name: "reports",
    query: { period: period.value, anchor: next },
  });
}
</script>

<template>
  <div class="page reports-page">
    <header class="page-head">
      <div>
        <p class="page-eyebrow">报告</p>
        <h2 class="page-title">周报与月报</h2>
        <p class="muted">
          切换周/月或基准日期查看对应时段的饮食与运动联合报告；当前周期和日期会保留在地址栏，刷新或后退后仍然一致。
        </p>
      </div>
    </header>

    <DateNavigator
      :date="anchor"
      label="报告基准日期"
      @change="setAnchor"
    />

    <ReportPanel
      :period="period"
      :anchor="anchor"
      @update:period="setPeriod"
    />
  </div>
</template>
