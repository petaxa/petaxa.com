<script setup lang="ts">
import { ref } from "vue";
import { INITIAL_COUNT, useBookmarks } from "./useBookmarks";

const section = ref<HTMLElement | null>(null);
const { status, visible, hasMore, showMore, load } = useBookmarks(section);
const dates = new Intl.DateTimeFormat("ja-JP", {
  timeZone: "Asia/Tokyo",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
const failed = ref(new Set<string>());
const loaded = ref(new Set<string>());
</script>

<template>
  <section
    v-if="status !== 'ready' || visible.length"
    id="bookmarks"
    ref="section"
    aria-labelledby="bookmarks-heading"
    :aria-busy="status === 'waiting' || status === 'loading'"
  >
    <h2 id="bookmarks-heading">ブックマーク</h2>
    <template v-if="status === 'ready'">
      <ul>
        <li v-for="item in visible" :key="item.id">
          <a :href="item.url" target="_blank" rel="noopener noreferrer">
            <span
              v-if="item.image && !failed.has(item.id)"
              class="thumbnail"
              :class="{ placeholder: !loaded.has(item.id) }"
            >
              <img
                :src="item.image"
                alt=""
                loading="lazy"
                decoding="async"
                referrerpolicy="no-referrer"
                @load="loaded.add(item.id)"
                @error="failed.add(item.id)"
              />
            </span>
            <span class="details">
              <time :datetime="new Date(item.created * 1000).toISOString()">{{
                dates.format(item.created * 1000)
              }}</time>
              <span class="url">{{ item.url.replace(/^https:\/\//, "") }}</span>
              <span v-if="item.comment" class="comment">{{ item.comment }}</span>
            </span>
          </a>
        </li>
      </ul>
      <button v-if="hasMore" type="button" @click="showMore">もっと見る</button>
    </template>
    <button v-else-if="status === 'error'" type="button" @click="load">再読み込み</button>
    <ul v-else aria-hidden="true">
      <li v-for="n in INITIAL_COUNT" :key="n" class="skeleton">
        <span class="thumbnail placeholder"></span>
        <span class="details"
          ><span class="placeholder date"></span><span class="placeholder line"></span
        ></span>
      </li>
    </ul>
  </section>
</template>

<style scoped>
h2 {
  font-size: inherit;
  font-weight: 700;
  line-height: inherit;
  margin: 1.5em 0 0.5em;
}
ul {
  list-style: none;
  padding: 0;
  margin: 0;
  display: grid;
  gap: 1.2em;
  font-size: min(1em, 18px);
}
a,
.skeleton {
  display: flex;
  gap: 1em;
  align-items: flex-start;
}
a,
button {
  color: inherit;
  text-decoration: none;
}
.thumbnail {
  width: clamp(88px, 20vw, 144px);
  aspect-ratio: 1.91;
  flex: none;
  overflow: hidden;
  border-radius: 4px;
  margin-top: 0.2em;
}
img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}
.details {
  min-width: 0;
  display: grid;
  gap: 0.18em;
  line-height: 1.5;
  overflow-wrap: anywhere;
}
time {
  font-size: 0.75em;
  opacity: 0.72;
  font-variant-numeric: tabular-nums;
}
.url,
button {
  text-decoration: underline;
  text-underline-offset: 0.2em;
}
.comment {
  font-size: 0.9em;
  margin-top: 0.15em;
}
a:hover .url,
button:hover {
  color: #d9aa79;
}
button {
  font: inherit;
  font-size: 0.9em;
  cursor: pointer;
  margin-top: 1em;
  padding: 0.45em 0;
}
.placeholder {
  background: rgb(230 225 211 / 14%);
  border-radius: 4px;
}
.skeleton .details {
  flex: 1;
  gap: 0.65em;
  padding-top: 0.35em;
}
.date {
  width: 4.5em;
  height: 0.65em;
}
.line {
  width: 78%;
  height: 0.95em;
}
.skeleton:nth-child(even) .line {
  width: 60%;
}
@media (prefers-reduced-motion: no-preference) {
  .placeholder {
    animation: pulse 1.4s ease-in-out infinite alternate;
  }
  @keyframes pulse {
    to {
      background-color: rgb(230 225 211 / 23%);
    }
  }
}
</style>
