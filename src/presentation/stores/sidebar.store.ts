import { create } from "zustand";
import { persist } from "zustand/middleware";

interface SidebarState {
  /** Desktop back-office sidebar collapsed to icon rail. */
  collapsed: boolean;
  toggle: () => void;
  setCollapsed: (collapsed: boolean) => void;
}

/**
 * Persists the desktop sidebar collapse state. `skipHydration` keeps the first
 * client render matching the server (expanded), then AppSidebar rehydrates in
 * an effect — no hydration mismatch.
 */
export const useSidebarStore = create<SidebarState>()(
  persist(
    (set) => ({
      collapsed: false,
      toggle: () => set((s) => ({ collapsed: !s.collapsed })),
      setCollapsed: (collapsed) => set({ collapsed }),
    }),
    { name: "eo-sidebar-collapsed", version: 1, skipHydration: true },
  ),
);
