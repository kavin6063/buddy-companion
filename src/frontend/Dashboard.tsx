import { Suspense, useEffect, useState } from "react";
import { HashRouter, Route, Routes, useNavigate } from "react-router-dom";
import { listen } from "@tauri-apps/api/event";
import { EVENTS } from "@shared/constants";
import { ensureReady } from "./services/api";
import { useSuit } from "./services/storage";
import { Sidebar } from "./components/layout/Sidebar";
import { Page } from "./components/ui";
import { lazyNamed } from "./services/lazy";

const Home = lazyNamed(() => import("./pages/Home"), "Home");
const Tasks = lazyNamed(() => import("./pages/Tasks"), "Tasks");
const Habits = lazyNamed(() => import("./pages/Habits"), "Habits");
const Mood = lazyNamed(() => import("./pages/Mood"), "Mood");
const Recipes = lazyNamed(() => import("./pages/Recipes"), "Recipes");
const Developer = lazyNamed(() => import("./pages/Developer"), "Developer");
const Settings = lazyNamed(() => import("./pages/Settings"), "Settings");
const Tools = lazyNamed(() => import("./pages/Tools"), "Tools");

function NavListener() {
  const nav = useNavigate();
  useEffect(() => {
    const un = listen<string>(EVENTS.navigate, (e) => nav(e.payload));
    return () => void un.then((f) => f());
  }, [nav]);
  return null;
}

export default function Dashboard() {
  useSuit();
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    ensureReady()
      .then(() => setReady(true))
      .catch((e) => setError(String(e)));
  }, []);
  return (
    <HashRouter>
      <NavListener />
      <div className="flex h-full bg-bg bg-[image:var(--web)] bg-[length:900px] bg-left-top bg-no-repeat">
        <Sidebar />
        <main id="main" className="relative flex-1 overflow-y-auto">
          <div className="sticky top-0 z-[5] h-7" data-tauri-drag-region />
          {error ? (
            <Page className="text-[13px] text-warn">Couldn't open database: {error}</Page>
          ) : !ready ? (
            <Page className="text-muted">Loading…</Page>
          ) : (
            <Suspense fallback={<Page className="text-muted">Loading…</Page>}>
              <Routes>
                <Route path="/" element={<Home />} />
                <Route path="/tasks" element={<Tasks />} />
                <Route path="/habits" element={<Habits />} />
                <Route path="/mood" element={<Mood />} />
                <Route path="/recipes" element={<Recipes />} />
                <Route path="/developer" element={<Developer />} />
                <Route path="/settings" element={<Settings />} />
                <Route path="/tools" element={<Tools />} />
              </Routes>
            </Suspense>
          )}
        </main>
      </div>
    </HashRouter>
  );
}
