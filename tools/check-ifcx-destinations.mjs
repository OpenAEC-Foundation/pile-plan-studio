import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const app = join(root, "apps/pile-plan-studio");
const read = file => readFileSync(file, "utf8");

function checkSources(dir) {
  for (const item of readdirSync(dir, { withFileTypes: true })) {
    const file = join(dir, item.name);
    if (item.isDirectory()) {
      if (!["wasm", "openaec", "test"].includes(item.name)) checkSources(file);
      continue;
    }
    if (!/\.(?:tsx?|rs)$/.test(file) || /\.test\.|tests?\.rs$/.test(file)) continue;
    const source = read(file).split("#[cfg(test)]")[0];
    for (const line of source.split("\n")) {
      if (!/\.(?:ifcpp|ifccad)\b|["'](?:ifcpp|ifccad)["']/i.test(line)) continue;
      // These occurrences describe input or the stored profile identifier.
      if (/projectOpenFilter =|accept="\.ifcx,\.ifcpp|ext==="ifcpp"|eq_ignore_ascii_case\("ifcpp"\)|schema: "IFCPP"/.test(line)) continue;
      if (item.name === "project_storage.rs" && /matches!\(.*"ifcpp" \| "ifccad" \| "ifcx"\)/.test(line)) continue;
      if (item.name === "cadExportCoreClient.ts" && /const adapter = format === "ifcx" \? "ifccad"/.test(line)) continue;
      assert.fail(file + " contains a legacy output extension at " + line.trim());
    }
  }
}

checkSources(join(app, "src"));
checkSources(join(app, "src-tauri/src"));
for (const path of ["session/AppSession.tsx", "mcp/projectFileOperations.ts"]) {
  const ui = read(join(app, "src/app", path));
  assert.match(ui, /filters: \[projectSaveFilter\]/);
  assert.match(ui, /filters: \[projectOpenFilter\]/);
  assert.equal(ui.match(/\[projectOpenFilter\]/g)?.length, 1);
}
assert.match(read(join(app, "src/app/session/AppSession.tsx")), /extensions: \["\.ifcx"\]/);
assert.match(read(join(app, "src/components/template/backstage/Backstage.tsx")), /CAD_FILE_FORMATS = \["ifcx", "dwg", "dxf"\]/);
assert.equal(existsSync(join(root, "sample_project/sample_project.ifcpp")), false);
const sample = JSON.parse(read(join(root, "sample_project/sample_project.ifcx")));
assert.equal(sample.header.ifcxVersion, "ifcx_alpha");
assert.ok(sample.data.length);
console.log("Project destinations and bundled sample use IFCX");
