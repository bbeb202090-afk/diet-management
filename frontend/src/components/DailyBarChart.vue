<script setup lang="ts">
import { computed, nextTick, ref, watch } from "vue";
import { RouterLink } from "vue-router";
import VChart from "vue-echarts";
import { graphic, use } from "echarts/core";
import type { ComposeOption } from "echarts/core";
import type { CustomSeriesRenderItem } from "echarts";
import { BarChart, CustomChart } from "echarts/charts";
import type { BarSeriesOption, CustomSeriesOption } from "echarts/charts";
import {
  AriaComponent,
  GridComponent,
  TooltipComponent,
} from "echarts/components";
import type {
  AriaComponentOption,
  GridComponentOption,
  TooltipComponentOption,
} from "echarts/components";
import { CanvasRenderer } from "echarts/renderers";
import type { ReportDailyPoint } from "../api/reports";
import { formatDayLabel, formatNumber, parseDateString } from "../utils/date";

// Tree-shaken ECharts build: only the bar + custom marker renderers and the
// grid/tooltip/aria components these two report charts actually use.
use([
  CanvasRenderer,
  BarChart,
  CustomChart,
  GridComponent,
  TooltipComponent,
  AriaComponent,
]);

type ChartKind = "diet" | "activity";

type ECOption = ComposeOption<
  | BarSeriesOption
  | CustomSeriesOption
  | GridComponentOption
  | TooltipComponentOption
  | AriaComponentOption
>;

const props = defineProps<{
  kind: ChartKind;
  points: ReportDailyPoint[];
  period: "week" | "month";
  anchor: string;
}>();

// Both charts (diet and activity) use the exact same grid. Together with the
// same `points` date axis this is what keeps the two charts day-aligned.
const GRID = { left: 46, right: 12, top: 22, bottom: 42 } as const;

type SummaryState =
  | "empty"
  | "unknown"
  | "known"
  | "activity"
  | "activity-empty"
  | "activity-unknown";

type DaySummary = {
  state: SummaryState;
  /** Headline line; for known diet days it is the full completeness sentence. */
  main: string;
  sub: string;
  extra: string;
  badge: string;
};

function summarizeDiet(point: ReportDailyPoint): DaySummary {
  if (point.mealCount === 0) {
    return {
      state: "empty",
      main: "无记录",
      sub: "这一天还没有饮食记录",
      extra: "",
      badge: "无记录",
    };
  }
  if (point.energyKcalKnown === null) {
    return {
      state: "unknown",
      main: "热量未知",
      sub: `${point.itemCount} 条食物明细均不可计算，未按 0 计`,
      extra: "",
      badge: "热量未知",
    };
  }
  const partial = point.itemsWithUnknownEnergy > 0;
  return {
    state: "known",
    main: `已知 ${formatNumber(point.energyKcalKnown)} kcal，${point.itemCount} 条食物明细中 ${point.itemsWithKnownEnergy} 条可计算`,
    sub: "",
    extra: partial
      ? `另有 ${point.itemsWithUnknownEnergy} 条食物明细热量未知，未计入合计`
      : "",
    badge: partial ? "部分未知" : "完整",
  };
}

function summarizeActivity(point: ReportDailyPoint): DaySummary {
  if (point.activitySessions === 0 || point.activityMinutes <= 0) {
    return {
      state: "activity-empty",
      main: "无记录",
      sub: "这一天还没有运动记录",
      extra: "",
      badge: "无记录",
    };
  }
  const energy = point.activityEnergyKcalKnown ?? null;
  if (energy === null) {
    return {
      state: "activity-unknown",
      main: "消耗未知",
      sub: `运动 ${formatNumber(point.activityMinutes)} 分钟 · ${point.activitySessions} 次运动（未估算消耗，未按 0 计）`,
      extra: "",
      badge: "消耗未知",
    };
  }
  return {
    state: "activity",
    main: `消耗约 ${formatNumber(energy)} kcal`,
    sub: `运动 ${formatNumber(point.activityMinutes)} 分钟 · ${point.activitySessions} 次运动`,
    extra: "按 MET 与默认体重 60kg 估算，仅供参考",
    badge: "已估算",
  };
}

function summarize(point: ReportDailyPoint): DaySummary {
  return props.kind === "diet"
    ? summarizeDiet(point)
    : summarizeActivity(point);
}

function defaultDate(): string {
  if (props.points.some((point) => point.date === props.anchor)) {
    return props.anchor;
  }
  return props.points[0]?.date ?? "";
}

const selectedDate = ref(defaultDate());

// A new period or anchor always starts on the anchor day. If refreshed data no
// longer contains the selected day, fall back to the anchor (or first day).
watch(
  () => [props.anchor, props.period] as const,
  () => {
    selectedDate.value = defaultDate();
  },
);
watch(
  () => props.points,
  (points) => {
    if (!points.some((point) => point.date === selectedDate.value)) {
      selectedDate.value = defaultDate();
    }
  },
);

const selectedIndex = computed(() =>
  props.points.findIndex((point) => point.date === selectedDate.value),
);
const selectedPoint = computed<ReportDailyPoint | null>(
  () => props.points[selectedIndex.value] ?? null,
);
const selectedSummary = computed<DaySummary | null>(() =>
  selectedPoint.value ? summarize(selectedPoint.value) : null,
);
const selectedDayLabel = computed(() =>
  selectedPoint.value ? formatDayLabel(selectedPoint.value.date) : "",
);

const hasAnyData = computed(() =>
  props.points.some((point) =>
    props.kind === "diet"
      ? point.mealCount > 0
      : point.activitySessions > 0 || point.activityMinutes > 0,
  ),
);

const title = computed(() =>
  props.kind === "diet" ? "每日已知摄入热量" : "每日运动消耗热量",
);
const unit = "kcal";
const chartHint = "按本地日汇总 · 点击或点按某天查看详情";

const emptyCtaTo = computed(() =>
  props.kind === "diet"
    ? { name: "meal-new", query: { date: props.anchor } }
    : { name: "activities", query: { date: props.anchor } },
);
const emptyCtaText = computed(() =>
  props.kind === "diet" ? "去记第一餐" : "去记运动",
);
const emptyCtaHint = computed(() =>
  props.kind === "diet"
    ? "这个时段还没有饮食记录"
    : "这个时段还没有运动记录",
);

const recordLink = computed(() => ({
  name: props.kind === "diet" ? "meals" : "activities",
  query: selectedPoint.value ? { date: selectedPoint.value.date } : {},
}));
const recordLinkText = computed(() =>
  props.kind === "diet" ? "查看当天饮食记录 →" : "查看当天运动记录 →",
);
const recordLinkAriaLabel = computed(() =>
  selectedPoint.value
    ? `查看 ${formatDayLabel(selectedPoint.value.date)} 的${props.kind === "diet" ? "饮食" : "运动"}记录`
    : props.kind === "diet"
      ? "查看饮食记录"
      : "查看运动记录",
);

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function tooltipHtml(index: number): string {
  const point = props.points[index];
  if (!point) {
    return "";
  }
  const summary = summarize(point);
  const rows = [
    `<div class="chart-tip-title">${escapeHtml(formatDayLabel(point.date))}</div>`,
    `<div class="chart-tip-main">${escapeHtml(summary.main)}</div>`,
  ];
  if (summary.sub) {
    rows.push(`<div class="chart-tip-sub">${escapeHtml(summary.sub)}</div>`);
  }
  if (summary.extra) {
    rows.push(`<div class="chart-tip-extra">${escapeHtml(summary.extra)}</div>`);
  }
  return `<div class="chart-tip-body chart-tip-body--${summary.state}">${rows.join("")}</div>`;
}

function indexFromParams(params: unknown): number {
  const items = Array.isArray(params) ? params : [params];
  for (const item of items) {
    if (typeof item === "object" && item !== null && "dataIndex" in item) {
      const dataIndex = (item as { dataIndex?: unknown }).dataIndex;
      if (typeof dataIndex === "number" && Number.isFinite(dataIndex)) {
        return dataIndex;
      }
    }
  }
  return -1;
}

function shortDateLabel(value: string): string {
  const date = parseDateString(value);
  return `${date.getMonth() + 1}/${date.getDate()}`;
}

/**
 * Dashed "未知" frame used when a day has records but no computable value:
 * never drawn as a zero-height bar.
 */
function unknownMarker(
  api: Parameters<CustomSeriesRenderItem>[1],
  date: string,
  band: number,
) {
  const x = api.coord([date, 0])[0];
  const bottom = api.coord([date, 0])[1];
  const width = Math.min(28, Math.max(14, band * 0.58));
  const height = Math.min(34, Math.max(24, bottom - GRID.top - 8));
  const y = bottom - height - 3;
  return {
    type: "group" as const,
    children: [
      {
        type: "rect" as const,
        shape: { x: x - width / 2, y, width, height, r: 6 },
        style: {
          fill: "rgba(232, 155, 70, 0.10)",
          stroke: "#d29a57",
          lineWidth: 1.3,
          lineDash: [4, 3],
        },
      },
      {
        type: "text" as const,
        style: {
          x,
          y: y + height / 2,
          text: "未知",
          fill: "#8a5a13",
          fontSize: band < 20 ? 9.5 : 11,
          fontWeight: 600,
          align: "center" as const,
          verticalAlign: "middle" as const,
        },
      },
    ],
  };
}

function bandWidth(
  api: Parameters<CustomSeriesRenderItem>[1],
): number {
  const size = api.size?.([1, 0]);
  const band = Array.isArray(size) ? (size[0] ?? 0) : (size ?? 0);
  return Number.isFinite(band) && band > 0 ? band : 0;
}

const renderDietMarker: CustomSeriesRenderItem = (params, api) => {
  const point = props.points[params.dataIndex];
  if (!point) {
    return null;
  }
  const band = bandWidth(api);
  if (band <= 0) {
    return null;
  }

  // A day with meals but no computable energy: dashed frame + "未知" label.
  if (point.mealCount > 0 && point.energyKcalKnown === null) {
    return unknownMarker(api, point.date, band);
  }

  // Known energy but some items lack values: amber dot above the bar top.
  if (point.energyKcalKnown !== null && point.itemsWithUnknownEnergy > 0) {
    const coord = api.coord([point.date, point.energyKcalKnown]);
    return {
      type: "circle",
      shape: {
        cx: coord[0],
        cy: Math.max(GRID.top + 5, coord[1] - 9),
        r: 3.6,
      },
      style: {
        fill: "#e89b46",
        stroke: "#ffffff",
        lineWidth: 1.5,
      },
    };
  }

  return null;
};

const renderActivityMarker: CustomSeriesRenderItem = (params, api) => {
  const point = props.points[params.dataIndex];
  if (!point) {
    return null;
  }
  const hasSession = point.activitySessions > 0 || point.activityMinutes > 0;
  if (!hasSession || (point.activityEnergyKcalKnown ?? null) !== null) {
    return null;
  }
  const band = bandWidth(api);
  if (band <= 0) {
    return null;
  }
  // A day with activity whose energy could not be estimated (e.g. an unknown
  // legacy activity type): dashed frame + "未知" label, never a zero bar.
  return unknownMarker(api, point.date, band);
};

const dates = computed(() => props.points.map((point) => point.date));

const option = computed<ECOption>(() => {
  const isDiet = props.kind === "diet";
  const selected = selectedIndex.value;
  const selectedOutline = isDiet ? "#1f5f44" : "#1f6f63";

  const barData = props.points.map((point, index) => {
    const hasActivity =
      point.activitySessions > 0 || point.activityMinutes > 0;
    const value = isDiet
      ? point.energyKcalKnown
      : hasActivity
        ? (point.activityEnergyKcalKnown ?? null)
        : null;
    if (value === null) {
      return null;
    }
    return {
      value,
      itemStyle:
        index === selected
          ? { borderColor: selectedOutline, borderWidth: 2 }
          : undefined,
    };
  });

  const barGradient = isDiet
    ? new graphic.LinearGradient(0, 0, 0, 1, [
        { offset: 0, color: "#2f7d5b" },
        { offset: 1, color: "#8fd0ad" },
      ])
    : new graphic.LinearGradient(0, 0, 0, 1, [
        { offset: 0, color: "#2c8a82" },
        { offset: 1, color: "#8ad2c8" },
      ]);

  const series: Array<BarSeriesOption | CustomSeriesOption> = [
    {
      id: isDiet ? "daily-diet" : "daily-activity",
      name: isDiet ? "已知热量" : "估算消耗",
      type: "bar",
      data: barData,
      barMaxWidth: 26,
      barCategoryGap: "32%",
      itemStyle: {
        color: barGradient,
        borderRadius: [8, 8, 3, 3],
      },
      emphasis: { disabled: true },
      animationDuration: 420,
      animationDurationUpdate: 220,
    },
  ];

  if (isDiet) {
    series.push({
      id: "daily-diet-markers",
      name: "完整度",
      type: "custom",
      silent: true,
      z: 6,
      animation: false,
      encode: { x: 0, y: 1 },
      data: props.points.map((point) => [
        point.date,
        point.energyKcalKnown ?? 0,
      ]),
      renderItem: renderDietMarker,
    });
  } else {
    series.push({
      id: "daily-activity-markers",
      name: "消耗未知",
      type: "custom",
      silent: true,
      z: 6,
      animation: false,
      encode: { x: 0, y: 1 },
      data: props.points.map((point) => [
        point.date,
        point.activityEnergyKcalKnown ?? 0,
      ]),
      renderItem: renderActivityMarker,
    });
  }

  return {
    animation: true,
    animationDuration: 420,
    animationDurationUpdate: 220,
    aria: {
      enabled: true,
      label: {
        description: isDiet
          ? "每日已知摄入热量柱状图：空白日期无记录，虚线框表示热量未知，琥珀色圆点表示含未知明细。"
          : "每日运动消耗热量柱状图：空白日期没有运动记录，虚线框表示消耗未知（无法按 MET 估算）。",
      },
    },
    grid: { ...GRID, containLabel: false },
    xAxis: {
      type: "category",
      data: dates.value,
      boundaryGap: true,
      axisTick: { show: false },
      axisLine: { lineStyle: { color: "#d7e2da" } },
      axisLabel: {
        color: "#6c7b71",
        fontSize: 11,
        margin: 10,
        interval: props.period === "week" ? 0 : "auto",
        // Week shows every day label (even on phones); month lets ECharts
        // hide overlapping labels so the 28–31 day axis stays readable.
        hideOverlap: props.period !== "week",
        formatter: (value: string) => shortDateLabel(value),
      },
      axisPointer: { label: { show: false } },
    },
    yAxis: {
      type: "value",
      min: 0,
      minInterval: 0,
      splitNumber: 3,
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: {
        color: "#7b8a80",
        fontSize: 11,
        formatter: (value: number) => formatNumber(value),
      },
      splitLine: { lineStyle: { color: "#e8efe9", type: "dashed" } },
    },
    tooltip: {
      trigger: "axis",
      renderMode: "html",
      confine: true,
      transitionDuration: 0,
      backgroundColor: "#ffffff",
      borderColor: "#dbe7de",
      borderWidth: 1,
      padding: 0,
      textStyle: { color: "#1d2b23", fontSize: 13 },
      extraCssText:
        "border-radius: 12px; box-shadow: 0 18px 34px -22px rgba(31, 61, 45, 0.55);",
      className: "chart-tip",
      axisPointer: {
        type: "shadow",
        shadowStyle: { color: "rgba(47, 125, 91, 0.08)" },
      },
      formatter: (params: unknown) => {
        const index = indexFromParams(params);
        return index >= 0 ? tooltipHtml(index) : "";
      },
    },
    series,
  } as ECOption;
});

const chartRef = ref<InstanceType<typeof VChart> | null>(null);

function selectDate(date: string): void {
  if (!props.points.some((point) => point.date === date)) {
    return;
  }
  selectedDate.value = date;
  void nextTick(() => {
    const chart = chartRef.value?.chart;
    const index = props.points.findIndex((point) => point.date === date);
    if (chart && index >= 0) {
      chart.dispatchAction({
        type: "showTip",
        seriesIndex: 0,
        dataIndex: index,
      });
    }
  });
}

function handleZrClick(event: { offsetX?: number; offsetY?: number }): void {
  const chart = chartRef.value?.chart;
  if (!chart || props.points.length === 0) {
    return;
  }
  const x = event.offsetX;
  const y = event.offsetY;
  if (typeof x !== "number" || !Number.isFinite(x)) {
    return;
  }
  const width = chart.getWidth();
  const plotLeft = GRID.left;
  const plotRight = width - GRID.right;
  if (width <= 0 || x < plotLeft - 4 || x > plotRight + 4) {
    return;
  }

  let index = -1;
  try {
    // convertFromPixel returns [categoryIndex, yValue] for the grid; the
    // category index already accounts for the axis boundary gap.
    const converted = chart.convertFromPixel(
      { xAxisIndex: 0, yAxisIndex: 0 },
      [x, typeof y === "number" && Number.isFinite(y) ? y : 0],
    );
    const raw = Array.isArray(converted) ? converted[0] : converted;
    if (typeof raw === "number" && Number.isFinite(raw)) {
      index = Math.min(
        props.points.length - 1,
        Math.max(0, Math.round(raw)),
      );
    }
  } catch {
    index = -1;
  }

  if (index < 0) {
    const relative = (x - plotLeft) / Math.max(1, plotRight - plotLeft);
    index = Math.min(
      props.points.length - 1,
      Math.max(0, Math.floor(relative * props.points.length)),
    );
  }

  const point = props.points[index];
  if (point) {
    selectDate(point.date);
  }
}
</script>

<template>
  <article
    class="daily-chart"
    :class="`daily-chart--${kind}`"
    :data-chart="kind"
    :aria-labelledby="`daily-chart-title-${kind}`"
  >
    <header class="daily-chart-head">
      <div class="daily-chart-heading">
        <h3 :id="`daily-chart-title-${kind}`">{{ title }}</h3>
        <span class="daily-chart-unit">{{ unit }}</span>
        <p class="daily-chart-hint">{{ chartHint }}</p>
      </div>
      <ul class="daily-chart-legend" aria-label="图例">
        <template v-if="kind === 'diet'">
          <li>
            <span class="legend-swatch legend-swatch--diet" aria-hidden="true" />
            已知热量
          </li>
          <li>
            <span class="legend-dot" aria-hidden="true" />
            含未知明细
          </li>
          <li>
            <span class="legend-unknown" aria-hidden="true" />
            热量未知
          </li>
          <li>
            <span class="legend-swatch legend-swatch--empty" aria-hidden="true" />
            无记录留空
          </li>
        </template>
        <template v-else>
          <li>
            <span
              class="legend-swatch legend-swatch--activity"
              aria-hidden="true"
            />
            估算消耗
          </li>
          <li>
            <span class="legend-unknown" aria-hidden="true" />
            消耗未知
          </li>
          <li>
            <span class="legend-swatch legend-swatch--empty" aria-hidden="true" />
            无记录留空
          </li>
        </template>
      </ul>
    </header>

    <div v-if="!hasAnyData" class="daily-chart-empty-cta">
      <span>{{ emptyCtaHint }}</span>
      <RouterLink class="daily-chart-cta-link" :to="emptyCtaTo">
        {{ emptyCtaText }}
      </RouterLink>
    </div>

    <div class="daily-chart-canvas">
      <VChart
        ref="chartRef"
        class="daily-chart-echart"
        :option="option"
        autoresize
        @zr:click="handleZrClick"
      />
    </div>

    <footer v-if="selectedPoint && selectedSummary" class="daily-chart-footer">
      <div class="daily-chart-detail">
        <div class="daily-chart-detail-head">
          <span class="daily-chart-day">{{ selectedDayLabel }}</span>
          <span
            v-if="selectedSummary.badge"
            class="daily-chart-badge"
            :class="`daily-chart-badge--${selectedSummary.state}`"
          >
            {{ selectedSummary.badge }}
          </span>
        </div>
        <p class="daily-chart-detail-main">{{ selectedSummary.main }}</p>
        <p v-if="selectedSummary.sub" class="daily-chart-detail-sub">
          {{ selectedSummary.sub }}
        </p>
        <p v-if="selectedSummary.extra" class="daily-chart-detail-sub">
          {{ selectedSummary.extra }}
        </p>
      </div>
      <RouterLink
        class="daily-chart-link"
        :to="recordLink"
        :aria-label="recordLinkAriaLabel"
      >
        {{ recordLinkText }}
      </RouterLink>
    </footer>
  </article>
</template>
