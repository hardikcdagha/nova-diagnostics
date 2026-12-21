"use client";
import Select from "../Select";
import { usePathname } from "next/navigation";
import { StaffContext } from "@/components/admin/AdminLayoutShell";
import {
  AdminEmailProvider,
  AdminComposeEmailButton,
} from "@/components/admin/AdminEmailComposer";
import { FeedbackProvider } from "@/components/ds";
import { NewOrderShortcut } from "@/components/admin/NewOrderShortcut";
import Workspace from "../Workspace";
import { nova } from "../tenant";
import { operations } from "../operations";
import "./operations.css";
import Brand from "../Brand";
export default function Operations({
  children,
}: {
  children: React.ReactNode;
}) {
  const path = usePathname().replace(/\/$/, "");
  if (!nova)
    return <button onClick={() => location.assign("/")}>Return to CRM</button>;
  return (
    <Workspace
      Content={({ user, logout }) => {
        const admin = user.role === "admin";
        const restricted = ["/admin/users", "/admin/activity"].includes(path);
        const links = admin
          ? [
              ...operations,
              ["Staff access", "users"],
              ["Audit log", "activity"],
            ]
          : operations;
        return (
          <StaffContext.Provider
            key={user.id}
            value={{
              email: user.email,
              role: admin
                ? "admin"
                : user.role === "doctor"
                  ? "doctor"
                  : "staff",
              isAdmin: admin,
              canEdit: true,
              counts: { home: 0, prescription: 0, enquiry: 0 },
              refreshCounts: () => {},
            }}
          >
            <FeedbackProvider>
              <AdminEmailProvider>
                <NewOrderShortcut />
                <header className="nova-header print:hidden">
                  <Brand />
                  <div className="operationsBar topPill">
                    <button onClick={() => location.assign("/")}>
                      ← Nova CRM
                    </button>
                    <a href="/admin/">Operations</a>
                    <Select
                      aria-label="Open workflow"
                      value={path.slice(7)}
                      onChange={(e) => {
                        if (e.target.value)
                          location.assign("/admin/" + e.target.value + "/");
                      }}
                    >
                      <option value="">Choose workflow</option>
                      {links.map(([title, url]) => (
                        <option value={url} key={url}>
                          {title}
                        </option>
                      ))}
                    </Select>
                    <AdminComposeEmailButton />
                    <button onClick={logout}>Sign out</button>
                  </div>
                </header>
                <main
                  id="main"
                  className="mx-auto w-full max-w-[1440px] p-4 sm:p-7"
                >
                  {restricted && !admin ? (
                    <p>Administrator access required.</p>
                  ) : path === "/admin" ? (
                    <>
                      <p className="opsKicker">NOVA CRM　›　WORKSPACE</p>
                      <h1>Nova operations</h1>
                      <div className="opsDirectory">
                        {links.map(([title, url]) => (
                          <a
                            className="opsRoute"
                            key={url}
                            href={"/admin/" + url + "/"}
                          >
                            {title} <span>↗</span>
                          </a>
                        ))}
                      </div>
                    </>
                  ) : (
                    children
                  )}
                </main>
              </AdminEmailProvider>
            </FeedbackProvider>
          </StaffContext.Provider>
        );
      }}
    />
  );
}
