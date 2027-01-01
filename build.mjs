// src/ をまとめて、ファイル1つで動く index.html を作る
import { readFileSync, writeFileSync } from "node:fs";
const read = (f) => readFileSync(new URL("src/" + f, import.meta.url), "utf8");
const order = ["tiles", "shanten", "score", "parse", "replay", "danger", "goals", "situation", "evaluate", "analyze", "report", "stats", "levels", "styles", "comments", "sample-data", "tips", "practice", "scene", "table", "game", "ai", "fx", "play", "ui"];
const js = order.map((n) => read(n + ".js").replace(/^import .*?;\s*$/gm, "").replace(/^export /gm, "")).join("\n");
const script = `(() => {\n"use strict";\n${js}\n})();`.replace(/<\/script/g, "<\\/script");
new Function(script); // 1ファイルにまとめたときの構文エラー（名前の重複など）をここで見つける
const html = read("index.template.html").replace("/*STYLE*/", () => read("style.css")).replace("/*SCRIPT*/", () => script);
writeFileSync(new URL("index.html", import.meta.url), html);
console.log("index.html", (html.length / 1024).toFixed(0), "KB");
