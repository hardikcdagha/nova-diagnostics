"use client";
import { GlobalSearch } from "@/components/lab/GlobalSearch";
import { usePathname } from "next/navigation";
import { StaffContext } from "@/components/admin/AdminLayoutShell";
import {
  AdminEmailProvider,
  AdminComposeEmailButton,
} from "@/components/admin/AdminEmailComposer";
import { FeedbackProvider } from "@/components/ds";
import { NewOrderShortcut } from "@/components/admin/NewOrderShortcut";
import { useStaffSession } from "../StaffSession";
import { nova } from "../tenant";

import "./operations.css";
import StaffShell from "../StaffShell";
export default function Operations({
  children,
}: {
  children: React.ReactNode;
}) {
  const path = usePathname().replace(/\/$/, "");
  const { user, logout } = useStaffSession();
  if (!nova)
    return <button onClick={() => location.assign("/")}>Return to CRM</button>;
  const admin = user.role === "admin";
  const restricted = ["/admin/users", "/admin/activity"].includes(path);
  return (
    <StaffContext.Provider
      key={user.id}
      value={{
        email: user.email,
        role: admin ? "admin" : user.role === "doctor" ? "doctor" : "staff",
        isAdmin: admin,
        canEdit: true,
        counts: { home: 0, prescription: 0, enquiry: 0 },
        refreshCounts: () => {},
      }}
    >
      <FeedbackProvider>
        <AdminEmailProvider>
          <NewOrderShortcut />
          <StaffShell
            user={user}
            logout={logout}
            current={path}
            search={<GlobalSearch />}
            actions={<AdminComposeEmailButton />}
          >
            <main
              id="main"
              className="mx-auto w-full max-w-[1440px] p-4 sm:p-7"
            >
              {restricted && !admin ? (
                <p>Administrator access required.</p>
              ) : (
                children
              )}
            </main>
          </StaffShell>
        </AdminEmailProvider>
      </FeedbackProvider>
    </StaffContext.Provider>
  );
}
