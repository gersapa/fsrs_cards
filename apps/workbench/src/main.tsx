import "dockview-react/dist/styles/dockview.css";
import "./styles/tokens.css";
import "./styles/base.css";
import "./styles/dockview-theme.css";

import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { App } from "./app/App";
import {
  initCardFontScale,
  installCardFontScaleShortcuts,
} from "./theme/cardFontScale";
import { initTheme } from "./theme/theme";

initTheme();
initCardFontScale();
installCardFontScaleShortcuts();

const root = document.getElementById("root");
if (!root) {
  throw new Error("Root element not found.");
}

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
