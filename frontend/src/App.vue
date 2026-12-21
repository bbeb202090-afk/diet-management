<script setup lang="ts">
/*
 * Layout patterns (stat cards and responsive breakpoints) adapted from
 * PrimeVue Sakai Vue, Dashboard.vue — https://github.com/primefaces/sakai-vue
 * Copyright (c) 2018-2022 PrimeTek, released under the MIT License.
 * See THIRD_PARTY_NOTICES.md for the full license text.
 */
import { onBeforeUnmount, onMounted } from "vue";
import { RouterLink, RouterView, useRoute } from "vue-router";
import NavIcon from "./components/NavIcon.vue";
import { useAppSession } from "./state/session";
import { clearToast, useToast } from "./state/toast";

type NavItem = {
  to: string;
  icon: "home" | "meals" | "activities" | "concerns" | "reports";
  sideLabel: string;
  bottomLabel: string;
  hint: string;
};

const NAV_ITEMS: NavItem[] = [
  { to: "/", icon: "home", sideLabel: "今日概览", bottomLabel: "首页", hint: "今日摘要与快捷入口" },
  { to: "/meals", icon: "meals", sideLabel: "饮食记录", bottomLabel: "饮食", hint: "按日期查看每一餐" },
  { to: "/activities", icon: "activities", sideLabel: "运动记录", bottomLabel: "运动", hint: "记录运动与时长" },
  { to: "/concerns", icon: "concerns", sideLabel: "我的困扰", bottomLabel: "困扰", hint: "梳理困扰并制定计划" },
  { to: "/reports", icon: "reports", sideLabel: "报告", bottomLabel: "报告", hint: "周报与月报联合解读" },
];

const route = useRoute();
const { user, loading, bootError, bootstrap } = useAppSession();
const { toastMessage } = useToast();

// Explicit section check: RouterLink's default active class would not keep
// /meals highlighted while on its child route /meals/new.
function isSectionActive(path: string): boolean {
  if (path === "/") {
    return route.path === "/";
  }
  return route.path === path || route.path.startsWith(`${path}/`);
}

onMounted(() => {
  void bootstrap();
});

onBeforeUnmount(() => {
  clearToast();
});
</script>

<template>
  <div class="app-shell app-shell--multipage">
    <aside class="sidebar">
      <div class="brand sidebar-brand">
        <span class="brand-mark" aria-hidden="true">🍚</span>
        <div class="brand-copy">
          <h1>饮食记录</h1>
          <p>估填份量，按日回看</p>
        </div>
      </div>

      <nav class="sidebar-nav" aria-label="侧边导航">
        <RouterLink
          v-for="item in NAV_ITEMS"
          :key="item.to"
          :to="item.to"
          custom
          v-slot="{ href, navigate }"
        >
          <a
            :href="href"
            class="side-link"
            :class="{ active: isSectionActive(item.to) }"
            :aria-current="isSectionActive(item.to) ? 'page' : undefined"
            @click="navigate"
          >
            <NavIcon :name="item.icon" />
            <span class="side-link-copy">
              <strong>{{ item.sideLabel }}</strong>
              <small>{{ item.hint }}</small>
            </span>
          </a>
        </RouterLink>
      </nav>

      <div class="sidebar-foot">
        <p class="sidebar-note">
          没有营养数据的食物由文本 Agent 估算；运动消耗按动作类型、强度与时长用 MET 估算（默认体重 60kg），仅参考。
        </p>
        <span v-if="user" class="tag">{{ user.timeZone }}</span>
      </div>
    </aside>

    <div class="app-frame">
      <header class="mobile-topbar">
        <div class="brand">
          <span class="brand-mark" aria-hidden="true">🍚</span>
          <div class="brand-copy">
            <h1>饮食记录</h1>
            <p>估填份量，按日回看</p>
          </div>
        </div>
        <span v-if="user" class="tag">{{ user.timeZone }}</span>
      </header>

      <main class="app-main">
        <div v-if="loading" class="card center-card" aria-busy="true">
          <p class="muted">正在准备会话…</p>
        </div>

        <div v-else-if="bootError" class="card center-card">
          <p class="empty-emoji" aria-hidden="true">🔌</p>
          <p class="empty-title">无法连接后端</p>
          <p class="muted">{{ bootError }}</p>
          <button type="button" class="primary" @click="bootstrap(true)">
            重新加载
          </button>
        </div>

        <RouterView v-else />
      </main>

      <footer class="footer">
        没有营养数据的食物由文本 Agent 估算；运动消耗按动作类型、强度与时长用 MET 估算（默认体重 60kg），仅参考，不代表实测消耗。历史记录中仍无营养数据的明细保持未知、不按 0 计。照片识别只生成草稿，确认后才写入当天记录。困扰分析与一周计划仅供参考，不构成医疗或心理诊断建议；计划中的运动只是安排，不计入实际运动记录。
      </footer>
    </div>

    <nav class="bottom-nav" aria-label="底部导航">
      <RouterLink
        v-for="item in NAV_ITEMS"
        :key="item.to"
        :to="item.to"
        custom
        v-slot="{ href, navigate }"
      >
        <a
          :href="href"
          class="bottom-link"
          :class="{ active: isSectionActive(item.to) }"
          :aria-current="isSectionActive(item.to) ? 'page' : undefined"
          @click="navigate"
        >
          <NavIcon :name="item.icon" />
          <span>{{ item.bottomLabel }}</span>
        </a>
      </RouterLink>
    </nav>

    <div v-if="toastMessage" class="toast" role="status" aria-live="polite">
      {{ toastMessage }}
    </div>
  </div>
</template>
