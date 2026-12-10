import { lazy, Suspense } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { lazyNamed } from "./services/lazy";

// each window only loads its own tree (the overlay never pulls in the router, pages or dnd-kit)
const Overlay = lazyNamed(() => import("./Overlay"), "Overlay");
const Dashboard = lazy(() => import("./Dashboard"));

export function App() {
  const label = getCurrentWindow().label;
  return <Suspense fallback={null}>{label === "buddy" ? <Overlay /> : <Dashboard />}</Suspense>;
}
