// Languages. The English text is the key, so t("Save") shows "Save", "حفظ" or "Enregistrer".
// English needs no file. Each other language has one JSON file in src/locales.
import leftToRight from "bootstrap/dist/css/bootstrap.min.css?url";
import rightToLeft from "bootstrap/dist/css/bootstrap.rtl.min.css?url";
import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import ar from "./locales/ar.json";
import fr from "./locales/fr.json";

export const LANGUAGES = [["en", "English"], ["ar", "العربية"], ["fr", "Français"]];
const STORAGE_KEY = "labtrace.language";

export const isRtl = () => i18n.language === "ar";

// Bootstrap ships a mirrored copy of its styles for right-to-left languages. We load one of the two.
// It goes first in the page, so that our own styles.css can still override it.
const bootstrap = document.createElement("link");
bootstrap.rel = "stylesheet";
document.head.prepend(bootstrap);

function firstLanguage() {
  let saved = null;
  try { saved = localStorage.getItem(STORAGE_KEY); } catch { /* Storage can be blocked */ }
  const wanted = saved || navigator.language.slice(0, 2);
  return LANGUAGES.some(([code]) => code === wanted) ? wanted : "en";
}

i18n.on("languageChanged", (language) => {
  document.documentElement.lang = language;     // Screen readers choose their voice from this
  document.documentElement.dir = isRtl() ? "rtl" : "ltr";
  const styles = isRtl() ? rightToLeft : leftToRight;
  if (bootstrap.getAttribute("href") !== styles) bootstrap.href = styles;
  try { localStorage.setItem(STORAGE_KEY, language); } catch { /* The choice then lasts for this visit */ }
});

i18n.use(initReactI18next).init({
  resources: { ar: { translation: ar }, fr: { translation: fr } },
  lng: firstLanguage(),
  fallbackLng: "en",
  keySeparator: false,                          // Our keys are sentences and may contain "." and ":"
  nsSeparator: false,
  interpolation: { escapeValue: false },        // React already escapes text
});

// Dates in the chosen language. Arabic keeps the digits 0-9, like the charts and revision numbers.
export const dateLocale = () => (i18n.language === "ar" ? "ar-u-nu-latn" : i18n.language);

// The server writes notifications as "Omar · Record edited: Title (Workspace)". Only the action is translated.
export function translateNotification(text) {
  const parts = /^(.+?) · ([^:(]+?)(:.*| \(.*)$/.exec(text);
  return parts ? `${parts[1]} · ${i18n.t(parts[2])}${parts[3]}` : i18n.t(text);
}

export default i18n;
