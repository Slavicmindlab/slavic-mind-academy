import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";

function formHarness({ recovery = false, next = "", googleError = null } = {}) {
  const state = [],
    effects = [],
    calls = [];
  let cursor = 0;
  const module = { exports: {} };
  const jsx = (type, props) => ({ type, props });
  const auth = {
    signUp: async (payload) => {
      calls.push(["signup", payload]);
      return { data: { session: null }, error: null };
    },
    signInWithPassword: async (payload) => {
      calls.push(["signin", payload]);
      return { error: null };
    },
    resetPasswordForEmail: async (...payload) => {
      calls.push(["forgot", ...payload]);
      return { error: null };
    },
    updateUser: async (payload) => {
      calls.push(["reset", payload]);
      return { error: null };
    },
  };
  vm.runInNewContext(
    ts.transpileModule(readFileSync("src/routes/auth.tsx", "utf8"), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        jsx: ts.JsxEmit.ReactJSX,
        target: ts.ScriptTarget.ES2022,
      },
    }).outputText,
    {
      module,
      exports: module.exports,
      URL,
      URLSearchParams,
      Error,
      window: { location: { origin: "https://slavicmind.com", hash: "", search: "" } },
      require(name) {
        if (name === "react/jsx-runtime") return { jsx, jsxs: jsx, Fragment: "fragment" };
        if (name === "react")
          return {
            useMemo: (fn) => fn(),
            useEffect: (fn) => effects.push(fn),
            useState(initial) {
              const i = cursor++;
              if (!(i in state)) state[i] = initial;
              return [
                state[i],
                (value) => {
                  state[i] = typeof value === "function" ? value(state[i]) : value;
                },
              ];
            },
          };
        if (name === "@tanstack/react-router")
          return {
            Link: "link",
            useNavigate: () => (value) => calls.push(["navigate", value]),
            createFileRoute: () => (options) => ({ ...options, useSearch: () => ({ next }) }),
          };
        if (name.includes("supabase/client")) return { supabase: { auth } };
        if (name.includes("useAuth"))
          return {
            useAuth: () => ({ user: recovery ? { id: "test" } : null, loading: false, recovery }),
            finishPasswordRecovery: () => calls.push(["finished-recovery"]),
          };
        if (name.includes("google-sign-in"))
          return {
            signInWithGoogle: async (url) => {
              calls.push(["google", url]);
              if (googleError) throw googleError;
            },
          };
        if (name.includes("oauth-return-error")) return { oauthReturnError: () => null };
        return new Proxy({}, { get: (_target, key) => String(key) });
      },
    },
  );
  function render() {
    cursor = 0;
    effects.length = 0;
    const tree = module.exports.Route.component();
    for (const effect of effects) effect();
    return tree;
  }
  function nodes(tree, predicate) {
    if (!tree || typeof tree !== "object") return [];
    if (Array.isArray(tree)) return tree.flatMap((item) => nodes(item, predicate));
    return [...(predicate(tree) ? [tree] : []), ...nodes(tree.props?.children, predicate)];
  }
  const text = (node) =>
    typeof node === "string"
      ? node
      : Array.isArray(node)
        ? node.map(text).join("")
        : node?.props
          ? text(node.props.children)
          : "";
  const find = (predicate) => nodes(render(), predicate)[0];
  const click = (label) => {
    const button = find((n) => n.type === "button" && text(n).trim() === label);
    assert.ok(button, label);
    return button.props.onClick();
  };
  const fill = (type, value) =>
    find((n) => n.type === "input" && n.props.type === type).props.onChange({ target: { value } });
  const submit = () => find((n) => n.type === "form").props.onSubmit({ preventDefault() {} });
  return { render, find, text, click, fill, submit, calls };
}
{
  const h = formHarness();
  h.fill("email", " learner@example.com ");
  h.fill("password", "existing");
  await h.submit();
  assert.equal(h.calls[0][0], "signin");
  assert.equal(h.calls[0][1].email, "learner@example.com");
  h.click("Create an account");
  await h.submit();
  assert.equal(h.calls[1][0], "signup");
  assert.equal(h.calls[1][1].options.emailRedirectTo, "https://slavicmind.com/auth");
}
{
  const h = formHarness();
  h.click("Forgot password?");
  assert.equal(
    h.find((n) => n.type === "input" && n.props.type === "password"),
    undefined,
  );
  h.fill("email", " learner@example.com ");
  await h.submit();
  assert.equal(h.calls[0][0], "forgot");
  assert.equal(h.calls[0][1], "learner@example.com");
  assert.ok(h.text(h.render()).includes("If an account exists"));
}
{
  const h = formHarness({ recovery: true });
  h.render();
  h.render();
  assert.equal(
    h.find((n) => n.type === "input" && n.props.type === "email"),
    undefined,
  );
  h.fill("password", "new-test-password");
  await h.submit();
  assert.equal(h.calls[0][0], "reset");
  assert.equal(h.calls[1][0], "finished-recovery");
  assert.ok(
    !h.calls.some(([name]) => name === "navigate"),
    "recovery cannot redirect before password update",
  );
}
for (const next of [
  "//evil.example",
  "/\\evil.example",
  "/auth",
  "/auth?next=/auth",
  "https://evil.example",
]) {
  const h = formHarness({ next });
  await h.click("Continue with Google");
  assert.equal(h.calls[0][1], "https://slavicmind.com/auth");
}
{
  const h = formHarness({ next: "/word-lab", googleError: new Error("Sign-in unavailable") });
  await h.click("Continue with Google");
  assert.equal(new URL(h.calls[0][1]).searchParams.get("next"), "/word-lab");
  assert.ok(h.text(h.find((n) => n.props?.role === "alert")).includes("Sign-in unavailable"));
  assert.equal(
    h.find((n) => n.type === "button" && h.text(n).includes("Continue with Google")).props.disabled,
    false,
  );
}
console.log(
  "Auth form regressions passed: signup, login, recovery, Google errors, and safe return URLs.",
);
