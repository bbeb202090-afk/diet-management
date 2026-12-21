<script setup lang="ts">
import { RouterLink } from "vue-router";
import type { Meal, MealItem, MealType } from "../api/meals";
import { formatNumber, formatTime } from "../utils/date";

const props = defineProps<{
  meal: Meal;
}>();

const MEAL_LABELS: Record<MealType, string> = {
  breakfast: "早餐",
  lunch: "午餐",
  dinner: "晚餐",
  snack: "加餐",
};

function mealTypeLabel(type: MealType): string {
  return MEAL_LABELS[type] ?? "用餐";
}

function portionLabel(item: MealItem): string {
  const parts: string[] = [];
  if (item.portionGrams !== null) {
    parts.push(`${formatNumber(item.portionGrams)} 克`);
  }
  if (item.portionNote) {
    parts.push(item.portionNote);
  }
  return parts.length > 0 ? parts.join(" · ") : "份量未填写";
}

function itemEnergyLabel(item: MealItem): string {
  return item.energyKcal === null
    ? "热量未知"
    : `${Math.round(item.energyKcal)} 千卡`;
}

function itemMacroLabel(item: MealItem): string {
  const parts: string[] = [];
  if (item.proteinG !== null) {
    parts.push(`蛋白 ${formatNumber(item.proteinG)}g`);
  }
  if (item.carbsG !== null) {
    parts.push(`碳水 ${formatNumber(item.carbsG)}g`);
  }
  if (item.fatG !== null) {
    parts.push(`脂肪 ${formatNumber(item.fatG)}g`);
  }
  return parts.join(" · ");
}

function mealEnergyLabel(meal: Meal): string {
  let total = 0;
  let known = 0;
  for (const item of meal.items) {
    if (item.energyKcal !== null) {
      total += item.energyKcal;
      known += 1;
    }
  }
  return known > 0 ? `${Math.round(total)} 千卡` : "热量未知";
}
</script>

<template>
  <article class="card meal-card" :class="`meal-card--${meal.mealType}`">
    <header class="meal-head">
      <div class="meal-title">
        <span class="meal-type">{{ mealTypeLabel(meal.mealType) }}</span>
        <time :datetime="meal.eatenAt">{{ formatTime(meal.eatenAt) }}</time>
      </div>
      <span class="meal-energy">{{ mealEnergyLabel(props.meal) }}</span>
    </header>

    <ul class="meal-items">
      <li v-for="item in meal.items" :key="item.id" class="meal-item">
        <div class="meal-item-main">
          <span class="meal-item-name">{{ item.foodName }}</span>
          <span class="meal-item-portion">{{ portionLabel(item) }}</span>
        </div>
        <div class="meal-item-meta">
          <span>{{ itemEnergyLabel(item) }}</span>
          <span v-if="itemMacroLabel(item)">{{ itemMacroLabel(item) }}</span>
        </div>
      </li>
    </ul>

    <div class="meal-foot">
      <RouterLink
        class="link meal-edit-link"
        :to="{ name: 'meal-edit', params: { id: meal.id } }"
      >
        修改
      </RouterLink>
    </div>

    <slot name="footer" />
  </article>
</template>
