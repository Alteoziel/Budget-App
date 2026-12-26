import type { Metadata } from "next";
import { Suspense } from "react";
import { DemoApp } from "@/components/demo/DemoApp";

export const metadata: Metadata = {
  title: "Demo · Alte' Budgeting",
  description: "Try the budget app with made-up money. No account needed, and nothing is saved.",
};

/**
 * No sign-in, no database: the demo draws every screen itself. It lives in the
 * layout, which stays put between pages, so changes last until a reload.
 */
export default function DemoLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <Suspense>
        <DemoApp />
      </Suspense>
      {children}
    </>
  );
}
