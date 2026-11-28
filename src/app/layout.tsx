import type { Metadata } from "next";
import React from "react";
import "@/app/globals.css";
import { getProjectName } from "@/lib/data";
import { ProjectNameProvider } from "@/lib/ProjectContext";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const name = await getProjectName();
  return {
    title: name ? `${name} · Släktforskning` : "Släktforskning",
    description: "Släktforskning och DNA-kluster",
    icons: { icon: "/favicon.svg" },
  };
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const projectName = await getProjectName();
  return (
    <html lang="sv">
      <body>
        <ProjectNameProvider name={projectName}>{children}</ProjectNameProvider>
      </body>
    </html>
  );
}
