<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { RouterLink, useRoute } from "vue-router";
import {
  PLAN_CATEGORY_OPTIONS,
  adoptWeeklyPlan,
  deletePlanItem,
  generateWeeklyPlan,
  getConcern,
  planCategoryLabel,
  updatePlanItem,
  type ConcernDetail,
  type PlanCategory,
  type PlanItem,
  type WeeklyPlan,
  type WeeklyPlanInput,
} from "../api/concerns";
import { ApiError } from "../api/meals";

const route = useRoute();
const concernId = computed(() => {
  const raw = route.params.id;
  return Array.isArray(raw) ? (raw[0] ?? "") : (raw ?? "");
});

type ItemDraft = {
  category: PlanCategory;
  title: string;
  details: string;
};

const concern = ref<ConcernDetail | null>(null);
const loading = ref(true);
const loadError = ref("");
let loadToken = 0;

const availableTime = ref("");
const dietaryPreferences = ref("");
const activityLimitations = ref("");
const includeRecentSummary = ref(false);
const generatingPlan = ref(false);
const planError = ref("");
const planFieldErrors = ref<Record<string, string>>({});

const editingItemId = ref<string | null>(null);
const itemDraft = ref<ItemDraft>({
  category: "other",
  title: "",
  details: "",
});
const itemFieldErrors = ref<Record<string, string>>({});
const itemEditError = ref("");
const itemSaving = ref(false);
const removingItemId = ref<string | null>(null);
const adoptingPlan = ref(false);
const planActionError = ref("");
const statusMessage = ref("");

const analysis = computed(() => concern.value?.latestAnalysis ?? null);
const plan = computed(() => concern.value?.latestPlan ?? null);
const hasPlanInputs = computed(() => {
  const current = plan.value;
  if (!current) {
    return false;
  }
  return Boolean(
    current.inputs.availableTime ||
      current.inputs.dietaryPreferences ||
      current.inputs.activityLimitations,
  );
});
const planBusy = computed(
  () =>
    itemSaving.value ||
    removingItemId.value !== null ||
    adoptingPlan.value ||
    editingItemId.value !== null,
);

function describeError(error: unknown, fallback: string): string {
  if (error instanceof ApiError) {
    if (error.status === 401) {
      return "会话已失效，请刷新页面后重试。";
    }
    return error.message || fallback;
  }
  return error instanceof Error && error.message ? error.message : fallback;
}

function setPlan(updated: WeeklyPlan): void {
  if (!concern.value) {
    return;
  }
  concern.value = { ...concern.value, latestPlan: updated };
}

function syncPlanForm(current: WeeklyPlan | null): void {
  availableTime.value = current?.inputs.availableTime ?? "";
  dietaryPreferences.value = current?.inputs.dietaryPreferences ?? "";
  activityLimitations.value = current?.inputs.activityLimitations ?? "";
  // The private 7-day summary is opt-in for every new draft and is never
  // pre-checked after a reload or after a previous plan.
  includeRecentSummary.value = false;
}

function resetItemEdit(): void {
  editingItemId.value = null;
  itemDraft.value = { category: "other", title: "", details: "" };
  itemFieldErrors.value = {};
  itemEditError.value = "";
}

async function loadConcern(): Promise<void> {
  const token = ++loadToken;
  loading.value = true;
  loadError.value = "";
  try {
    const detail = await getConcern(concernId.value);
    if (token !== loadToken) {
      return;
    }
    concern.value = detail;
    planError.value = "";
    planFieldErrors.value = {};
    planActionError.value = "";
    statusMessage.value = "";
    resetItemEdit();
    syncPlanForm(detail.latestPlan);
  } catch (error) {
    if (token !== loadToken) {
      return;
    }
    concern.value = null;
    loadError.value = describeError(error, "困扰加载失败，请稍后重试");
  } finally {
    if (token === loadToken) {
      loading.value = false;
    }
  }
}

async function submitPlan(): Promise<void> {
  const current = concern.value;
  if (!current || generatingPlan.value) {
    return;
  }
  if (!current.latestAnalysis) {
    planError.value = "请先分析困扰，再制定一周计划";
    return;
  }

  planError.value = "";
  planFieldErrors.value = {};
  planActionError.value = "";
  itemEditError.value = "";

  const cleanAvailableTime = availableTime.value.trim();
  const cleanPreferences = dietaryPreferences.value.trim();
  const cleanLimitations = activityLimitations.value.trim();
  const clientErrors: Record<string, string> = {};
  if (cleanAvailableTime.length > 300) {
    clientErrors.availableTime = "可用时间不能超过 300 字";
  }
  if (cleanPreferences.length > 300) {
    clientErrors.dietaryPreferences = "饮食偏好不能超过 300 字";
  }
  if (cleanLimitations.length > 300) {
    clientErrors.activityLimitations = "活动限制不能超过 300 字";
  }
  if (Object.keys(clientErrors).length > 0) {
    planFieldErrors.value = clientErrors;
    planError.value = "请检查补充条件后再生成";
    return;
  }

  const payload: WeeklyPlanInput = {
    // Only the checked state opts into the private 7-day summary.
    includeRecentSummary: includeRecentSummary.value === true,
  };
  if (cleanAvailableTime) {
    payload.availableTime = cleanAvailableTime;
  }
  if (cleanPreferences) {
    payload.dietaryPreferences = cleanPreferences;
  }
  if (cleanLimitations) {
    payload.activityLimitations = cleanLimitations;
  }

  generatingPlan.value = true;
  try {
    const created = await generateWeeklyPlan(current.id, payload);
    if (concern.value && concern.value.id === current.id) {
      concern.value = { ...concern.value, latestPlan: created };
      resetItemEdit();
      // Keep the supplementary inputs for reference but require a fresh
      // explicit opt-in before another draft may use the private summary.
      includeRecentSummary.value = false;
      statusMessage.value = "一周计划草稿已生成";
    }
  } catch (error) {
    if (error instanceof ApiError) {
      planFieldErrors.value = { ...error.fields };
      const hasFieldError = Boolean(
        error.fields.availableTime ||
          error.fields.dietaryPreferences ||
          error.fields.activityLimitations ||
          error.fields.includeRecentSummary,
      );
      planError.value = hasFieldError
        ? "请检查补充条件后再生成"
        : error.fields._ || error.message || "生成一周计划失败，请稍后重试";
    } else {
      planError.value = describeError(error, "生成一周计划失败，请稍后重试");
    }
  } finally {
    generatingPlan.value = false;
  }
}

function startEditItem(item: PlanItem): void {
  const current = plan.value;
  if (!current || current.status !== "draft") {
    return;
  }
  editingItemId.value = item.id;
  itemDraft.value = {
    category: item.category,
    title: item.title,
    details: item.details,
  };
  itemFieldErrors.value = {};
  itemEditError.value = "";
  planActionError.value = "";
}

async function savePlanItem(itemId: string): Promise<void> {
  const current = plan.value;
  if (!current || current.status !== "draft" || itemSaving.value) {
    return;
  }
  itemEditError.value = "";
  itemFieldErrors.value = {};
  statusMessage.value = "";

  const title = itemDraft.value.title.trim();
  const details = itemDraft.value.details.trim();
  const clientErrors: Record<string, string> = {};
  if (!title) {
    clientErrors.title = "请填写安排标题";
  } else if (title.length > 120) {
    clientErrors.title = "安排标题不能超过 120 字";
  }
  if (!details) {
    clientErrors.details = "请填写安排说明";
  } else if (details.length > 500) {
    clientErrors.details = "安排说明不能超过 500 字";
  }
  if (Object.keys(clientErrors).length > 0) {
    itemFieldErrors.value = clientErrors;
    itemEditError.value = "请检查安排内容后再保存";
    return;
  }

  itemSaving.value = true;
  try {
    const updated = await updatePlanItem(current.id, itemId, {
      category: itemDraft.value.category,
      title,
      details,
    });
    if (plan.value && plan.value.id === current.id) {
      const latest = plan.value;
      setPlan({
        ...latest,
        items: latest.items.map((item) =>
          item.id === itemId ? updated : item,
        ),
      });
      resetItemEdit();
      statusMessage.value = "安排已更新";
    }
  } catch (error) {
    if (error instanceof ApiError && error.code === "PLAN_ALREADY_ADOPTED") {
      await loadConcern();
      return;
    }
    if (error instanceof ApiError) {
      itemFieldErrors.value = { ...error.fields };
      const hasFieldError = Boolean(
        error.fields.category || error.fields.title || error.fields.details,
      );
      itemEditError.value = hasFieldError
        ? "请检查安排内容后再保存"
        : error.fields._ || error.message || "保存修改失败，请重试";
    } else {
      itemEditError.value = describeError(error, "保存修改失败，请重试");
    }
  } finally {
    itemSaving.value = false;
  }
}

async function removePlanItem(item: PlanItem): Promise<void> {
  const current = plan.value;
  if (
    !current ||
    current.id !== item.planId ||
    current.status !== "draft" ||
    itemSaving.value ||
    adoptingPlan.value ||
    removingItemId.value !== null ||
    editingItemId.value !== null
  ) {
    return;
  }
  if (current.items.length <= 1) {
    planActionError.value = "计划至少保留一项安排";
    return;
  }
  planActionError.value = "";
  statusMessage.value = "";
  removingItemId.value = item.id;
  try {
    await deletePlanItem(current.id, item.id);
    const latest = plan.value;
    if (latest && latest.id === current.id) {
      setPlan({
        ...latest,
        items: latest.items.filter((existing) => existing.id !== item.id),
      });
      statusMessage.value = "安排已删除";
    }
  } catch (error) {
    if (
      error instanceof ApiError &&
      (error.code === "PLAN_ALREADY_ADOPTED" || error.code === "PLAN_LAST_ITEM")
    ) {
      await loadConcern();
      return;
    }
    planActionError.value = describeError(error, "删除安排失败，请重试");
  } finally {
    removingItemId.value = null;
  }
}

async function adoptPlan(): Promise<void> {
  const current = plan.value;
  if (
    !current ||
    current.status !== "draft" ||
    itemSaving.value ||
    removingItemId.value !== null ||
    adoptingPlan.value ||
    editingItemId.value !== null
  ) {
    return;
  }
  planActionError.value = "";
  statusMessage.value = "";
  adoptingPlan.value = true;
  try {
    const result = await adoptWeeklyPlan(current.id);
    if (plan.value && plan.value.id === current.id) {
      setPlan(result.plan);
      resetItemEdit();
      statusMessage.value = result.alreadyAdopted
        ? "这份计划此前已经保存过，无需重复操作。"
        : "计划已保存为最终安排。";
    }
  } catch (error) {
    if (error instanceof ApiError && error.code === "PLAN_ALREADY_ADOPTED") {
      await loadConcern();
      return;
    }
    planActionError.value = describeError(error, "采用计划失败，请重试");
  } finally {
    adoptingPlan.value = false;
  }
}

watch(
  concernId,
  () => {
    void loadConcern();
  },
  { immediate: true },
);
</script>

<template>
  <div class="page concern-page concern-plan-page">
    <div class="page-topbar concern-topbar">
      <RouterLink
        class="back-link"
        :to="{ name: 'concern-detail', params: { id: concernId } }"
      >
        ← 返回困扰详情
      </RouterLink>
    </div>

    <div v-if="loading" class="card center-card" aria-busy="true">
      <p class="muted">正在加载困扰与计划…</p>
    </div>

    <div v-else-if="loadError" class="card center-card">
      <p class="empty-emoji" aria-hidden="true">🔌</p>
      <p class="empty-title">无法打开这份计划</p>
      <p class="muted">{{ loadError }}</p>
      <div class="concern-load-actions">
        <button type="button" class="primary" @click="loadConcern">
          重新加载
        </button>
        <RouterLink class="ghost small" :to="{ name: 'concerns' }">
          返回我的困扰
        </RouterLink>
      </div>
    </div>

    <template v-else-if="concern">
      <header class="page-head plan-page-head">
        <div>
          <p class="page-eyebrow">一周行动计划</p>
          <h2 class="page-title">{{ concern.title }}</h2>
          <p class="muted">{{ concern.description }}</p>
        </div>
      </header>

      <p v-if="statusMessage" class="concern-status" role="status">
        {{ statusMessage }}
      </p>

      <section
        v-if="!analysis"
        class="card center-card plan-no-analysis"
        aria-labelledby="plan-no-analysis-title"
      >
        <p class="empty-emoji" aria-hidden="true">🧭</p>
        <p id="plan-no-analysis-title" class="empty-title">还没有分析结果</p>
        <p class="muted">
          一周计划会根据困扰分析来拆解行动。先回到困扰详情完成分析，再回来制定计划。
        </p>
        <RouterLink
          class="primary"
          :to="{
            name: 'concern-detail',
            params: { id: concern.id },
            hash: '#concern-analysis',
          }"
        >
          去分析困扰
        </RouterLink>
      </section>

      <template v-else>
        <section
          class="card concern-section plan-builder"
          aria-labelledby="plan-builder-title"
        >
          <header class="section-head">
            <div>
              <p class="eyebrow">第二步 · 一周行动计划</p>
              <h2 id="plan-builder-title">生成一周计划</h2>
              <p class="muted">
                补充可用时间、饮食偏好和活动限制。计划先生成草稿，你可以修改或删除单项后再采用。
              </p>
            </div>
          </header>

          <form class="plan-form" novalidate @submit.prevent="submitPlan">
            <div class="plan-form-grid">
              <div class="field">
                <label class="field-label" for="plan-available-time">
                  可用时间
                </label>
                <textarea
                  id="plan-available-time"
                  v-model="availableTime"
                  rows="2"
                  maxlength="300"
                  placeholder="例如：工作日晚上 20 分钟，周末上午有空"
                  :disabled="generatingPlan"
                  :aria-invalid="Boolean(planFieldErrors.availableTime)"
                ></textarea>
                <p v-if="planFieldErrors.availableTime" class="field-error">
                  {{ planFieldErrors.availableTime }}
                </p>
              </div>

              <div class="field">
                <label class="field-label" for="plan-dietary-preferences">
                  饮食偏好
                </label>
                <textarea
                  id="plan-dietary-preferences"
                  v-model="dietaryPreferences"
                  rows="2"
                  maxlength="300"
                  placeholder="例如：少辣，多蔬菜，不吃香菜"
                  :disabled="generatingPlan"
                  :aria-invalid="Boolean(planFieldErrors.dietaryPreferences)"
                ></textarea>
                <p
                  v-if="planFieldErrors.dietaryPreferences"
                  class="field-error"
                >
                  {{ planFieldErrors.dietaryPreferences }}
                </p>
              </div>

              <div class="field">
                <label class="field-label" for="plan-activity-limitations">
                  活动限制
                </label>
                <textarea
                  id="plan-activity-limitations"
                  v-model="activityLimitations"
                  rows="2"
                  maxlength="300"
                  placeholder="例如：膝盖不适，避免跳跃或跑步"
                  :disabled="generatingPlan"
                  :aria-invalid="Boolean(planFieldErrors.activityLimitations)"
                ></textarea>
                <p
                  v-if="planFieldErrors.activityLimitations"
                  class="field-error"
                >
                  {{ planFieldErrors.activityLimitations }}
                </p>
              </div>
            </div>

            <div class="privacy-opt-in">
              <label class="checkbox-field" for="plan-include-summary">
                <input
                  id="plan-include-summary"
                  v-model="includeRecentSummary"
                  type="checkbox"
                  :disabled="generatingPlan"
                />
                <span>纳入我近 7 天的饮食和运动摘要</span>
              </label>
              <p class="hint">
                默认不勾选。只有勾选后，本次生成才会参考你本人近 7 天已确认的饮食和运动记录；摘要只属于当前匿名会话。
              </p>
              <p
                v-if="planFieldErrors.includeRecentSummary"
                class="field-error"
              >
                {{ planFieldErrors.includeRecentSummary }}
              </p>
            </div>

            <p v-if="planError" class="alert" role="alert">{{ planError }}</p>

            <div class="form-actions">
              <span class="hint">
                生成的是草稿；计划中的运动只是安排，不计入实际运动记录。
              </span>
              <button type="submit" class="primary" :disabled="generatingPlan">
                {{ generatingPlan ? "生成中…" : "制定一周计划" }}
              </button>
            </div>
          </form>
        </section>

        <section
          v-if="plan"
          class="card concern-section plan-card"
          aria-labelledby="weekly-plan-title"
        >
          <header class="plan-head">
            <div>
              <p class="eyebrow">一周计划</p>
              <h2 id="weekly-plan-title">{{ plan.title }}</h2>
            </div>
            <span
              class="status-pill"
              :class="
                plan.status === 'adopted' ? 'status-adopted' : 'status-draft'
              "
            >
              {{ plan.status === "adopted" ? "已采用" : "草稿" }}
            </span>
          </header>

          <p class="plan-summary">{{ plan.summary }}</p>

          <div
            class="plan-summary-note"
            :class="{
              'plan-summary-note--included': plan.recentSummary.included,
            }"
          >
            <template
              v-if="plan.recentSummary.included && plan.recentSummary.range"
            >
              <strong>已参考近 7 天摘要</strong>
              （{{ plan.recentSummary.range.start }} 至
              {{ plan.recentSummary.range.end }}）：
              <template v-if="plan.recentSummary.empty">
                近 7 天暂未记录饮食或运动。
              </template>
              <template v-else>
                记录 {{ plan.recentSummary.diet?.mealCount ?? 0 }} 餐、{{
                  plan.recentSummary.diet?.recordedDays ?? 0
                }}
                天饮食记录、{{
                  plan.recentSummary.activity?.activitySessions ?? 0
                }}
                次运动、累计
                {{ plan.recentSummary.activity?.activityMinutes ?? 0 }}
                分钟。
              </template>
            </template>
            <template v-else>
              <strong>未纳入近 7 天摘要</strong>：本次计划没有参考你的近期饮食与运动记录。
            </template>
          </div>
          <p v-if="plan.recentSummary.included" class="hint">
            摘要只包含已确认的记录，未记录的日子不代表没有发生。
          </p>

          <div v-if="hasPlanInputs" class="plan-input-chips">
            <span v-if="plan.inputs.availableTime">
              <b>可用时间</b>{{ plan.inputs.availableTime }}
            </span>
            <span v-if="plan.inputs.dietaryPreferences">
              <b>饮食偏好</b>{{ plan.inputs.dietaryPreferences }}
            </span>
            <span v-if="plan.inputs.activityLimitations">
              <b>活动限制</b>{{ plan.inputs.activityLimitations }}
            </span>
          </div>

          <ol class="plan-items">
            <li
              v-for="(item, index) in plan.items"
              :key="item.id"
              class="plan-item"
            >
              <form
                v-if="editingItemId === item.id"
                class="plan-item-edit"
                novalidate
                @submit.prevent="savePlanItem(item.id)"
              >
                <div class="field">
                  <label class="field-label" :for="`item-category-${item.id}`">
                    安排类别
                  </label>
                  <select
                    :id="`item-category-${item.id}`"
                    v-model="itemDraft.category"
                    :disabled="itemSaving"
                  >
                    <option
                      v-for="option in PLAN_CATEGORY_OPTIONS"
                      :key="option.value"
                      :value="option.value"
                    >
                      {{ option.label }}
                    </option>
                  </select>
                  <p v-if="itemFieldErrors.category" class="field-error">
                    {{ itemFieldErrors.category }}
                  </p>
                </div>
                <div class="field">
                  <label class="field-label" :for="`item-title-${item.id}`">
                    安排标题
                  </label>
                  <input
                    :id="`item-title-${item.id}`"
                    v-model="itemDraft.title"
                    maxlength="120"
                    :disabled="itemSaving"
                    :aria-invalid="Boolean(itemFieldErrors.title)"
                  />
                  <p v-if="itemFieldErrors.title" class="field-error">
                    {{ itemFieldErrors.title }}
                  </p>
                </div>
                <div class="field">
                  <label class="field-label" :for="`item-details-${item.id}`">
                    安排说明
                  </label>
                  <textarea
                    :id="`item-details-${item.id}`"
                    v-model="itemDraft.details"
                    rows="3"
                    maxlength="500"
                    :disabled="itemSaving"
                    :aria-invalid="Boolean(itemFieldErrors.details)"
                  ></textarea>
                  <p v-if="itemFieldErrors.details" class="field-error">
                    {{ itemFieldErrors.details }}
                  </p>
                </div>
                <p v-if="itemEditError" class="alert" role="alert">
                  {{ itemEditError }}
                </p>
                <div class="plan-item-actions">
                  <button
                    type="button"
                    class="ghost small"
                    :disabled="itemSaving"
                    @click="resetItemEdit"
                  >
                    取消
                  </button>
                  <button
                    type="submit"
                    class="primary small"
                    :disabled="itemSaving"
                  >
                    {{ itemSaving ? "保存中…" : "保存修改" }}
                  </button>
                </div>
              </form>

              <template v-else>
                <div class="plan-item-head">
                  <span
                    class="plan-category"
                    :class="`plan-category--${item.category}`"
                  >
                    {{ planCategoryLabel(item.category) }}
                  </span>
                  <span class="plan-item-index">安排 {{ index + 1 }}</span>
                </div>
                <h3 class="plan-item-title">{{ item.title }}</h3>
                <p class="plan-item-details">{{ item.details }}</p>
                <div v-if="plan.status === 'draft'" class="plan-item-actions">
                  <button
                    type="button"
                    class="link"
                    :disabled="planBusy"
                    @click="startEditItem(item)"
                  >
                    修改
                  </button>
                  <button
                    type="button"
                    class="link danger"
                    :disabled="planBusy || plan.items.length <= 1"
                    :title="
                      plan.items.length <= 1
                        ? '计划至少保留一项安排'
                        : undefined
                    "
                    @click="removePlanItem(item)"
                  >
                    {{ removingItemId === item.id ? "删除中…" : "删除" }}
                  </button>
                </div>
              </template>
            </li>
          </ol>

          <p
            v-if="plan.status === 'draft' && plan.items.length <= 1"
            class="hint"
          >
            计划至少保留一项安排。
          </p>

          <ul v-if="plan.caveats.length > 0" class="plan-caveats">
            <li v-for="(caveat, index) in plan.caveats" :key="index">
              {{ caveat }}
            </li>
          </ul>
          <p class="plan-disclaimer">{{ plan.disclaimer }}</p>

          <footer class="plan-footer">
            <template v-if="plan.status === 'draft'">
              <p class="hint">
                采用后计划会保存为最终安排，不能再修改或删除单项；计划中的运动只是安排，不计入实际运动记录。
              </p>
              <p v-if="planActionError" class="alert" role="alert">
                {{ planActionError }}
              </p>
              <button
                type="button"
                class="primary"
                :disabled="adoptingPlan || planBusy || plan.items.length === 0"
                @click="adoptPlan"
              >
                {{ adoptingPlan ? "采用中…" : "采用计划" }}
              </button>
            </template>
            <div v-else class="adopted-note" role="status">
              <strong>最终安排</strong>
              <span>
                这份计划已经保存，不能再修改或删除单项。计划中的运动只是安排，不计入实际运动记录。
              </span>
            </div>
          </footer>
        </section>
      </template>
    </template>
  </div>
</template>
