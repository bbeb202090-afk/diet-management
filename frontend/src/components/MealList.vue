<script setup lang="ts">
import type { Meal } from "../api/meals";
import MealCard from "./MealCard.vue";

const props = defineProps<{
  meals: Meal[];
  loading: boolean;
  error: string;
  emptyHint?: string;
}>();

const emit = defineEmits<{
  (event: "retry"): void;
}>();
</script>

<template>
  <section class="meal-section" aria-labelledby="meal-list-title">
    <div class="section-head">
      <h2 id="meal-list-title">当天记录</h2>
      <span v-if="!props.loading && !props.error" class="count">
        {{ props.meals.length }} 餐
      </span>
    </div>

    <div v-if="props.loading" class="card skeleton-list" aria-busy="true">
      <div class="skeleton" />
      <div class="skeleton short" />
      <div class="skeleton" />
    </div>

    <div v-else-if="props.error" class="card empty-state">
      <p class="empty-emoji" aria-hidden="true">⚠️</p>
      <p>{{ props.error }}</p>
      <button type="button" class="ghost" @click="emit('retry')">重新加载</button>
    </div>

    <div v-else-if="props.meals.length === 0" class="card empty-state">
      <p class="empty-emoji" aria-hidden="true">🥗</p>
      <p class="empty-title">这一天还没有记录</p>
      <p class="muted">
        {{ props.emptyHint ?? "点击「记一餐」记录这一天的第一餐吧。" }}
      </p>
    </div>

    <div v-else class="meal-list">
      <MealCard v-for="meal in props.meals" :key="meal.id" :meal="meal" />
    </div>
  </section>
</template>
