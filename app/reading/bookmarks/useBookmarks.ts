import { computed, onMounted, onUnmounted, ref, shallowRef, type Ref } from "vue";
import { fetchBookmarks, type Bookmark } from "./client";

export const INITIAL_COUNT = 5;
const PAGE_SIZE = 10;
const TIMEOUT_MS = 8000;
const PRELOAD_DISTANCE = "0px 0px 200px";

export function useBookmarks(section: Ref<HTMLElement | null>) {
  const status = ref<"waiting" | "loading" | "ready" | "error">("waiting");
  const items = shallowRef<Bookmark[]>([]);
  const count = ref(INITIAL_COUNT);
  const visible = computed(() => items.value.slice(0, count.value));
  const hasMore = computed(() => count.value < items.value.length);
  const showMore = () => {
    count.value += PAGE_SIZE;
  };
  let observer: IntersectionObserver | undefined;
  let request: AbortController | undefined;

  async function load() {
    observer?.disconnect();
    if (status.value === "loading") return;
    status.value = "loading";
    const controller = new AbortController();
    request = controller;
    const timer = window.setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
      items.value = await fetchBookmarks(controller.signal);
      status.value = "ready";
    } catch {
      status.value = "error";
    } finally {
      window.clearTimeout(timer);
      request = undefined;
    }
  }
  onMounted(() => {
    if (!window.IntersectionObserver || !section.value) {
      void load();
      return;
    }
    observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) void load();
      },
      { rootMargin: PRELOAD_DISTANCE },
    );
    observer.observe(section.value);
  });
  onUnmounted(() => {
    observer?.disconnect();
    request?.abort();
  });
  return { status, visible, hasMore, showMore, load };
}
