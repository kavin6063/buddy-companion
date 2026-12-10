import { createRoot } from "react-dom/client";
import { App } from "./App";
import "@fontsource/bangers/400.css";
import "./styles/theme.css";

const root = document.getElementById("root");
if (!root) throw new Error("index.html is missing the #root element");
createRoot(root).render(<App />);
