import esbuild from "esbuild";
import builtins from "builtin-modules";

const prod = process.argv.includes("--production");
const watch = process.argv.includes("--watch");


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
});

if (watch) await ctx.watch();
else {
  await ctx.rebuild();
  await ctx.dispose();
}
