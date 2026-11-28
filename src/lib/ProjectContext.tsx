"use client";

import React, { createContext, useContext } from "react";

const ProjectNameContext = createContext<string>("");

export function ProjectNameProvider({ name, children }: { name: string; children: React.ReactNode }) {
  return <ProjectNameContext.Provider value={name}>{children}</ProjectNameContext.Provider>;
}

export function useProjectName(): string {
  return useContext(ProjectNameContext);
}
