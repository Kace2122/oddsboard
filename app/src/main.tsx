import "./polyfills";
import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import "./index.css";

// Static imports are safe here: "./polyfills" is listed first, so the Buffer
// polyfill module evaluates before App's Solana SDK imports. (Setting
// globalThis.Buffer in this file's body would be too late — ESM imports are
// hoisted above it — which is why the polyfill lives in its own module.)
ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
