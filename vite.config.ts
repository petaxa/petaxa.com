import { parseAndRender, sanitizeHtml } from "@ox-content/napi";
import { compile } from "@vizejs/native";
import vize from "@vizejs/vite-plugin";
import { defineConfig } from "vite-plus";

export default defineConfig({
  plugins: [
    vize(),
    {
      name: "introduction-markdown",
      transform(source, id) {
        if (!id.endsWith("/app/reading/intro.md")) return;

        const html = sanitizeHtml(parseAndRender(source).html);
        const template = `<div v-pre>${html}</div>`;
        const { code, preamble } = compile(template, { mode: "module", hoistStatic: false });
        return { code: `${preamble}\n${code}\nexport default { render };`, map: null };
      },
    },
  ],
  resolve: { dedupe: ["vue", "three"] },
  server: { host: "127.0.0.1", port: 5173 },
  build: { target: "es2022", chunkSizeWarningLimit: 600 },
  lint: { options: { typeAware: true, typeCheck: true } },
  test: { include: ["app/**/*.test.ts"] },
});
