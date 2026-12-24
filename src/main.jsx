import React from "react";
import { createRoot } from "react-dom/client";
import App from "./App.jsx";
import { DesktopSticky } from "./components/DesktopSticky.jsx";
import "./styles.css";

const windowType = window.sherlly?.windowType;
const isSticky = ["tasks", "vault"].includes(windowType);
if (isSticky) {
  document.body.classList.add("desktop-sticky-page");
  document.title = windowType === "vault" ? "安全速记便签 · Sherlly" : "任务便签 · Sherlly";
}

createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    {isSticky ? <DesktopSticky kind={windowType} /> : <App />}
  </React.StrictMode>,
);

const canRegisterServiceWorker =
  "serviceWorker" in navigator &&
  (import.meta.env.PROD || ["localhost", "127.0.0.1"].includes(window.location.hostname));

if (canRegisterServiceWorker && !isSticky) {
  window.addEventListener("load", () => {
    // 相对路径注册：部署在子路径（如 GitHub Pages 的 /assistant/）时绝对路径 /sw.js 会 404。
    navigator.serviceWorker.register("./sw.js").catch((error) => console.error(error));
  });
}
