const fs = require("node:fs");
const vm = require("node:vm");

const html = fs.readFileSync("public/index.html", "utf8");
const mainStart = html.indexOf("<main>");
const mainEnd = html.indexOf("</main>", mainStart);
if (mainStart < 0 || mainEnd < 0) throw new Error("Estrutura principal <main> inválida.");

const pages = [...html.matchAll(/<section\\s+id="([^"]+)"\\s+class="page"/g)];
const outside = pages.filter(match => match.index < mainStart || match.index > mainEnd);
if (outside.length) throw new Error("Páginas fora do painel principal: " + outside.map(item => item[1]).join(", "));

const ids = [...html.matchAll(/\\sid="([^"]+)"/g)].map(match => match[1]);
const duplicates = ids.filter((id, index) => ids.indexOf(id) !== index);
if (duplicates.length) throw new Error("IDs HTML duplicados: " + [...new Set(duplicates)].join(", "));

const scripts = [...html.matchAll(/<script\\b([^>]*)>([\\s\\S]*?)<\\/script>/gi)];
let checked = 0;
for (const match of scripts) {
  if (/\\bsrc\\s*=/.test(match[1])) continue;
  new vm.Script(match[2], { filename: "public/index.html:inline-script-" + (++checked) });
}
if (!checked) throw new Error("Nenhum script inline foi validado.");
console.log("Validação concluída: " + pages.length + " páginas dentro do painel; " + checked + " scripts JavaScript válidos; sem IDs duplicados.");
