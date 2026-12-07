import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { PlayerWindowApp } from "./player/PlayerScreen";
import "./styles/app.css";

const root = document.getElementById("root");
if (!root) throw new Error("Missing #root element");
createRoot(root).render(
  <StrictMode>
    {location.hash === "#player" ? <PlayerWindowApp /> : <App />}
  </StrictMode>,
);
