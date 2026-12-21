"use client";
import { useEffect, useState, type FormEvent } from "react";
import { patientSupabase as client } from "@/lib/supabase/patientClient";
import Bookings from "./Bookings";
import Requests from "../Requests";
import { nova } from "../tenant";
import Brand from "../Brand";
export default function Portal() {
  const [id, set] = useState(""),
    [busy, wait] = useState(true),
    [error, fail] = useState("");
  useEffect(() => {
    const { data } = client.auth.onAuthStateChange((_, s) => {
      set(s?.user.id || "");
      wait(false);
    });
    return () => data.subscription.unsubscribe();
  }, []);
  async function login(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    wait(true);
    const result = await client.auth.signInWithPassword({
      email: String(f.get("email")).trim(),
      password: String(f.get("password")),
    });
    fail(
      result.error
        ? "Unable to sign in. Check your patient email and password."
        : "",
    );
    wait(false);
  }
  if (!nova) return null;
  return (
    <main className="novaCRM">
      <header className="nova-header">
        <Brand />
        <nav className="topPill">
          <a href="https://www.novadiagnosticslab.com/">Visit website ↗</a>
        </nav>
      </header>
      <article style={{ maxWidth: 720, margin: "auto", padding: "48px 5%" }}>
        <small>Nova Diagnostics</small>
        <h1>Patient support</h1>
        <div className="tools">
          <a
            className="opsLink"
            href="https://www.novadiagnosticslab.com/patient/dashboard/"
          >
            Patient dashboard & reports ↗
          </a>
          {id && (
            <button onClick={() => client.auth.signOut({ scope: "local" })}>
              Sign out
            </button>
          )}
        </div>
        {id ? (
          <div key={id}>
            <Bookings owner={id} />
            <h2>Support requests</h2>
            <Requests client={client} customer={id} />
          </div>
        ) : (
          <form className="panel metrics" onSubmit={login}>
            <p>
              Use your Nova patient account to ask a question and check replies.
            </p>
            <label>
              Email
              <input
                name="email"
                type="email"
                autoComplete="username"
                required
              />
            </label>
            <label>
              Password
              <input
                name="password"
                type="password"
                required
                autoComplete="current-password"
              />
            </label>
            {error && <p role="alert">{error}</p>}
            <button disabled={busy} className="primary">
              Sign in
            </button>
          </form>
        )}
      </article>
    </main>
  );
}
