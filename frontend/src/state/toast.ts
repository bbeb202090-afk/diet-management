import { ref } from "vue";

// A single toast lives in the shared layout so a save on a form page can show
// its confirmation after navigating back to the list page.
const toastMessage = ref("");
let toastTimer: number | undefined;

export function showToast(message: string, duration = 2600): void {
  toastMessage.value = message;
  if (toastTimer !== undefined) {
    window.clearTimeout(toastTimer);
  }
  toastTimer = window.setTimeout(() => {
    toastMessage.value = "";
    toastTimer = undefined;
  }, duration);
}

export function clearToast(): void {
  toastMessage.value = "";
  if (toastTimer !== undefined) {
    window.clearTimeout(toastTimer);
    toastTimer = undefined;
  }
}

export function useToast() {
  return { toastMessage, showToast, clearToast };
}
