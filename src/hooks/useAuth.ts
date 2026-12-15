import { useEffect, useState } from "react";
import type { Session, User } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";

type AuthState = {
  user: User | null;
  session: Session | null;
  loading: boolean;
  recovery: boolean;
};

let cached: AuthState = { user: null, session: null, loading: true, recovery: false };
const listeners = new Set<(s: AuthState) => void>();
let initialized = false;

function setState(next: AuthState) {
  cached = next;
  listeners.forEach((l) => l(next));
}

function init() {
  if (initialized || typeof window === "undefined") return;
  initialized = true;
  // Subscribe before reading the session so an OAuth/recovery event cannot
  // be overwritten by an older getSession result.
  let receivedEvent = false;
  const recoveryLink =
    new URLSearchParams(window.location.hash.slice(1)).get("type") === "recovery";
  supabase.auth.onAuthStateChange((event, session) => {
    receivedEvent = true;
    setState({
      user: session?.user ?? null,
      session,
      loading: false,
      recovery: event === "PASSWORD_RECOVERY" || (event !== "SIGNED_OUT" && cached.recovery),
    });
  });
  void supabase.auth
    .getSession()
    .then(({ data, error }) => {
      if (receivedEvent) return;
      if (error) console.error("Unable to restore sign-in session", error);
      setState({
        user: data.session?.user ?? null,
        session: data.session,
        loading: false,
        recovery: recoveryLink,
      });
    })
    .catch((error) => {
      console.error("Unable to restore sign-in session", error);
      if (!receivedEvent) setState({ user: null, session: null, loading: false, recovery: false });
    });
}

export function useAuth() {
  const [s, setS] = useState<AuthState>(cached);
  useEffect(() => {
    init();
    listeners.add(setS);
    setS(cached);
    return () => {
      listeners.delete(setS);
    };
  }, []);
  return s;
}

export function finishPasswordRecovery() {
  setState({ ...cached, recovery: false });
}

export async function signOut() {
  const { error } = await supabase.auth.signOut();
  if (error) console.error("Sign-out failed", error);
}
