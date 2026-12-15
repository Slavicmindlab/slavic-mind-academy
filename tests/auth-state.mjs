import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";

function loadAuth() {
  let callback, resolveSession, rejectSession;
  const sessionPromise = new Promise((resolve, reject) => {
    resolveSession = resolve;
    rejectSession = reject;
  });
  const module = { exports: {} };
  const context = {
    exports: module.exports,
    module,
    URLSearchParams,
    console: { error() {} },
    window: { location: { hash: "" } },
    require(name) {
      if (name === "react")
        return {
          useEffect: (fn) => fn(),
          useState: (initial) => [initial, () => {}],
        };
      if (name.includes("supabase/client"))
        return {
          supabase: {
            auth: {
              onAuthStateChange: (fn) => {
                callback = fn;
              },
              getSession: () => sessionPromise,
              signOut: async () => ({ error: null }),
            },
          },
        };
      throw new Error(`Unexpected dependency ${name}`);
    },
  };
  const source = ts.transpileModule(readFileSync("src/hooks/useAuth.ts", "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  vm.runInNewContext(source, context);
  module.exports.useAuth();
  return {
    api: module.exports,
    event: (...args) => callback(...args),
    resolveSession,
    rejectSession,
  };
}
{
  const auth = loadAuth();
  auth.event("SIGNED_IN", { user: { id: "current" } });
  auth.resolveSession({ data: { session: null }, error: null });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(
    auth.api.useAuth().user.id,
    "current",
    "stale restoration must not log out a fresh OAuth session",
  );
  auth.event("PASSWORD_RECOVERY", { user: { id: "current" } });
  assert.equal(auth.api.useAuth().recovery, true);
  auth.event("TOKEN_REFRESHED", { user: { id: "current" } });
  assert.equal(auth.api.useAuth().recovery, true, "refresh must not dismiss password reset form");
  auth.api.finishPasswordRecovery();
  assert.equal(auth.api.useAuth().recovery, false);
}
{
  const auth = loadAuth();
  auth.rejectSession(new Error("unavailable"));
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(
    auth.api.useAuth().loading,
    false,
    "failed restoration must not leave the UI loading forever",
  );
  assert.equal(auth.api.useAuth().user, null);
}
console.log(
  "Auth state regressions passed: OAuth restoration race, recovery events, and failed session restoration.",
);
