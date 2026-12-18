import React from "react";import{createRoot}from"react-dom/client";import App from "./App";import "./style.css";
document.documentElement.dataset.theme=localStorage.getItem("sense_studio_theme")==="light"?"light":"dark";
createRoot(document.getElementById("root")!).render(<React.StrictMode><App/></React.StrictMode>);