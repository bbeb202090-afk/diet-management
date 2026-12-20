<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { RouterLink, useRoute, useRouter } from "vue-router";
import {
  analyzeConcern,
  deleteConcern,
  getConcern,
  updateConcern,
  type ConcernDetail,
} from "../api/concerns";
import { ApiError } from "../api/meals";
import { formatDateTimeShort } from "../utils/date";

const route = useRoute();
const router = useRouter();
const concernId = computed(() => {
  const raw = route.params.id;
  return Array.isArray(raw) ? (raw[0] ?? "") : (raw ?? "");
});

const concern = ref<ConcernDetail | null>(null);
const loading = ref(true);
const loadError = ref("");
let loadToken = 0;

const editingConcern = ref(false);
const editTitle = ref("");
const editDescription = ref("");
const editFieldErrors = ref<Record<string, string>>({});
const concernEditError = ref("");
const savingConcern = ref(false);

const confirmingDelete = ref(false);
const deletingConcern = ref(false);
const concernDeleteError = ref("");

const analyzing = ref(false);
const analysisError = ref("");
const statusMessage = ref("");

const analysis = computed(() => concern.value?.latestAnalysis ?? null);

function describeError(error: unknown, fallback: string): string {
  if (error instanceof ApiError) {
    if (error.status === 401) {
      return "会话已失效，请刷新页面后重试。";
    }
    return error.message || fallback;
  }
  return error instanceof Error && error.message ? error.message : fallback;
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
    editingConcern.value = false;
    editFieldErrors.value = {};
    concernEditError.value = "";
    confirmingDelete.value = false;
    concernDeleteError.value = "";
    analysisError.value = "";
    statusMessage.value = "";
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

// ---------------------------------------------------------------------------
// Concern edit / delete
// ---------------------------------------------------------------------------

function startEditConcern(): void {
  const current = concern.value;
  if (!current) {
    return;
  }
  editTitle.value = current.title;
  editDescription.value = current.description;
  editingConcern.value = true;
  confirmingDelete.value = false;
  editFieldErrors.value = {};
  concernEditError.value = "";
  concernDeleteError.value = "";
}

function cancelEditConcern(): void {
  editingConcern.value = false;
  editFieldErrors.value = {};
  concernEditError.value = "";
}

async function saveConcernEdit(): Promise<void> {
  const current = concern.value;
  if (!current || savingConcern.value) {
    return;
  }
  concernEditError.value = "";
  editFieldErrors.value = {};

  const title = editTitle.value.trim();
  const description = editDescription.value.trim();
  const clientErrors: Record<string, string> = {};
  if (!title) {
    clientErrors.title = "请填写困扰标题";
  } else if (title.length > 120) {
    clientErrors.title = "标题不能超过 120 字";
  }
  if (!description) {
    clientErrors.description = "请填写困扰描述";
  } else if (description.length > 2000) {
    clientErrors.description = "描述不能超过 2000 字";
  }
  if (Object.keys(clientErrors).length > 0) {
    editFieldErrors.value = clientErrors;
    concernEditError.value = "请检查标题和描述后再保存";
    return;
  }

  savingConcern.value = true;
  try {
    const updated = await updateConcern(current.id, { title, description });
    if (concern.value && concern.value.id === current.id) {
      concern.value = updated;
      editingConcern.value = false;
      statusMessage.value = "困扰信息已更新";
    }
  } catch (error) {
    if (error instanceof ApiError) {
      editFieldErrors.value = { ...error.fields };
      const hasFieldError = Boolean(
        error.fields.title || error.fields.description,
      );
      concernEditError.value = hasFieldError
        ? "请检查标题和描述后再保存"
        : describeError(error, "保存困扰失败，请重试");
    } else {
      concernEditError.value = describeError(error, "保存困扰失败，请重试");
    }
  } finally {
    savingConcern.value = false;
  }
}

function askDeleteConcern(): void {
  confirmingDelete.value = true;
  concernDeleteError.value = "";
}

function cancelDeleteConcern(): void {
  confirmingDelete.value = false;
  concernDeleteError.value = "";
}

async function confirmDeleteConcern(): Promise<void> {
  const current = concern.value;
  if (!current || deletingConcern.value) {
    return;
  }
  deletingConcern.value = true;
  concernDeleteError.value = "";
  try {
    await deleteConcern(current.id);
    await router.push({ name: "concerns" });
  } catch (error) {
    confirmingDelete.value = false;
    concernDeleteError.value = describeError(error, "删除困扰失败，请重试");
  } finally {
    deletingConcern.value = false;
  }
}

// ---------------------------------------------------------------------------
// Text Agent: analysis
// ---------------------------------------------------------------------------

async function runAnalysis(): Promise<void> {
  const current = concern.value;
  if (!current || analyzing.value) {
    return;
  }
  analyzing.value = true;
  analysisError.value = "";
  statusMessage.value = "";
  try {
    const result = await analyzeConcern(current.id);
    if (concern.value && concern.value.id === current.id) {
      concern.value = { ...concern.value, latestAnalysis: result };
      statusMessage.value = "分析结果已保存";
    }
  } catch (error) {
    analysisError.value = describeError(error, "困扰分析失败，请稍后重试");
  } finally {
    analyzing.value = false;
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
  <div class="concern-page">
    <div class="concern-topbar">
      <RouterLink class="back-link" :to="{ name: 'concerns' }">
        ← 返回我的困扰
      </RouterLink>
    </div>

    <div v-if="loading" class="card center-card" aria-busy="true">
      <p class="muted">正在加载困扰详情…</p>
    </div>

    <div v-else-if="loadError" class="card center-card">
      <p class="empty-emoji" aria-hidden="true">🔌</p>
      <p class="empty-title">无法打开这个困扰</p>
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
      <section class="card concern-header-card">
        <form
          v-if="editingConcern"
          class="concern-edit-form"
          novalidate
          @submit.prevent="saveConcernEdit"
        >
          <p class="eyebrow">编辑困扰</p>
          <div class="field">
            <label class="field-label" for="concern-edit-title">困扰标题</label>
            <input
              id="concern-edit-title"
              v-model="editTitle"
              maxlength="120"
              :disabled="savingConcern"
              :aria-invalid="Boolean(editFieldErrors.title)"
            />
            <p v-if="editFieldErrors.title" class="field-error">
              {{ editFieldErrors.title }}
            </p>
          </div>
          <div class="field">
            <label class="field-label" for="concern-edit-description">
              困扰描述
            </label>
            <textarea
              id="concern-edit-description"
              v-model="editDescription"
              rows="5"
              maxlength="2000"
              :disabled="savingConcern"
              :aria-invalid="Boolean(editFieldErrors.description)"
            ></textarea>
            <p v-if="editFieldErrors.description" class="field-error">
              {{ editFieldErrors.description }}
            </p>
          </div>
          <p v-if="concernEditError" class="alert" role="alert">
            {{ concernEditError }}
          </p>
          <div class="concern-edit-actions">
            <button
              type="button"
              class="ghost small"
              :disabled="savingConcern"
              @click="cancelEditConcern"
            >
              取消
            </button>
            <button type="submit" class="primary" :disabled="savingConcern">
              {{ savingConcern ? "保存中…" : "保存困扰" }}
            </button>
          </div>
        </form>

        <template v-else>
          <div class="concern-head">
            <div class="concern-head-copy">
              <p class="eyebrow">我的困扰</p>
              <h2>{{ concern.title }}</h2>
              <p class="concern-description">{{ concern.description }}</p>
            </div>
            <div class="concern-head-actions">
              <button
                type="button"
                class="ghost small"
                @click="startEditConcern"
              >
                编辑困扰
              </button>
              <button
                type="button"
                class="ghost small danger-ghost"
                @click="askDeleteConcern"
              >
                删除困扰
              </button>
            </div>
          </div>
          <p class="concern-meta">
            最近更新：{{ formatDateTimeShort(concern.updatedAt) }}
            <template v-if="analysis">
              · 分析已保存于 {{ formatDateTimeShort(analysis.createdAt) }}
            </template>
          </p>

          <div v-if="confirmingDelete" class="confirm-box" role="alertdialog">
            <p>
              删除后，这个困扰的分析结果和一周计划也会一起删除，且无法恢复。
            </p>
            <div class="confirm-actions">
              <button
                type="button"
                class="ghost small"
                :disabled="deletingConcern"
                @click="cancelDeleteConcern"
              >
                取消
              </button>
              <button
                type="button"
                class="btn-danger"
                :disabled="deletingConcern"
                @click="confirmDeleteConcern"
              >
                {{ deletingConcern ? "删除中…" : "确认删除" }}
              </button>
            </div>
          </div>
          <p v-if="concernDeleteError" class="alert" role="alert">
            {{ concernDeleteError }}
          </p>
        </template>
      </section>

      <p v-if="statusMessage" class="concern-status" role="status">
        {{ statusMessage }}
      </p>

      <section
        id="concern-analysis"
        class="card concern-section analysis-section"
        aria-labelledby="concern-analysis-title"
      >
        <header class="section-head">
          <div>
            <p class="eyebrow">第一步 · 文字分析</p>
            <h2 id="concern-analysis-title">困扰分析</h2>
            <p class="muted">
              根据你的文字描述，给出可能的影响因素和可以尝试的小行动，结果会保存下来。
            </p>
          </div>
          <button
            type="button"
            class="primary analysis-button"
            :disabled="analyzing"
            @click="runAnalysis"
          >
            {{ analyzing ? "分析中…" : "分析困扰" }}
          </button>
        </header>

        <div v-if="analysisError" class="analysis-error" role="alert">
          <p>{{ analysisError }}</p>
          <button
            type="button"
            class="ghost small"
            :disabled="analyzing"
            @click="runAnalysis"
          >
            重试分析
          </button>
        </div>

        <div v-if="!analysis" class="analysis-empty">
          <p class="empty-title">还没有分析结果</p>
          <p class="muted">
            点击“分析困扰”，模型会先给出可能因素与可尝试行动；失败时不会保存半成品，可以直接重试。
          </p>
        </div>

        <article v-else class="analysis-result">
          <p class="analysis-summary">{{ analysis.summary }}</p>

          <div class="analysis-grid">
            <section class="analysis-block">
              <h3>可能的影响因素</h3>
              <ol class="analysis-list">
                <li
                  v-for="(factor, index) in analysis.factors"
                  :key="`${factor.title}-${index}`"
                >
                  <strong>{{ factor.title }}</strong>
                  <p>{{ factor.explanation }}</p>
                </li>
              </ol>
            </section>

            <section class="analysis-block analysis-block--actions">
              <h3>可以尝试的行动</h3>
              <ol class="analysis-list">
                <li
                  v-for="(action, index) in analysis.actions"
                  :key="`${action.title}-${index}`"
                >
                  <strong>{{ action.title }}</strong>
                  <p>{{ action.suggestion }}</p>
                </li>
              </ol>
            </section>
          </div>

          <ul v-if="analysis.caveats.length > 0" class="report-caveats">
            <li v-for="(caveat, index) in analysis.caveats" :key="index">
              {{ caveat }}
            </li>
          </ul>
          <p class="report-disclaimer">
            {{ analysis.disclaimer }}
            <span v-if="analysis.modelName">
              · 模型：{{ analysis.modelName }}
            </span>
          </p>
        </article>
      </section>

      <section
        v-if="analysis"
        class="card concern-next-step"
        aria-labelledby="concern-plan-entry-title"
      >
        <div class="concern-next-copy">
          <p class="eyebrow">第二步 · 一周行动计划</p>
          <h2 id="concern-plan-entry-title">
            {{
              concern.latestPlan
                ? "查看或继续调整一周计划"
                : "根据分析制定一周计划"
            }}
          </h2>
          <p class="muted">
            <template v-if="concern.latestPlan">
              已有一份{{
                concern.latestPlan.status === "adopted" ? "已采用" : "草稿"
              }}计划「{{ concern.latestPlan.title }}」。前往计划页查看、修改单项或采用。
            </template>
            <template v-else>
              在独立的计划页补充可用时间、饮食偏好和活动限制，生成可修改的草稿；只有主动勾选才会纳入你本人近 7 天的摘要。
            </template>
          </p>
        </div>
        <RouterLink
          class="primary concern-next-link"
          :to="{ name: 'concern-plan', params: { id: concern.id } }"
        >
          {{ concern.latestPlan ? "查看一周计划" : "制定一周计划" }}
        </RouterLink>
      </section>
    </template>
  </div>
</template>
