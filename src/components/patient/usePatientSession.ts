"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { loadDetails, type Details } from "./profile";
import type { User } from "@supabase/supabase-js";
import { patientSupabase as supabase } from "@/lib/supabase/patientClient";

export type PatientUser = Details & {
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

async function toPatientUser(u: User): Promise<PatientUser> {
  return { id:u.id,email:u.email||"",pendingEmail:u.new_email??null,
    createdAt:u.created_at,lastSignInAt:u.last_sign_in_at??null,passwordSet:u.user_metadata?.password_set===true,
    ...await loadDetails(u) };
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
      router.replace("/patient/login/?next="+encodeURIComponent(location.pathname));
      return;
    }
    // getUser() re-reads the account from the server, so edits show at once.
    const { data } = await supabase.auth.getUser();
    const user = await toPatientUser(data.user ?? session.user);
    if((await supabase.auth.getSession()).data.session?.user.id===user.id)setState({loading:false,user});
  }, [router]);

  useEffect(() => {
    void Promise.resolve().then(refresh);
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "SIGNED_OUT" || !session) {
        setState({loading:true,user:null});
        router.replace(event==="SIGNED_OUT"?"/patient/login/":"/patient/login/?next="+encodeURIComponent(location.pathname));
        return;
      }
      if (event === "USER_UPDATED" || event === "SIGNED_IN") setTimeout(()=>void refresh(),0);
    });
    return () => data.subscription.unsubscribe();
  }, [refresh, router]);

  return { ...state, refresh };
}
