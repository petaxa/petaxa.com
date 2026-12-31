<script setup lang="ts">
import { onMounted } from "vue";
import AccountLinks from "./AccountLinks.vue";
import Bookmarks from "./bookmarks/Bookmarks.vue";
import { articles } from "./articles";
import IntroductionCopy from "./intro.md";
import { talks } from "./talks";

defineProps<{ landscape: boolean }>();

onMounted(() => {
  performance.mark("fireside-html-ready");
});
</script>

<template>
  <main class="reading-flow" :inert="landscape" :aria-hidden="landscape ? true : undefined">
    <article class="introduction" aria-labelledby="intro-heading">
      <h1 id="intro-heading">petaxa - Yuma Ichimura</h1>
      <AccountLinks />
      <IntroductionCopy class="intro-content" />
      <h2>記事</h2>
      <ul class="activity-links">
        <li v-for="article in articles" :key="article.url">
          <a :href="article.url" target="_blank" rel="noopener">{{ article.title }}</a>
        </li>
      </ul>
      <h2>登壇</h2>
      <ul class="activity-links">
        <li v-for="talk in talks" :key="talk.url">
          <a :href="talk.url" target="_blank" rel="noopener">{{ talk.title }}</a>
        </li>
      </ul>
      <Bookmarks />
    </article>
  </main>
</template>

<style scoped>
@font-face {
  font-family: "LINE Seed JP";
  src: url("../assets/fonts/line-seed-jp-regular.woff2") format("woff2");
  font-style: normal;
  font-weight: 400;
  font-display: optional;
}

@font-face {
  font-family: "LINE Seed JP";
  src: url("../assets/fonts/line-seed-jp-bold.woff2") format("woff2");
  font-style: normal;
  font-weight: 700;
  font-display: optional;
}

.reading-flow {
  position: relative;
  z-index: 3;
  pointer-events: none;
  padding-block-start: clamp(78px, 12svh, 112px);
  padding-block-end: 100px;
}

.introduction {
  width: min(860px, calc(100% - 64px));
  margin-inline: auto;
  pointer-events: auto;
  font-family: "LINE Seed JP", var(--system-font);
  font-size: 20px;
  line-height: 1.85;
  text-align: left;
  overflow-wrap: anywhere;
  text-shadow: 0 2px 18px #060c13cc;
}

h1 {
  margin: 0 0 12px;
  font-size: clamp(24px, 5vw, 36px);
  font-weight: 700;
  line-height: 1.25;
  text-wrap: balance;
}

.introduction h2 {
  font-size: inherit;
  font-weight: 700;
  line-height: inherit;
  margin: 1.5em 0 0.5em;
}

.intro-content :deep(p),
ul {
  margin: 0 0 1em;
}

ul {
  padding-inline-start: 1.25em;
}

.activity-links {
  font-size: 18px;
}

.intro-content :deep(ul:has(+ hr)) {
  padding: 0;
  margin: 0;
  font-size: 16px;
}

.intro-content :deep(ul:has(+ hr) > li::marker) {
  content: "";
}

.intro-content :deep(hr) {
  margin: 32px 0;
  border: 0;
  border-block-start: 1px solid rgb(230 225 211 / 22%);
}

.introduction > :last-child {
  margin-bottom: 0;
}

.introduction a {
  text-decoration: underline;
  text-underline-offset: 0.2em;
}

.introduction a:hover {
  color: #d9aa79;
}

.reading-flow[inert] {
  visibility: hidden;
}

@media (max-width: 700px) {
  .introduction {
    width: calc(100% - 48px);
    font-size: 15px;
  }
}
</style>
