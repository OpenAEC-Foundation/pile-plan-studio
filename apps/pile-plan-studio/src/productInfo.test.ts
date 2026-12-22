import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { releaseInfo } from "../../../tools/release-version.mjs";

const productInfo = readFileSync(resolve(import.meta.dirname, "productInfo.ts"), "utf8");
const settings = readFileSync(
  resolve(import.meta.dirname, "components/template/settings/SettingsDialog.tsx"),
  "utf8",
);
const backstage = readFileSync(
  resolve(import.meta.dirname, "components/template/backstage/Backstage.tsx"),
  "utf8",
);
const backstageAbout = readFileSync(
  resolve(import.meta.dirname, "components/template/backstage/AboutPanel.tsx"),
  "utf8",
);
const englishSettings = readFileSync(
  resolve(import.meta.dirname, "i18n/locales/en/settings.json"),
  "utf8",
);
const dutchSettings = readFileSync(
  resolve(import.meta.dirname, "i18n/locales/nl/settings.json"),
  "utf8",
);
const packageJson = JSON.parse(readFileSync(resolve(import.meta.dirname, "../package.json"), "utf8"));
const tauriConfig = JSON.parse(readFileSync(resolve(import.meta.dirname, "../src-tauri/tauri.conf.json"), "utf8"));
const browserStore = readFileSync(resolve(import.meta.dirname, "store.ts"), "utf8");
const settingsStore = readFileSync(
  resolve(import.meta.dirname, "domain/settings/userSettingsStore.ts"),
  "utf8",
);
const recoveryStore = readFileSync(
  resolve(import.meta.dirname, "domain/project/recovery/browserRecoveryStore.ts"),
  "utf8",
);

describe("product information", () => {
  it("defines one build-versioned product identity", async () => {
    assert.match(productInfo, /name:\s*"Open Pile Plan Studio"/);
    assert.match(productInfo, /version:\s*__APP_VERSION__/);
    const expected = releaseInfo(packageJson, { allowLegacy: true });
    Object.assign(globalThis, { __APP_VERSION__: expected.version, __APP_RELEASE_STATUS__: expected.status,
      __IFCX_SCHEMA_VERSION__: "2026.52.1" });
    const { PRODUCT_INFO, IS_ALPHA_RELEASE } = await import("./productInfo.ts");
    assert.equal(PRODUCT_INFO.version, expected.version);
    assert.equal(PRODUCT_INFO.status, expected.status);
    assert.equal(PRODUCT_INFO.ifcxSchema, "2026.52.1");
    assert.equal(IS_ALPHA_RELEASE, expected.prerelease);
    assert.match(productInfo, /organization:\s*"OpenAEC Foundation"/);
    assert.match(productInfo, /license:\s*"LGPL-3\.0-or-later"/);
  });

  it("changes the display name without changing persistent technical identity", () => {
    assert.equal(packageJson.name, "pile-plan-studio");
    assert.equal(tauriConfig.productName, "Open Pile Plan Studio");
    assert.equal(tauriConfig.identifier, "com.openaec.pile-plan-studio");
    assert.equal(tauriConfig.app?.windows?.[0]?.title, "Open Pile Plan Studio");
    assert.match(settingsStore, /pile-plan-studio-settings/);
    assert.match(recoveryStore, /pile-plan-studio-recovery/);
    assert.match(browserStore, /pile-plan-studio:/);
  });

  it("identifies the same product version in web and desktop packages", () => {
    assert.equal(tauriConfig.version, packageJson.version);
  });

  it("uses the shared identity in both About views", () => {
    assert.match(settings, /PRODUCT_INFO/);
    assert.match(backstage, /<AboutPanel/);
    assert.match(backstageAbout, /PRODUCT_INFO/);
    assert.doesNotMatch(settings, /Open Template|0\.1\.7|template application/i);
    assert.doesNotMatch(backstageAbout, /0\.1\.7/);
  });

  it("provides localized product-facing About copy", () => {
    assert.match(englishSettings, /Create and evaluate pile plans/);
    assert.match(englishSettings, /"organization": "Part of"/);
    assert.match(dutchSettings, /Maak en beoordeel palenplannen/);
    assert.match(dutchSettings, /"organization": "Onderdeel van"/);
  });
});
