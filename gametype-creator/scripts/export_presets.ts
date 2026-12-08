import fs from "node:fs";
import path from "node:path";
import { compileToml } from "../src/core/compiler";
import { lintProject } from "../src/core/linter";
import { STARTER_PRESETS } from "../src/core/presets";

const outDir = path.resolve(process.cwd(), "..", "deploy", "studio_gametypes");
fs.mkdirSync(outDir, { recursive: true });

let count = 0;
for (const preset of STARTER_PRESETS) {
  const toml = compileToml(preset);
  const diags = lintProject(preset, toml);
  const errs = diags.filter((d) => d.severity === "error");
  if (errs.length > 0) {
    throw new Error(`Preset ${preset.meta.id} failed lint: ${JSON.stringify(errs)}`);
  }
  fs.writeFileSync(path.join(outDir, `${preset.meta.id}.toml`), toml, "utf8");
  count++;
}

console.log(`Exported ${count} OpenCE Studio gametype presets to ${outDir}`);
