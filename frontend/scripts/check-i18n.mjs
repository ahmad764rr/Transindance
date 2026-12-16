// Run with: npm run check:i18n
// Fails if a t("...") text has no translation, or if the language files have different keys.
import { readFileSync, readdirSync } from "node:fs";

const read = (file) => readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8");
const languages = Object.fromEntries(["ar", "fr"].map((code) => [code, JSON.parse(read(`locales/${code}.json`))]));
const problems = [];

for (const file of readdirSync(new URL("../src", import.meta.url)).filter((name) => /\.jsx?$/.test(name))) {
  for (const [, quoted] of read(file).matchAll(/\bt\(("(?:[^"\\]|\\.)*")/g)) {
    const key = JSON.parse(quoted);
    for (const [code, texts] of Object.entries(languages)) if (!texts[key]) problems.push(`${code}: ${file}: ${key}`);
  }
}
const all = new Set(Object.values(languages).flatMap(Object.keys));
for (const [code, texts] of Object.entries(languages)) {
  for (const key of all) {
    if (!texts[key]) problems.push(`${code}: missing: ${key}`);
    else if (String(key.match(/{{\w+}}/g)?.sort()) !== String(texts[key].match(/{{\w+}}/g)?.sort())) problems.push(`${code}: different placeholders: ${key}`);
  }
}
console.log(problems.length ? [...new Set(problems)].join("\n") : `All ${all.size} texts are translated.`);
process.exit(problems.length ? 1 : 0);
