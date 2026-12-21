<script setup lang="ts">
import { computed, ref, watch } from "vue";
import {
  getReport,
  type ReportPeriod,
  type ReportResponse,
} from "../api/reports";
import { formatNumber } from "../utils/date";
import ReportDailyCharts from "./ReportDailyCharts.vue";

// The page owns the period (it lives in the URL query) and this panel only
// renders it, so refresh and browser back/forward stay in sync.
const props = withDefaults(
  defineProps<{
    period: ReportPeriod;
    anchor: string;
    refreshKey?: number;
  }>(),
  { refreshKey: 0 },
);

const emit = defineEmits<{
  (event: "update:period", period: ReportPeriod): void;
}>();

type TogglePeriod = Exclude<ReportPeriod, "year">;

const PERIODS: Array<{ value: TogglePeriod; label: string }> = [
  { value: "week", label: "本周" },
  { value: "month", label: "本月" },
];

const report = ref<ReportResponse | null>(null);
const loading = ref(true);
const error = ref("");
let loadToken = 0;

const hasDiet = computed(() => (report.value?.diet.mealCount ?? 0) > 0);
const hasActivity = computed(
  () => (report.value?.activity.activitySessions ?? 0) > 0,
);

function formatKcal(value: number | null | undefined): string {
  return value === null || value === undefined
    ? "未知"
    : `${formatNumber(value)} 千卡`;
}

const activityEnergy = computed<number | null>(
  () => report.value?.activity.activityEnergyKcalKnown ?? null,
);

function selectPeriod(next: TogglePeriod): void {
  if (next !== props.period) {
    emit("update:period", next);
  }
}

async function loadReport(): Promise<void> {
  const token = ++loadToken;
  loading.value = true;
  error.value = "";

  try {
    const result = await getReport(props.period, props.anchor);
    if (token === loadToken) {
      report.value = result;
    }
  } catch (caught) {
    if (token === loadToken) {
      report.value = null;
      error.value =
        caught instanceof Error ? caught.message : "联合报告加载失败";
    }
  } finally {
    if (token === loadToken) {
      loading.value = false;
    }
  }
}

watch(
  [() => props.period, () => props.anchor, () => props.refreshKey],
  () => {
    void loadReport();
  },
  { immediate: true },
);
</script>

<template>
  <section class="card report-panel" aria-labelledby="report-panel-title">
    <header class="report-head">
      <div>
        <h2 id="report-panel-title">饮食运动联合报告</h2>
        <p v-if="report" class="muted">
          {{ report.range.start }} 至 {{ report.range.end }} ·
          {{ report.range.timeZone }} · 按基准日期所在时段
        </p>
      </div>
      <div class="report-tabs" role="group" aria-label="报告时段">
        <button
          v-for="item in PERIODS"
          :key="item.value"
          type="button"
          class="report-tab"
          :class="{ active: props.period === item.value }"
          :aria-pressed="props.period === item.value"
          @click="selectPeriod(item.value)"
        >
          {{ item.label }}
        </button>
      </div>
    </header>

    <div v-if="loading" class="report-loading" aria-busy="true">
      <div class="skeleton" />
      <div class="skeleton short" />
    </div>

    <div v-else-if="error" class="report-error">
      <p>{{ error }}</p>
      <button type="button" class="ghost small" @click="loadReport">
        重新加载报告
      </button>
    </div>

    <template v-else-if="report">
      <ReportDailyCharts :report="report" :anchor="props.anchor" />

      <template v-if="!report.empty">
        <div class="report-stats">
          <article class="report-stat report-stat--activity">
            <span class="report-stat-label">运动</span>
            <template v-if="hasActivity">
              <strong>{{ report.activity.activitySessions }} 次</strong>
              <p>
                {{ report.activity.activityMinutes }} 分钟 ·
                {{ report.activity.activityDays }} 个运动日
              </p>
              <p class="report-stat-foot">
                <template v-if="activityEnergy === null">
                  消耗：未知（未按 0 计）
                </template>
                <template v-else>
                  估算消耗：{{ formatKcal(activityEnergy) }}（按 MET，仅供参考）
                </template>
              </p>
            </template>
            <template v-else>
              <strong class="report-stat-muted">暂无运动记录</strong>
              <p class="report-stat-foot">本时段还没有已记录的运动</p>
            </template>
          </article>

          <article class="report-stat report-stat--diet">
            <span class="report-stat-label">饮食</span>
            <template v-if="hasDiet">
              <strong>{{ report.diet.mealCount }} 餐</strong>
              <p>
                {{ report.diet.recordedDays }} 天有记录 ·
                {{ report.diet.itemCount }} 条明细
              </p>
              <p class="report-stat-foot">
                已知热量：{{ formatKcal(report.diet.energyKcalKnown) }}
                <template v-if="report.diet.itemsWithUnknownEnergy > 0">
                  （{{ report.diet.itemsWithUnknownEnergy }} 条未知未计入）
                </template>
              </p>
            </template>
            <template v-else>
              <strong class="report-stat-muted">暂无饮食记录</strong>
              <p class="report-stat-foot">本时段还没有已确认的餐食</p>
            </template>
          </article>
        </div>

        <div
          v-if="report.narrative.status === 'unavailable'"
          class="report-unavailable"
          role="status"
        >
          <strong>文字解读暂时不可用</strong>
          <p>
            {{
              report.narrative.caveats[0] ??
              "以上统计仍为已确认记录的汇总。"
            }}
          </p>
        </div>

        <div v-else class="report-narrative">
          <h3>{{ report.narrative.headline }}</h3>
          <p
            v-for="section in report.narrative.sections"
            :key="section.key"
            class="report-section"
          >
            {{ section.text }}
          </p>
          <ul
            v-if="report.narrative.caveats.length > 0"
            class="report-caveats"
          >
            <li
              v-for="(caveat, index) in report.narrative.caveats"
              :key="index"
            >
              {{ caveat }}
            </li>
          </ul>
        </div>
      </template>

      <p class="report-disclaimer">{{ report.narrative.disclaimer }}</p>
    </template>
  </section>
</template>
