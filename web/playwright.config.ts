import { defineConfig } from "@playwright/test";
import { RACINE } from "./pages.ts";

/** Le serveur est celui de test.sh. REDEMARRER : commande qui tue l'API et la relance. */
export default defineConfig({
  testDir: "e2e",
  workers: process.env.CI ? 2 : 1,
  reporter: "list",
  use: {
    baseURL: `http://${process.env.ADRESSE ?? "127.0.0.1:8080"}${RACINE}`,
    locale: "fr-FR",
    viewport: { width: 360, height: 740 },
    trace: "retain-on-failure",
  },
});
