import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { Audience } from "./present/Audience";
import "./styles/app.css";

const root = document.getElementById("root");
if (!root) throw new Error("Missing #root element");
const isAudience = new URLSearchParams(window.location.search).get("view") === "audience";
createRoot(root).render(<StrictMode>{isAudience ? <Audience /> : <App />}</StrictMode>);
