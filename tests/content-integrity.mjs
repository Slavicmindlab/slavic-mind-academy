import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";

const cache = new Map();
function load(path) {
  if (cache.has(path)) return cache.get(path);
  const module = { exports: {} };
  vm.runInNewContext(
    ts.transpileModule(readFileSync(path, "utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText,
    {
      module,
      exports: module.exports,
      require(name) {
        if (name.startsWith("@/data/")) return load(`src/${name.slice(2)}.ts`);
        throw new Error(`Unexpected dependency ${name}`);
      },
    },
  );
  cache.set(path, module.exports);
  return module.exports;
}
function uniqueIds(entries, label) {
  const seen = new Set();
  for (const entry of entries) {
    assert.ok(entry.id, `${label}: missing ID`);
    assert.ok(!seen.has(entry.id), `${label}: duplicate ID ${entry.id}`);
    seen.add(entry.id);
  }
}
function answer(question, label) {
  assert.ok(
    Number.isInteger(question.answer) &&
      question.answer >= 0 &&
      question.answer < question.choices.length,
    `${label}: invalid answer index`,
  );
}
const { WORDS } = load("src/data/vocabulary.ts");
uniqueIds(WORDS, "vocabulary");
for (const word of WORDS) {
  for (const language of ["pl", "bg", "en"])
    assert.ok(word[language]?.trim(), `${word.id}: missing ${language}`);
}
const { STORIES } = load("src/data/stories.ts");
uniqueIds(STORIES, "stories");
for (const story of STORIES) {
  assert.ok(story.paragraphs.length && story.questions.length, `${story.id}: empty reading`);
  for (const paragraph of story.paragraphs)
    assert.ok(paragraph.pl?.trim() && paragraph.bg?.trim(), `${story.id}: missing parallel text`);
  for (const question of story.questions) answer(question, story.id);
}
const { WORD_LAB_ENTRIES } = load("src/data/word-lab.ts");
uniqueIds(WORD_LAB_ENTRIES, "word lab");
for (const entry of WORD_LAB_ENTRIES) {
  answer(entry.task, entry.id);
  assert.ok(entry.sources.length > 0, `${entry.id}: missing sources`);
  for (const source of entry.sources)
    assert.ok(source.url.startsWith("https://"), `${entry.id}: invalid source URL`);
}
const { WORD_HUB_TOPICS } = load("src/data/word-lab-topics.ts");
uniqueIds(WORD_HUB_TOPICS, "word hub topics");
const hubItems = WORD_HUB_TOPICS.flatMap((topic) =>
  topic.sections.flatMap((section) => section.items),
);
for (const item of hubItems)
  assert.ok(item.pl?.trim() && item.bg?.trim(), "word hub: missing parallel vocabulary");
console.log(
  `Content integrity passed: ${WORDS.length} vocabulary entries, ${STORIES.length} stories, ${WORD_LAB_ENTRIES.length} word passports, ${WORD_HUB_TOPICS.length} word hub topics (${hubItems.length} items).`,
);
