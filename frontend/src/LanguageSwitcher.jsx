import { Form } from "react-bootstrap";
import { useTranslation } from "react-i18next";
import { LANGUAGES } from "./i18n.js";

export default function LanguageSwitcher() {
  const { t, i18n } = useTranslation();
  return (
    <Form.Select size="sm" className="w-auto" aria-label={t("Language")} value={i18n.language}
      onChange={(event) => i18n.changeLanguage(event.target.value)}>
      {LANGUAGES.map(([code, name]) => <option key={code} value={code} lang={code}>{name}</option>)}
    </Form.Select>
  );
}
