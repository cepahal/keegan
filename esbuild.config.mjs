import esbuild from "esbuild";
import builtins from "builtin-modules";
import { copyFileSync, mkdirSync, existsSync } from "fs";
import { join } from "path";

const prod = process.argv.includes("--production");
const watch = process.argv.includes("--watch");

// Where the built plugin is copied. Override with SB_VAULT_PLUGIN_DIR.
const target =
  process.env.SB_VAULT_PLUGIN_DIR ??
  "C:/Users/grant/Downloads/cepahal/.obsidian/plugins/second-brain";

const copyToVault = {
  name: "copy-to-vault",
  setup(build) {
    build.onEnd((result) => {
      if (result.errors.length) return;
      mkdirSync(target, { recursive: true });
      for (const f of ["main.js", "manifest.json", "styles.css"]) {
        if (existsSync(f)) copyFileSync(f, join(target, f));
      }
      console.log(`[second-brain] built → ${target}`);
    });
  },
};

const ctx = await esbuild.context({
  entryPoints: ["src/main.ts"],
  bundle: true,
  external: ["obsidian", "electron", "@codemirror/*", "@lezer/*", ...builtins],
  format: "cjs",
  target: "es2020",
  logLevel: "info",
  sourcemap: prod ? false : "inline",
  minify: prod,
  treeShaking: true,
  outfile: "main.js",
  loader: { ".css": "text" }, // the clay snippet is bundled as a string
  plugins: [copyToVault],
});

if (watch) await ctx.watch();
else {
  await ctx.rebuild();
  await ctx.dispose();
}
