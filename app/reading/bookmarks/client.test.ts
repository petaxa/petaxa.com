import { it, expect } from "vite-plus/test";
import { parseBookmarks } from "./client";

const good = {
  id: "1",
  title: "技術記事",
  url: "https://example.org/page",
  created: 42,
  comment: "",
  image: "https://example.org/image.jpg",
};
it("keeps valid links even with missing or invalid images", () => {
  expect(
    parseBookmarks({
      bookmarks: [
        null,
        {},
        good,
        good,
        { ...good, id: "2", image: "javascript:x" },
        { ...good, id: "3", url: "https://127.0.0.1" },
      ],
    }),
  ).toEqual([good, { ...good, id: "2", image: null }]);
});
it("distinguishes empty lists from broken responses", () => {
  expect(parseBookmarks({ bookmarks: [] })).toEqual([]);
  expect(() => parseBookmarks({})).toThrow();
});

it("falls back to the full URL when the OG title is missing or blank", () => {
  for (const title of [undefined, null, "  ", 12]) {
    expect(parseBookmarks({ bookmarks: [{ ...good, title }] })[0].title).toBe(good.url);
  }
});
