"use client";
import {
  createContext,
  useContext,
  useEffect,
  useState,
  useRef,
  type FormEvent,
  type ReactNode,
} from "react";
import { usePathname } from "next/navigation";
import { Eye, EyeOff, UserRound, ArrowRight, ArrowUpRight } from "lucide-react";
import { db, org } from "./model";
import { company, nova } from "./tenant";
import Brand from "./Brand";
export type Staff = { id: string; email: string; name: string; role: string };

const Session = createContext<{
  user: Staff;
  logout: () => Promise<void>;
} | null>(null);

export function useStaffSession() {
  const session = useContext(Session);
  if (!session) throw new Error("Missing staff session");
  return session;
}

export default function SessionBoundary({ children }: { children: ReactNode }) {
  const path = usePathname();
  if (path === "/" || path === "/admin" || path.startsWith("/admin/"))
    return <StaffSession>{children}</StaffSession>;
  return children;
}

function StaffSession({ children }: { children: ReactNode }) {
  const [user, set] = useState<Staff>(),
    [busy, wait] = useState(true),
    [error, fail] = useState("");
  const generation = useRef(0);
  const [reveal, show] = useState(false);
  async function verify() {
    const n = ++generation.current;
    const {
      data: { user },
    } = await db.auth.getUser();
    if (n !== generation.current) return;
    if (user) {
      const { data, error } = nova
        ? await db
            .from("staff_users")
            .select("full_name,role")
            .eq("user_id", user.id)
            .eq("active", true)
            .maybeSingle()
        : await db
            .from("crm_members")
            .select("manager")
            .eq("workspace", org)
            .eq("user_id", user.id)
            .maybeSingle();
      if (n !== generation.current) return;
      if (data) {
        set({
          id: user.id,
          email: user.email || "",
          name: ("full_name" in data && data.full_name) || user.email,
          role: "role" in data ? data.role : data.manager ? "admin" : "staff",
        });
        fail("");
        wait(false);
        return;
      }
      fail(
        error
          ? "Could not verify access. Try again."
          : nova
            ? "An active Nova staff account is required."
            : "Workspace membership required.",
      );
      await db.auth.signOut({ scope: "local" });
    }
    set(undefined);
    wait(false);
  }
  useEffect(() => {
    const { data } = db.auth.onAuthStateChange((event, session) => {
      if (!session) {
        generation.current++;
        set(undefined);
        wait(false);
      } else if (event !== "TOKEN_REFRESHED") {
        set((current) =>
          current?.id === session.user.id ? current : undefined,
        );
        setTimeout(verify, 0);
      }
    });
    const timer = setInterval(verify, 60000);
    return () => {
      clearInterval(timer);
      data.subscription.unsubscribe();
    };
  }, []);
  async function login(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    wait(true);
    fail("");
    const { error } = await db.auth.signInWithPassword({
      email: String(form.get("email")).trim(),
      password: String(form.get("password")),
    });
    if (error) {
      fail("Sign-in failed. Check your credentials and connection.");
      wait(false);
    }
  }
  async function logout() {
    generation.current++;
    set(undefined);
    const { error } = await db.auth.signOut({ scope: "local" });
    if (error) fail("Sign-out failed. Reconnect and try again.");
  }
  if (user)
    return (
      <Session.Provider key={user.id} value={{ user, logout }}>
        {children}
      </Session.Provider>
    );
  return (
    <div className="novaCRM">
      <main className="crmLogin">
        <form onSubmit={login}>
          <Brand />
          <h1>Sign in to CRM</h1>
          <p>Use your {company} staff credentials.</p>
          <label>
            Work email
            <input
              required
              autoComplete="username"
              type="email"
              name="email"
              placeholder="you@example.com"
            />
          </label>
          <label htmlFor="crm-password">Password</label>
          <div className="secret">
            <input
              id="crm-password"
              required
              autoComplete="current-password"
              type={reveal ? "text" : "password"}
              name="password"
              placeholder="Enter your password"
            />
            <button
              type="button"
              onClick={() => show(!reveal)}
              aria-label={reveal ? "Hide password" : "Show password"}
            >
              {reveal ? <EyeOff size={19} /> : <Eye size={19} />}
            </button>
          </div>
          {error && <p role="alert">{error}</p>}
          <button className="primary" disabled={busy}>
            {busy ? "Checking access…" : "Sign in"}
            <ArrowRight size={19} />
          </button>
          {nova && (
            <nav className="loginLinks">
              <a href="/portal/">
                <UserRound size={18} />
                Patient support
              </a>
              <a
                className="siteLink"
                href="https://www.novadiagnosticslab.com/"
              >
                Visit website <ArrowUpRight size={17} />
              </a>
            </nav>
          )}
        </form>
      </main>
    </div>
  );
}
