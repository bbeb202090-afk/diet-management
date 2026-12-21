import { createRouter, createWebHistory } from "vue-router";
import ActivitiesView from "../views/ActivitiesView.vue";
import ConcernDetailView from "../views/ConcernDetailView.vue";
import ConcernPlanView from "../views/ConcernPlanView.vue";
import ConcernsView from "../views/ConcernsView.vue";
import HomeView from "../views/HomeView.vue";
import MealEditView from "../views/MealEditView.vue";
import MealNewView from "../views/MealNewView.vue";
import MealsView from "../views/MealsView.vue";
import ReportsView from "../views/ReportsView.vue";

const router = createRouter({
  // History mode: every page has its own path and query string. The Vite dev
  // server (and any production static host) must fall back to index.html for
  // non-root paths so refresh and direct visits work.
  history: createWebHistory(import.meta.env.BASE_URL),
  routes: [
    {
      path: "/",
      name: "home",
      component: HomeView,
      meta: { title: "今日概览" },
    },
    {
      path: "/meals",
      name: "meals",
      component: MealsView,
      meta: { title: "饮食记录" },
    },
    {
      path: "/meals/new",
      name: "meal-new",
      component: MealNewView,
      meta: { title: "记一餐" },
    },
    {
      path: "/meals/:id/edit",
      name: "meal-edit",
      component: MealEditView,
      meta: { title: "修改餐食" },
    },
    {
      path: "/activities",
      name: "activities",
      component: ActivitiesView,
      meta: { title: "运动记录" },
    },
    {
      path: "/concerns",
      name: "concerns",
      component: ConcernsView,
      meta: { title: "我的困扰" },
    },
    {
      path: "/concerns/:id",
      name: "concern-detail",
      component: ConcernDetailView,
      meta: { title: "困扰详情" },
    },
    {
      path: "/concerns/:id/plan",
      name: "concern-plan",
      component: ConcernPlanView,
      meta: { title: "一周计划" },
    },
    {
      path: "/reports",
      name: "reports",
      component: ReportsView,
      meta: { title: "报告" },
    },
    {
      path: "/:pathMatch(.*)*",
      redirect: "/",
    },
  ],
  scrollBehavior(to, from, savedPosition) {
    if (savedPosition) {
      return savedPosition;
    }
    if (to.hash) {
      return { el: to.hash, top: 16 };
    }
    if (to.path === from.path && to.name === from.name) {
      // Query-only changes (date / report period / entry mode) keep the
      // scroll position instead of jumping to the top of the page.
      return false;
    }
    return { top: 0 };
  },
});

router.afterEach((to) => {
  const title = typeof to.meta.title === "string" ? to.meta.title : "";
  document.title = title ? `${title} · 饮食管理` : "饮食管理";
});

export default router;
