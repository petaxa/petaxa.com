import { defineConfig } from "cf/config";

export default defineConfig({
  worker: {
    name: "petaxa-com",
    compatibilityDate: "2026-11-27",
    domains: ["petaxa.com"],
    workersDev: true,
  },
});
