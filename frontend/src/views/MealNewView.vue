<script setup lang="ts">
import { computed } from "vue";
import { RouterLink, useRoute, useRouter } from "vue-router";
import MealForm from "../components/MealForm.vue";
import PhotoMeal from "../components/PhotoMeal.vue";
import { useAppSession } from "../state/session";
import { showToast } from "../state/toast";
import { formatDayLabel, normalizeDateQuery } from "../utils/date";

const route = useRoute();
const router = useRouter();
const { foods } = useAppSession();

// ?date= comes from the list page (or the home quick entry) so the entry
// defaults to the day the user was viewing. ?mode=photo keeps the tab after a
// refresh and makes the photo flow directly linkable.
const selectedDate = computed(() => normalizeDateQuery(route.query.date));
const mode = computed<"manual" | "photo">(() =>
  route.query.mode === "photo" ? "photo" : "manual",
);
const dayLabel = computed(() => formatDayLabel(selectedDate.value));

function onDateInput(event: Event): void {
  const value = (event.target as HTMLInputElement).value;
  if (!value || value === selectedDate.value) {
    return;
  }
  void router.replace({
    name: "meal-new",
    query: { ...route.query, date: value },
  });
}

function setMode(next: "manual" | "photo"): void {
  if (next === mode.value) {
    return;
  }
  const query = { ...route.query };
  if (next === "photo") {
    query.mode = "photo";
  } else {
    delete query.mode;
  }
  void router.replace({ name: "meal-new", query });
}

function onSaved(): void {
  const date = selectedDate.value;
  showToast("这一餐已保存");
  void router.push({ name: "meals", query: { date } });
}
</script>

<template>
  <div class="page meal-new-page">
    <div class="page-topbar">
      <RouterLink
        class="back-link"
        :to="{ name: 'meals', query: { date: selectedDate } }"
      >
        ← 返回饮食记录
      </RouterLink>
    </div>

    <header class="page-head">
      <div>
        <p class="page-eyebrow">记一餐</p>
        <h2 class="page-title">{{ dayLabel }} 的这一餐</h2>
        <p class="muted">
          可以手动填写，也可以切换到拍照识别。保存后会返回
          {{ selectedDate }} 的饮食记录并显示新记录。
        </p>
      </div>
      <div class="page-actions">
        <label class="inline-date-field">
          <span>录入日期</span>
          <input
            type="date"
            :value="selectedDate"
            aria-label="录入日期"
            @change="onDateInput"
          />
        </label>
      </div>
    </header>

    <div class="mode-tabs" role="group" aria-label="录入方式">
      <button
        type="button"
        class="mode-tab"
        :class="{ active: mode === 'manual' }"
        :aria-pressed="mode === 'manual'"
        @click="setMode('manual')"
      >
        手动填写
      </button>
      <button
        type="button"
        class="mode-tab"
        :class="{ active: mode === 'photo' }"
        :aria-pressed="mode === 'photo'"
        @click="setMode('photo')"
      >
        拍照识别
      </button>
    </div>

    <MealForm
      v-if="mode === 'manual'"
      :date="selectedDate"
      :foods="foods"
      @saved="onSaved"
    />

    <PhotoMeal v-else :date="selectedDate" @saved="onSaved" />
  </div>
</template>
