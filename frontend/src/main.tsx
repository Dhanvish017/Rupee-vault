import React from "react";
import ReactDOM from "react-dom/client";
import "./theme";
import App from "./App";
import "./styles.css";
import "./admin-styles.css";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
