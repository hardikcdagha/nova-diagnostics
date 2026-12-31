"use client";

/**
 * Doctor statements moved into Doctors: the list is at /admin/lab/doctors and
 * each doctor's orders, payments and statement are on their own page. Old
 * links and bookmarks land there (?doctor=<id> opens that doctor).
 */

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { Skeleton } from "@/components/ds";

export default function DoctorStatementsMoved() {
  const router = useRouter();
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("doctor");
    router.replace(id ? `/admin/lab/doctors/view/?id=${encodeURIComponent(id)}` : "/admin/lab/doctors/");
  }, [router]);
  return <Skeleton className="h-96 w-full" />;
}
