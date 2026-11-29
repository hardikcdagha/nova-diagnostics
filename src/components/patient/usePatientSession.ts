"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import type { User } from "@supabase/supabase-js";
import { patientSupabase as supabase } from "@/lib/supabase/patientClient";

export type PatientUser = {
  id: string;
  email: string;
  /** Email waiting for confirmation after a change request. */
  pendingEmail: string | null;
  name: string;
  phone: string;
  passwordSet: boolean;
  createdAt: string;
  lastSignInAt: string | null;
};

function toPatientUser(u: User): PatientUser {
  const meta = (u.user_metadata ?? {}) as Record<string, unknown>;
  const email = u.email ?? "";
  return {
    id: u.id,
    email,
    pendingEmail: u.new_email ?? null,
    name: typeof meta.full_name === "string" && meta.full_name.trim() ? meta.full_name.trim() : "",
    // Registration saved the mobile as mobile_unverified; the profile page saves it as phone.
    phone: typeof meta.phone === "string" ? meta.phone : typeof meta.mobile_unverified === "string" ? meta.mobile_unverified : "",
    passwordSet: meta.password_set === true,
    createdAt: u.created_at,
    lastSignInAt: u.last_sign_in_at ?? null,
  };
}

type State = { loading: true; user: null } | { loading: false; user: PatientUser };

/**
 * Signed-in patient for account pages. Sends visitors without a session to
 * the sign-in page, and follows sign-outs from other tabs.
 */
export function usePatientSession() {
  const router = useRouter();
  const [state, setState] = useState<State>({ loading: true, user: null });

  const refresh = useCallback(async () => {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (!session) {
      router.replace("/patient/login/");
      return;
    }
    // getUser() re-reads the account from the server, so edits show at once.
    const { data } = await supabase.auth.getUser();
    setState({ loading: false, user: toPatientUser(data.user ?? session.user) });
  }, [router]);

  useEffect(() => {
    void Promise.resolve().then(refresh);
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "SIGNED_OUT" || !session) {
        router.replace("/patient/login/");
        return;
      }
      if (event === "USER_UPDATED") setState({ loading: false, user: toPatientUser(session.user) });
    });
    return () => data.subscription.unsubscribe();
  }, [refresh, router]);

  return { ...state, refresh };
}
