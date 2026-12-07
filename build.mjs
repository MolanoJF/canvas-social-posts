import { copyFile, mkdir, readFile } from "node:fs/promises";
import { build } from "esbuild";

const manifest = JSON.parse(await readFile("manifest.json", "utf8"));
const packageJson = JSON.parse(await readFile("package.json", "utf8"));
const versions = JSON.parse(await readFile("versions.json", "utf8"));

if (manifest.id !== packageJson.name || manifest.version !== packageJson.version
  || versions[manifest.version] !== manifest.minAppVersion) {
  throw new Error("Manifest, package, and compatibility versions must agree.");
}

await build({
  entryPoints: ["src/entry.cjs"],
  bundle: true,
  external: ["obsidian"],
  format: "cjs",
  target: "es2022",
  outfile: "main.js",
});

await mkdir("dist", { recursive: true });
await Promise.all(["main.js", "manifest.json", "styles.css"].map((file) => copyFile(file, "dist/" + file)));
