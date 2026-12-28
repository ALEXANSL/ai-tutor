// Optional offline demo builder. Node 24+, no packages, no credentials, no network.
import { readFileSync, writeFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { createHash } from "node:crypto";

const read = (relative) => readFileSync(new URL(relative, import.meta.url), "utf8");
const modules = [
  "jarvis-controls", "voice-fields", "mia-presence", "mia-dialogue",
  "mia-session", "mia-context", "mia-stream", "mia-playback",
];
const digest = createHash("sha256");
const bundle = ["const miaModules = Object.create(null);"];
for (const name of modules) {
  const input = read("../../src/lib/" + name + ".ts");
  digest.update(name + "\0" + input + "\0");
  const exports = [];
  const code = stripTypeScriptTypes(input, { mode: "strip" })
    .replace(/^import\s*\{([^}]+)\}\s*from\s*"\.\/([^"]+)";/gm, (_, members, dependency) => {
      if (!modules.slice(0, modules.indexOf(name)).includes(dependency)) throw new Error("Unknown or unordered dependency: " + dependency);
      return "const {" + members + "} = miaModules[" + JSON.stringify(dependency) + "];";
    })
    .replace(/^export\s+(?=(?:async\s+)?function\s|const\s)/gm, (match, offset, source) => {
      const symbol = /^(?:async\s+)?(?:function\*?\s+|const\s+)(\w+)/.exec(source.slice(offset + match.length))?.[1];
      if (!symbol) throw new Error("Unknown export in " + name);
      exports.push(symbol);
      return "";
    });
  if (/^\s*(?:import|export)\s/m.test(code)) throw new Error("Unsupported module syntax in " + name);
  bundle.push("miaModules[" + JSON.stringify(name) + "] = (() => {\n" + code + "\nreturn {" + exports.join(",") + "};\n})();");
}
const driver = read("./mia-voice-demo.js");
const script = bundle.join("\n") + "\n" + driver;
if (/<\/script/i.test(script)) throw new Error("Unexpected script close");
const page = read("./mia-voice-demo.html");
const html = page.replace("<!-- bundle -->", () => "<script>\n" + script + "\n</script>")
  .replace("<!-- hash -->", digest.digest("hex").slice(0, 16));
writeFileSync(new URL("../../../docs/demo/mia-voice.html", import.meta.url), html);
