import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import "./theme.css";
import "./styles/editor.css";
import { setupPwaUpdates } from "./lib/pwa";
import { isMacDesktop } from "./lib/platform";

setupPwaUpdates();

// 신호등 버튼 자리(--titlebar)는 창이 살아 있는 동안 바뀌지 않는다 — 렌더 전에 한 번만 세운다.
if (isMacDesktop) document.documentElement.dataset.titlebar = "overlay";

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
