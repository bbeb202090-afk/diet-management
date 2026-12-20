<script setup lang="ts">
defineProps<{
  name: "home" | "meals" | "activities" | "concerns" | "reports";
}>();
</script>

<template>
  <svg
    v-if="name === 'home'"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="1.9"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <path d="M4 10.5 12 4l8 6.5" />
    <path d="M6 9.5V20h12V9.5" />
    <path d="M10 20v-5h4v5" />
  </svg>

  <svg
    v-else-if="name === 'meals'"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="1.9"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <path d="M6 3v5a2 2 0 0 0 4 0V3" />
    <path d="M8 3v18" />
    <path
      d="M16 3c-1.4 1.8-2 3.8-2 5.8 0 1.3.8 2.2 2 2.2s2-.9 2-2.2C18 6.8 17.4 4.8 16 3Z"
    />
    <path d="M16 11v10" />
  </svg>

  <svg
    v-else-if="name === 'activities'"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="1.9"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <circle cx="12" cy="13" r="8" />
    <path d="M12 9v4l2.6 1.6" />
    <path d="M9 2h6" />
  </svg>

  <svg
    v-else-if="name === 'concerns'"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="1.9"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <path d="M4 5.5A2.5 2.5 0 0 1 6.5 3h11A2.5 2.5 0 0 1 20 5.5v8a2.5 2.5 0 0 1-2.5 2.5H9l-5 4z" />
    <path d="M8 8h8M8 11.5h5" />
  </svg>

  <svg
    v-else
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="1.9"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <path d="M4 20h16" />
    <rect x="6" y="11" width="3" height="6" rx="1" />
    <rect x="10.5" y="7" width="3" height="10" rx="1" />
    <rect x="15" y="4" width="3" height="13" rx="1" />
  </svg>
</template>
