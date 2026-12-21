<script setup lang="ts">
import type { Activity, ActivityIntensity } from "../api/activities";
import { activityEnergyKcal } from "../utils/activityEnergy";
import { formatTime } from "../utils/date";

const props = defineProps<{
  activities: Activity[];
  loading: boolean;
  error: string;
}>();

const emit = defineEmits<{
  (event: "retry"): void;
  (event: "create"): void;
}>();

const INTENSITY_LABELS: Record<ActivityIntensity, string> = {
  light: "低强度",
  moderate: "中等强度",
  vigorous: "高强度",
};

function intensityLabel(activity: Activity): string {
  return activity.intensity
    ? INTENSITY_LABELS[activity.intensity] ?? activity.intensity
    : "强度未指定";
}

function energyLabel(activity: Activity): string {
  const kcal = activityEnergyKcal(activity);
  return kcal === null ? "消耗未知" : `约 ${Math.round(kcal)} 千卡（估算）`;
}
</script>

<template>
  <section
    class="activity-section"
    aria-labelledby="activity-list-title"
  >
    <div class="section-head">
      <h2 id="activity-list-title">运动记录</h2>
      <span v-if="!props.loading && !props.error" class="count">
        {{ props.activities.length }} 次
      </span>
    </div>

    <div v-if="props.loading" class="card skeleton-list" aria-busy="true">
      <div class="skeleton" />
      <div class="skeleton short" />
    </div>

    <div v-else-if="props.error" class="card empty-state activity-error">
      <p class="empty-emoji" aria-hidden="true">⚠️</p>
      <p>{{ props.error }}</p>
      <button type="button" class="ghost" @click="emit('retry')">重新加载</button>
    </div>

    <div
      v-else-if="props.activities.length === 0"
      class="card empty-state activity-empty"
    >
      <p class="empty-emoji" aria-hidden="true">🏃</p>
      <p class="empty-title">这一天还没有运动记录</p>
      <p class="muted">
        从一次散步、骑行或拉伸开始，只记时长也可以。
      </p>
      <button
        type="button"
        class="ghost small activity-empty-cta"
        @click="emit('create')"
      >
        记下第一次运动
      </button>
    </div>

    <div v-else class="activity-list">
      <article
        v-for="activity in props.activities"
        :key="activity.id"
        class="card activity-card"
      >
        <header class="activity-head">
          <div class="activity-leading">
            <span class="activity-mark" aria-hidden="true">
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
            </span>
            <div class="activity-copy">
              <div class="meal-title">
                <span class="meal-type activity-type">
                  {{ activity.activityName }}
                </span>
                <time :datetime="activity.startedAt">
                  {{ formatTime(activity.startedAt) }}
                </time>
              </div>
              <div class="activity-meta">
                <span>{{ intensityLabel(activity) }}</span>
                <span>{{ energyLabel(activity) }}</span>
              </div>
            </div>
          </div>
          <span class="activity-duration">
            {{ activity.durationMinutes }} 分钟
          </span>
        </header>
      </article>
    </div>
  </section>
</template>
