"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { staffSupabase as supabase } from "@/lib/supabase/staffClient";
import Image from "next/image";
import { Eye, EyeOff } from "lucide-react";
import { Alert, Button, Field, Input } from "@/components/ds";

export default function AdminLoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError("");

    const { data, error: authError } = await supabase.auth.signInWithPassword({ email, password });

    if (authError || !data.session) {
      setError("Invalid email or password.");
      setLoading(false);
      return;
    }

    // Verify user is staff or admin
    const { data: staffRow } = await supabase
      .from("staff_users")
      .select("id")
      .eq("user_id", data.session.user.id)
      .eq("active", true)
      .maybeSingle();

    if (!staffRow) {
      await supabase.auth.signOut({ scope: "local" });
      setError("You do not have staff access. Please contact the administrator.");
      setLoading(false);
      return;
    }

    router.replace("/admin/dashboard/");
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-canvas px-4 py-12">
      <div className="w-full max-w-sm">
        <div className="mb-8 flex flex-col items-center text-center">
          <Image
            src="/images/nova-logo-cropped.webp"
            alt="Nova Diagnostics"
            width={800}
            height={353}
            sizes="160px"
            className="h-auto w-40 mix-blend-multiply"
            priority
            unoptimized
          />
          <h1 className="mt-6 text-xl font-semibold text-fg">Staff sign in</h1>
          <p className="mt-1 text-sm text-fg-subtle">For Nova Diagnostics team members only.</p>
        </div>

        <form onSubmit={handleLogin} className="flex flex-col gap-5 rounded-lg border border-line bg-surface p-6 shadow-sm">
          <Field id="email" label="Work email">
            <Input
              id="email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@novadiagnosticslab.com"
              autoComplete="email"
            />
          </Field>

          <Field id="password" label="Password">
            <div className="relative">
              <Input
                id="password"
                type={showPassword ? "text" : "password"}
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="pr-11"
                autoComplete="current-password"
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                aria-label={showPassword ? "Hide password" : "Show password"}
                className="absolute right-1 top-1/2 grid size-9 -translate-y-1/2 place-items-center rounded-sm text-fg-subtle hover:text-fg"
              >
                {showPassword ? <EyeOff className="size-4" aria-hidden="true" /> : <Eye className="size-4" aria-hidden="true" />}
              </button>
            </div>
          </Field>

          {error ? <Alert tone="danger">{error}</Alert> : null}

          <Button type="submit" size="lg" block loading={loading}>
            {loading ? "Signing in…" : "Sign in"}
          </Button>
        </form>

        <p className="mt-6 text-center text-sm text-fg-subtle">
          Forgotten your password? Ask the lab administrator to reset it.
        </p>
      </div>
    </div>
  );
}
