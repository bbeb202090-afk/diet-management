<script setup lang="ts">
import { onMounted, ref } from "vue";
import { RouterLink, useRouter } from "vue-router";
import {
  createConcern,
  listConcerns,
  type ConcernSummary,
} from "../api/concerns";
import { ApiError } from "../api/meals";
import { formatDateTimeShort } from "../utils/date";

const router = useRouter();

const concerns = ref<ConcernSummary[]>([]);
const loading = ref(true);
const loadError = ref("");

const title = ref("");
const description = ref("");
const creating = ref(false);
const formError = ref("");
const fieldErrors = ref<Record<string, string>>({});

let loadToken = 0;

function statusLabel(concern: ConcernSummary): string {
  if (concern.latestPlan) {
    return concern.latestPlan.status === "adopted" ? "已采用计划" : "草稿计划";
  }
  return concern.latestAnalysisAt ? "已分析" : "待分析";
}

function statusClass(concern: ConcernSummary): string {
  if (concern.latestPlan) {
    return concern.latestPlan.status === "adopted"
      ? "status-adopted"
      : "status-draft";
  }
  return concern.latestAnalysisAt ? "status-analyzed" : "status-idle";
}

async function loadConcerns(): Promise<void> {
  const token = ++loadToken;
  loading.value = true;
  loadError.value = "";
  try {
    const list = await listConcerns();
    if (token !== loadToken) {
      return;
    }
    concerns.value = list;
  } catch (error) {
    if (token !== loadToken) {
      return;
    }
    loadError.value =
      error instanceof Error && error.message
        ? error.message
        : "困扰列表加载失败，请稍后重试";
  } finally {
    if (token === loadToken) {
      loading.value = false;
    }
  }
}

function applyCreateError(error: unknown): void {
  if (!(error instanceof ApiError)) {
    formError.value = "网络异常，请稍后重试";
    return;
  }
  if (error.status === 401) {
    formError.value = "会话已失效，请刷新页面后重试。";
    return;
  }
  fieldErrors.value = { ...error.fields };
  const hasFieldError = Boolean(error.fields.title || error.fields.description);
  formError.value = hasFieldError
    ? "请检查标题和描述后再添加"
    : error.message || "添加困扰失败，请重试";
}

async function submitCreate(): Promise<void> {
  if (creating.value) {
    return;
  }
  formError.value = "";
  fieldErrors.value = {};

  const cleanTitle = title.value.trim();
  const cleanDescription = description.value.trim();
  const clientErrors: Record<string, string> = {};
  if (!cleanTitle) {
    clientErrors.title = "请填写困扰标题";
  } else if (cleanTitle.length > 120) {
    clientErrors.title = "标题不能超过 120 字";
  }
  if (!cleanDescription) {
    clientErrors.description = "请填写困扰描述";
  } else if (cleanDescription.length > 2000) {
    clientErrors.description = "描述不能超过 2000 字";
  }
  if (Object.keys(clientErrors).length > 0) {
    fieldErrors.value = clientErrors;
    return;
  }

  creating.value = true;
  try {
    const created = await createConcern({
      title: cleanTitle,
      description: cleanDescription,
    });
    await router.push({
      name: "concern-detail",
      params: { id: created.id },
    });
  } catch (error) {
    applyCreateError(error);
  } finally {
    creating.value = false;
  }
}

onMounted(loadConcerns);
</script>

<template>
  <div class="page concerns-page">
    <section class="card concerns-hero">
      <p class="eyebrow">我的困扰</p>
      <h2>把困扰写下来，再拆成可以尝试的小行动</h2>
      <p class="muted">
        这里只保存你主动写下的文字。分析结果和一周计划仅用于自我梳理与行动参考，不构成医疗或心理诊断建议。
      </p>
    </section>

    <div class="concerns-layout">
      <section
        class="card concern-create-card"
        aria-labelledby="concern-create-title"
      >
        <header class="card-head">
          <div>
            <h2 id="concern-create-title">添加困扰</h2>
            <p class="muted">用几句话写下最近在意的事，越具体越容易看清。</p>
          </div>
        </header>

        <form novalidate @submit.prevent="submitCreate">
          <div class="field">
            <label class="field-label" for="concern-title">困扰标题</label>
            <input
              id="concern-title"
              v-model="title"
              maxlength="120"
              placeholder="例如：晚饭后总想吃零食"
              :disabled="creating"
              :aria-invalid="Boolean(fieldErrors.title)"
            />
            <p v-if="fieldErrors.title" class="field-error">
              {{ fieldErrors.title }}
            </p>
          </div>

          <div class="field">
            <label class="field-label" for="concern-description">
              困扰描述
            </label>
            <textarea
              id="concern-description"
              v-model="description"
              rows="5"
              maxlength="2000"
              placeholder="例如：晚饭后坐在沙发上看剧时，经常想吃甜食或薯片，第二天又有点后悔。"
              :disabled="creating"
              :aria-invalid="Boolean(fieldErrors.description)"
            ></textarea>
            <p v-if="fieldErrors.description" class="field-error">
              {{ fieldErrors.description }}
            </p>
          </div>

          <p v-if="formError" class="alert" role="alert">{{ formError }}</p>

          <div class="form-actions">
            <span class="hint">内容只属于当前匿名会话</span>
            <button type="submit" class="primary" :disabled="creating">
              {{ creating ? "添加中…" : "添加困扰" }}
            </button>
          </div>
        </form>
      </section>

      <section class="card concern-index" aria-labelledby="concern-list-title">
        <header class="card-head">
          <div>
            <h2 id="concern-list-title">已记录的困扰</h2>
            <p class="muted">点击任意困扰，查看分析并在计划页制定一周计划。</p>
          </div>
          <span class="pill">{{ concerns.length }} 条</span>
        </header>

        <div v-if="loading" class="concern-list-state" aria-busy="true">
          正在加载困扰…
        </div>

        <div v-else-if="loadError" class="concern-list-state concern-list-error">
          <p role="alert">{{ loadError }}</p>
          <button type="button" class="ghost small" @click="loadConcerns">
            重新加载
          </button>
        </div>

        <div v-else-if="concerns.length === 0" class="concern-list-state">
          <p class="empty-emoji" aria-hidden="true">🗒️</p>
          <p class="empty-title">还没有记录困扰</p>
          <p class="muted">在左侧写下第一件想梳理的事，随后可以分析它并制定一周计划。</p>
        </div>

        <ul v-else class="concern-cards">
          <li v-for="concern in concerns" :key="concern.id">
            <RouterLink
              class="concern-card"
              :to="{ name: 'concern-detail', params: { id: concern.id } }"
            >
              <div class="concern-card-head">
                <h3>{{ concern.title }}</h3>
                <span class="status-pill" :class="statusClass(concern)">
                  {{ statusLabel(concern) }}
                </span>
              </div>
              <p class="concern-card-desc">{{ concern.description }}</p>
              <p class="concern-card-meta">
                <span>更新于 {{ formatDateTimeShort(concern.updatedAt) }}</span>
                <span v-if="concern.latestPlan">
                  最新计划：{{ concern.latestPlan.title }}
                </span>
                <span v-else-if="concern.latestAnalysisAt">
                  已保存分析结果，尚未制定计划
                </span>
                <span v-else>尚未分析</span>
              </p>
            </RouterLink>
          </li>
        </ul>

        <p
          v-if="!loading && !loadError && concerns.length > 0"
          class="concern-index-foot"
        >
          <span>共 {{ concerns.length }} 条困扰</span>
          <span>内容只属于当前匿名会话，分析与计划仅供参考</span>
        </p>
      </section>
    </div>
  </div>
</template>
