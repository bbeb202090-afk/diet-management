<script setup lang="ts">
import { computed } from "vue";
import {
  addDays,
  formatDayLabel,
  relativeDayLabel,
  todayString,
} from "../utils/date";

const props = withDefaults(
  defineProps<{
    date: string;
    label?: string;
  }>(),
  { label: "选择日期" },
);

const emit = defineEmits<{
  (event: "change", date: string): void;
}>();

const dayLabel = computed(() => formatDayLabel(props.date));
const relativeLabel = computed(() => relativeDayLabel(props.date));
const isToday = computed(() => props.date === todayString());

function shiftDate(days: number): void {
  emit("change", addDays(props.date, days));
}

function goToday(): void {
  if (!isToday.value) {
    emit("change", todayString());
  }
}

function onDateInput(event: Event): void {
  const value = (event.target as HTMLInputElement).value;
  if (!value || value === props.date) {
    return;
  }
  emit("change", value);
}
</script>

<template>
  <section class="card date-card" :aria-label="label">
    <div class="date-main">
      <span class="date-badge" aria-hidden="true">
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="1.8"
          stroke-linecap="round"
          stroke-linejoin="round"
        >
          <rect x="3.5" y="5" width="17" height="15.5" rx="3.5" />
          <path d="M3.5 9.5h17" />
          <path d="M8 3v4M16 3v4" />
          <path d="M8 13.5h.01M12 13.5h.01M16 13.5h.01M8 17h.01M12 17h.01" />
        </svg>
      </span>
      <div class="date-copy">
        <span class="date-caption">{{ label }}</span>
        <span class="date-label">
          {{ dayLabel }}
          <em
            v-if="relativeLabel"
            :class="{ 'is-today': relativeLabel === '今天' }"
          >
            {{ relativeLabel }}
          </em>
        </span>
      </div>
    </div>

    <div class="date-controls">
      <div class="date-nav" role="group" aria-label="切换日期">
        <button
          type="button"
          class="date-arrow"
          aria-label="前一天"
          @click="shiftDate(-1)"
        >
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2.2"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <path d="M14.5 6 8.5 12l6 6" />
          </svg>
        </button>
        <button
          type="button"
          class="date-arrow"
          aria-label="后一天"
          @click="shiftDate(1)"
        >
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2.2"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <path d="m9.5 6 6 6-6 6" />
          </svg>
        </button>
      </div>

      <label class="date-picker">
        <input
          class="date-input"
          type="date"
          :value="date"
          :aria-label="label"
          @change="onDateInput"
        />
      </label>

      <button
        type="button"
        class="today-btn"
        :disabled="isToday"
        @click="goToday"
      >
        回到今天
      </button>
    </div>
  </section>
</template>
