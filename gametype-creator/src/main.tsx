import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { isTauriDesktop } from "./core/bridge";
import "./index.css";

if (isTauriDesktop()) {
  document.documentElement.dataset.desktop = "1";
}

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
