import "bootstrap/dist/css/bootstrap.min.css";
import "katex/dist/katex.min.css";
import "./styles.css";
import "./i18n.js";
import { createRoot } from "react-dom/client";
import App from "./App.jsx";
import { PrivacyPage, TermsPage } from "./Legal.jsx";

const pages = { "/privacy": PrivacyPage, "/terms": TermsPage };
const Page = pages[location.pathname] || App;
createRoot(document.getElementById("root")).render(<Page />);
