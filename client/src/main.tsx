import { createRoot } from "react-dom/client";
import App from "./App";
import { applyStoredTheme } from "./lib/theme";
import "@fontsource/ibm-plex-sans/400.css";
import "@fontsource/ibm-plex-sans/500.css";
import "@fontsource/ibm-plex-sans/600.css";
import "@fontsource/ibm-plex-mono/latin-400.css";
import "@fontsource/ibm-plex-mono/latin-500.css";
import "@fontsource/marcellus/latin-400.css";
import "@fontsource/cormorant-garamond/latin-500.css";
import "@fontsource/cormorant-garamond/latin-500-italic.css";
import "./index.css";
import "./styles/house.css";

// Before the first paint, so the login screen is themed too.
//
// The faces above are files of this console, stored with it; until one has come, or if none does, the words are
// drawn in the computer's own.
applyStoredTheme();

createRoot(document.getElementById("root")!).render(<App />);
