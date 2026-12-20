import { ref } from "vue";
import {
  ensureSession,
  getFoods,
  type Food,
  type SessionUser,
} from "../api/meals";
import { browserTimeZone } from "../utils/date";

// One anonymous session per browser tab load: the cookie survives refreshes
// and direct visits to any page, while the in-memory catalogue is fetched once.
const user = ref<SessionUser | null>(null);
const foods = ref<Food[]>([]);
const loading = ref(true);
const bootError = ref("");
let ready = false;
let inflight: Promise<void> | null = null;

async function bootstrap(force = false): Promise<void> {
  if (ready && !force) {
    return;
  }
  if (inflight && !force) {
    return inflight;
  }

  loading.value = true;
  bootError.value = "";

  inflight = (async () => {
    try {
      const session = await ensureSession(browserTimeZone());
      user.value = session.user;
      foods.value = await getFoods();
      ready = true;
    } catch (error) {
      ready = false;
      bootError.value =
        error instanceof Error && error.message
          ? error.message
          : "无法连接后端，请稍后重试";
    } finally {
      loading.value = false;
      inflight = null;
    }
  })();

  return inflight;
}

export function useAppSession() {
  return { user, foods, loading, bootError, bootstrap };
}
