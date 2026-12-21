<script setup lang="ts">
import { computed, ref, watch } from "vue";
import {
  ApiError,
  createMeal,
  updateMeal,
  type Food,
  type Meal,
  type MealItem,
  type MealItemInput,
  type MealType,
} from "../api/meals";
import {
  combineDateAndTime,
  formatDayLabel,
  formatTime,
  nowTimeString,
  todayString,
} from "../utils/date";

const props = defineProps<{
  date: string;
  foods: Food[];
  /** When present the form edits this meal instead of creating a new one. */
  meal?: Meal | null;
}>();

const emit = defineEmits<{
  (event: "saved"): void;
}>();

const MEAL_TYPES: Array<{ value: MealType; label: string }> = [
  { value: "breakfast", label: "早餐" },
  { value: "lunch", label: "午餐" },
  { value: "dinner", label: "晚餐" },
  { value: "snack", label: "加餐" },
];

type DraftItem = {
  key: number;
  /** Existing meal_items id while editing; omitted for new items. */
  id?: string;
  foodId: string;
  name: string;
  // Vue's v-model on <input type="number"> yields a number, an empty string,
  // or null depending on the browser, so normalize it when reading.
  grams: string | number | null;
  note: string;
};

let nextKey = 1;

function blankItem(): DraftItem {
  return {
    key: nextKey++,
    foodId: "",
    name: "",
    grams: "",
    note: "",
  };
}

function itemFromMeal(item: MealItem): DraftItem {
  return {
    key: nextKey++,
    id: item.id,
    foodId: item.foodId ?? "",
    name: item.foodId ? "" : item.foodName,
    grams: item.portionGrams ?? "",
    note: item.portionNote ?? "",
  };
}

function defaultMealType(date: string): MealType {
  if (date !== todayString()) {
    return "lunch";
  }
  const hour = new Date().getHours();
  if (hour < 10) {
    return "breakfast";
  }
  if (hour < 15) {
    return "lunch";
  }
  if (hour < 21) {
    return "dinner";
  }
  return "snack";
}

function defaultTime(date: string): string {
  return date === todayString() ? nowTimeString() : "12:00";
}

const isEdit = computed(() => Boolean(props.meal));
const mealType = ref<MealType>(
  props.meal ? props.meal.mealType : defaultMealType(props.date),
);
const time = ref(
  props.meal ? formatTime(props.meal.eatenAt) : defaultTime(props.date),
);
const items = ref<DraftItem[]>(
  props.meal && props.meal.items.length > 0
    ? props.meal.items.map(itemFromMeal)
    : [blankItem()],
);
const submitting = ref(false);
const errorMessage = ref("");
const itemErrors = ref<Record<number, string>>({});

const mealTypeLabel = computed(
  () =>
    MEAL_TYPES.find((option) => option.value === mealType.value)?.label ?? "用餐",
);

function applyMeal(meal: Meal): void {
  mealType.value = meal.mealType;
  time.value = formatTime(meal.eatenAt);
  items.value =
    meal.items.length > 0 ? meal.items.map(itemFromMeal) : [blankItem()];
  itemErrors.value = {};
  errorMessage.value = "";
}

watch(
  () => props.meal,
  (next) => {
    if (next) {
      applyMeal(next);
    }
  },
);

watch(
  () => props.date,
  (next) => {
    // Editing keeps the meal's own date/time; only a create form resets.
    if (props.meal) {
      return;
    }
    time.value = defaultTime(next);
    mealType.value = defaultMealType(next);
    itemErrors.value = {};
    errorMessage.value = "";
  },
);

function addItem(): void {
  items.value.push(blankItem());
}

function removeItem(index: number): void {
  if (items.value.length === 1) {
    return;
  }
  items.value.splice(index, 1);
  itemErrors.value = {};
}

function foodLabel(food: Food): string {
  if (food.kcal_per_100g === null) {
    return `${food.name}（营养待估算）`;
  }
  return `${food.name}（${Math.round(food.kcal_per_100g)} 千卡/100g）`;
}

function validate(): boolean {
  const errors: Record<number, string> = {};

  items.value.forEach((item, index) => {
    if (!item.foodId && !item.name.trim()) {
      errors[index] = "请选择食物，或填写自定义名称";
      return;
    }

    const gramsRaw = String(item.grams ?? "").trim();
    if (!gramsRaw && !item.note.trim()) {
      errors[index] = "克数和份量说明至少填写一项";
      return;
    }

    if (gramsRaw) {
      const grams = Number(gramsRaw);
      if (!Number.isFinite(grams) || grams <= 0) {
        errors[index] = "克数必须大于 0";
        return;
      }
      if (grams > 10000) {
        errors[index] = "克数不能超过 10000";
      }
    }
  });

  itemErrors.value = errors;
  return Object.keys(errors).length === 0;
}

function toPayload(): MealItemInput[] {
  return items.value.map((item) => {
    const gramsRaw = String(item.grams ?? "").trim();
    const note = item.note.trim();
    const payload: MealItemInput = {};

    if (item.id) {
      payload.id = item.id;
    }
    if (item.foodId) {
      payload.foodId = item.foodId;
    } else {
      payload.name = item.name.trim();
    }
    if (gramsRaw) {
      payload.portionGrams = Number(gramsRaw);
    }
    if (note) {
      payload.portionNote = note;
    }
    return payload;
  });
}

function applyServerError(error: unknown): void {
  if (!(error instanceof ApiError)) {
    errorMessage.value = "网络异常，请稍后重试";
    return;
  }

  if (error.status === 401) {
    errorMessage.value = "会话已失效，请刷新页面后重试。";
    return;
  }

  const mapped: Record<number, string> = {};
  let topLevel: string[] = [];

  for (const [field, message] of Object.entries(error.fields)) {
    const match = /^items\.(\d+)\./.exec(field);
    if (match) {
      const index = Number(match[1]);
      mapped[index] = mapped[index] ? `${mapped[index]}；${message}` : message;
    } else {
      topLevel.push(message);
    }
  }

  itemErrors.value = mapped;
  errorMessage.value =
    topLevel.length > 0
      ? Array.from(new Set(topLevel)).join("；")
      : error.message || "保存失败，请重试";
}

function resetForm(): void {
  items.value = [blankItem()];
  itemErrors.value = {};
  time.value = defaultTime(props.date);
  mealType.value = defaultMealType(props.date);
}

async function submit(): Promise<void> {
  if (submitting.value) {
    return;
  }

  errorMessage.value = "";

  if (!validate()) {
    errorMessage.value = "请检查明细后再保存";
    return;
  }

  submitting.value = true;
  try {
    const payload = {
      mealType: mealType.value,
      eatenAt: combineDateAndTime(props.date, time.value || "12:00"),
      items: toPayload(),
    };
    if (props.meal) {
      await updateMeal(props.meal.id, payload);
    } else {
      await createMeal(payload);
      resetForm();
    }
    emit("saved");
  } catch (error) {
    applyServerError(error);
  } finally {
    submitting.value = false;
  }
}
</script>

<template>
  <section id="meal-form" class="card form-card">
    <header class="card-head">
      <div>
        <h2>{{ isEdit ? "修改餐食" : "记一餐" }}</h2>
        <p class="muted">{{ formatDayLabel(props.date) }} · {{ mealTypeLabel }}</p>
      </div>
      <span class="pill">{{ mealTypeLabel }}</span>
    </header>

    <form novalidate @submit.prevent="submit">
      <div class="row two">
        <label class="field">
          <span>餐次</span>
          <select v-model="mealType" :disabled="submitting">
            <option
              v-for="option in MEAL_TYPES"
              :key="option.value"
              :value="option.value"
            >
              {{ option.label }}
            </option>
          </select>
        </label>

        <label class="field">
          <span>用餐时间</span>
          <input v-model="time" type="time" required :disabled="submitting" />
        </label>
      </div>

      <div class="items">
        <div
          v-for="(item, index) in items"
          :key="item.key"
          class="item-editor"
        >
          <div class="item-head">
            <strong>明细 {{ index + 1 }}</strong>
            <button
              type="button"
              class="link danger"
              :disabled="submitting || items.length === 1"
              @click="removeItem(index)"
            >
              删除
            </button>
          </div>

          <div class="row">
            <label class="field grow">
              <span>食物</span>
              <select v-model="item.foodId" :disabled="submitting">
                <option value="">自定义食物</option>
                <option v-for="food in props.foods" :key="food.id" :value="food.id">
                  {{ foodLabel(food) }}
                </option>
              </select>
            </label>

            <label v-if="!item.foodId" class="field grow">
              <span>名称</span>
              <input
                v-model="item.name"
                maxlength="100"
                placeholder="例如：番茄炒蛋"
                :disabled="submitting"
              />
            </label>
          </div>

          <div class="row">
            <label class="field grow">
              <span>克数（可选）</span>
              <input
                v-model="item.grams"
                type="number"
                inputmode="decimal"
                min="0"
                step="1"
                placeholder="例如 150"
                :disabled="submitting"
              />
            </label>

            <label class="field grow">
              <span>份量说明（可选）</span>
              <input
                v-model="item.note"
                maxlength="200"
                placeholder="例如：一小碗"
                :disabled="submitting"
              />
            </label>
          </div>

          <p class="hint">克数和份量说明至少填写一项；没有营养数据的食物由文本 Agent 分析每 100 克营养，再按份量换算热量。</p>
          <p v-if="itemErrors[index]" class="field-error">{{ itemErrors[index] }}</p>
        </div>
      </div>

      <div class="form-actions">
        <button
          type="button"
          class="ghost"
          :disabled="submitting"
          @click="addItem"
        >
          + 添加明细
        </button>
        <button type="submit" class="primary" :disabled="submitting">
          {{ submitting ? "保存中…" : isEdit ? "保存修改" : "保存这一餐" }}
        </button>
      </div>

      <p v-if="errorMessage" class="alert" role="alert">{{ errorMessage }}</p>
    </form>
  </section>
</template>
