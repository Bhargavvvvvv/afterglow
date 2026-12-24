import { cp, mkdir, readdir, rm } from "node:fs/promises";

await rm("dist", { recursive: true, force: true });
await mkdir("dist");
for (const file of ["index.html", "style.css", "envelope.css", "envelope.js",
  "afterglow.js", "direction.js", "delivery.js", "_headers"]) {
  await cp(file, "dist/" + file);
}
for (const file of await readdir("assets", {recursive: true})) {
  if (/\.(webp|svg|woff2|txt)$/.test(file)) await cp("assets/" + file, "dist/assets/" + file);
}
