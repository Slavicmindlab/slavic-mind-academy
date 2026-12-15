import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";

// Run the actual stores against a deterministic Supabase double. No production
// requests, credentials, or accounts are used by these regression tests.
function loadStore(file, local, respond) {
  const values = new Map(Object.entries(local));
  const writes = [];
  const channels = [];
  const supabase = {
    from(table) {
      let operation = "read",
        payload,
        uid;
      const query = {
        select() {
          return query;
        },
        eq(key, value) {
          if (key === "user_id" || key === "id") uid = value;
          return query;
        },
        maybeSingle() {
          return query;
        },
        upsert(value) {
          operation = "write";
          payload = value;
          return query;
        },
        then(resolve, reject) {
          if (operation === "write") writes.push({ table, payload });
          return Promise.resolve(respond({ table, operation, payload, uid })).then(resolve, reject);
        },
      };
      return query;
    },
    channel(name) {
      channels.push(name);
      const channel = {
        on() {
          return channel;
        },
        subscribe() {
          return channel;
        },
      };
      return channel;
    },
    removeChannel() {},
  };
  const module = { exports: {} };
  const today = "2026-12-15";
  const context = {
    exports: module.exports,
    module,
    console: { error() {} },
    window: {
      localStorage: {
        getItem: (key) => values.get(key) ?? null,
        setItem: (key, value) => values.set(key, value),
        removeItem: (key) => values.delete(key),
      },
    },
    require(name) {
      if (name === "react")
        return { useEffect() {}, useSyncExternalStore: (_subscribe, snapshot) => snapshot() };
      if (name.includes("supabase/client")) return { supabase };
      if (name.includes("local-date"))
        return { localDateKey: () => today, localDateKeyOffset: () => "2026-12-14" };
      throw new Error(`Unexpected dependency ${name}`);
    },
  };
  const source = ts.transpileModule(readFileSync(file, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  vm.runInNewContext(source, context, { filename: file });
  return { api: module.exports, values, writes, channels };
}
const progressKey = "slavicmind:progress:v1";
const guest = {
  xp: 120,
  xpToday: 60,
  todayKey: "2026-12-15",
  lastActive: "2026-12-15",
  favorites: ["woda"],
  achievements: ["first_word"],
  bestScores: { quiz: 80 },
  quests: { learn_words: 5, play_game: 1, grammar_drill: 1 },
};
for (const failingTable of [
  "user_progress",
  "user_favorites",
  "user_achievements",
  "user_best_scores",
  "user_quests",
]) {
  const store = loadStore(
    "src/lib/progress.ts",
    { [progressKey]: JSON.stringify(guest) },
    ({ table, operation }) => ({
      data: null,
      error: operation === "write" && table === failingTable ? new Error("offline") : null,
    }),
  );
  await store.api.bindUser("user-a");
  assert.ok(store.values.has(progressKey), `${failingTable} failure must retain guest progress`);
  assert.equal(store.api.useProgress().xp, 120);
}
{
  const store = loadStore(
    "src/lib/progress.ts",
    { [progressKey]: JSON.stringify(guest) },
    ({ table, operation }) => ({
      data:
        operation === "read" &&
        ["user_favorites", "user_achievements", "user_best_scores"].includes(table)
          ? []
          : null,
      error: null,
    }),
  );
  await store.api.bindUser("user-a");
  assert.ok(!store.values.has(progressKey), "successful merge consumes guest copy");
  const progress = store.writes.find((row) => row.table === "user_progress").payload;
  assert.equal(progress.xp_today, 60, "guest daily XP must survive signup");
  assert.equal(progress.last_active, "2026-12-15");
}
{
  let release;
  const pending = new Promise((resolve) => {
    release = resolve;
  });
  const store = loadStore("src/lib/progress.ts", {}, ({ uid, table }) =>
    uid === "user-a"
      ? pending
      : { data: table === "user_progress" ? { xp: 900 } : null, error: null },
  );
  const first = store.api.bindUser("user-a");
  await store.api.bindUser("user-b");
  release({ data: null, error: null });
  await first;
  assert.equal(
    store.api.useProgress().xp,
    900,
    "stale account response must not replace active account",
  );
  assert.deepEqual(store.channels, ["progress:user-b"]);
}
const questKey = "slavicmind:quest:v1";
const kingdom = { cleared: true, bestScore: 60, attempts: 2, bossDefeated: false };
const quest = { kingdoms: { mianownik: kingdom }, hero: "Wędrowiec" };
{
  const store = loadStore(
    "src/lib/quest.ts",
    { [questKey]: JSON.stringify(quest) },
    ({ table, operation }) => ({
      data:
        operation === "read" && table === "user_kingdoms"
          ? [
              {
                case_slug: "mianownik",
                cleared: true,
                best_score: 100,
                attempts: 5,
                boss_defeated: true,
              },
            ]
          : null,
      error: null,
    }),
  );
  await store.api.bindQuestUser("user-a");
  const row = store.writes.find((row) => row.table === "user_kingdoms").payload[0];
  assert.equal(row.best_score, 100);
  assert.equal(row.attempts, 5);
  assert.equal(row.boss_defeated, true);
  assert.ok(!store.values.has(questKey));
}
{
  const store = loadStore(
    "src/lib/quest.ts",
    { [questKey]: JSON.stringify(quest) },
    ({ operation }) => ({ data: [], error: operation === "write" ? new Error("offline") : null }),
  );
  await store.api.bindQuestUser("user-a");
  assert.ok(store.values.has(questKey), "quest write failure must retain guest results");
}
console.log(
  "Account sync regressions passed: failed merges, daily XP, account switching, and best quest results.",
);
