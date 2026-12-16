// Small building blocks shared by every screen.
import { createContext, useContext, useEffect, useReducer, useState } from "react";
import { Alert, Button, Card, Form, Spinner } from "react-bootstrap";
import { useTranslation } from "react-i18next";
import { api } from "./api.js";
import { dateLocale } from "./i18n.js";

// The open workspace: { id, name, role, canEdit, user, changes }. "changes" goes up after each live update.
export const WorkspaceContext = createContext({ changes: 0 });
export const useWorkspace = () => useContext(WorkspaceContext);

// Load data from the backend. Loads again when the path changes or a teammate saves something.
export function useLoad(path) {
  const { changes } = useWorkspace();
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [version, reload] = useReducer((number) => number + 1, 0);
  useEffect(() => {
    let current = true; // Ignore an old answer that arrives after a newer request
    api(path).then(
      (reply) => { if (current) { setData(reply); setError(""); } },
      (failure) => { if (current) setError(failure.message); },
    );
    return () => { current = false; };
  }, [path, changes, version]);
  return { data, error, reload };
}

export function Loading({ error }) {
  const { t } = useTranslation();
  return error ? <Alert variant="danger">{t(error)}</Alert> : <Spinner role="status" aria-label={t("Loading")} />;
}

// A form that sends its values, blocks double clicks and shows errors from the backend.
export function ActionForm({ onSubmit, submit, variant = "primary", reset = false, children, ...rest }) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function send(event) {
    event.preventDefault();
    const form = event.currentTarget;
    setBusy(true);
    setError("");
    try {
      await onSubmit(Object.fromEntries(new FormData(form)));
      if (reset) form.reset();
    } catch (failure) {
      setError(failure.message);
    }
    setBusy(false);
  }
  return (
    <Form onSubmit={send} {...rest}>
      {children}
      {error && <Alert variant="danger" className="py-2">{t(error)}</Alert>}
      <Button type="submit" variant={variant} disabled={busy}>{busy ? t("Saving…") : submit}</Button>
    </Form>
  );
}

export function Field({ label, name, hint, className = "mb-3", ...input }) {
  return (
    <Form.Group controlId={`field-${name}`} className={className}>
      <Form.Label>{label}</Form.Label>
      <Form.Control name={name} {...input} />
      {hint && <Form.Text>{hint}</Form.Text>}
    </Form.Group>
  );
}

// options is a list of [value, label]
export function Choice({ label, name, options, className = "mb-3", ...input }) {
  return (
    <Form.Group controlId={`field-${name}`} className={className}>
      <Form.Label>{label}</Form.Label>
      <Form.Select name={name} {...input}>
        {options.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
      </Form.Select>
    </Form.Group>
  );
}

export function Section({ title, children, className = "" }) {
  return (
    <Card className={`mb-3 ${className}`}>
      <Card.Body>
        {title && <Card.Title as="h2" className="h5">{title}</Card.Title>}
        {children}
      </Card.Body>
    </Card>
  );
}

// One titled paragraph. Shows nothing when the text is empty.
export function Detail({ title, text }) {
  const { t } = useTranslation();
  return text ? <div className="mb-3"><h3 className="h6 mb-1">{t(title)}</h3><p className="prose mb-0">{text}</p></div> : null;
}

export const Empty = ({ children }) => <p className="text-secondary mb-0">{children}</p>;
export const refOf = (record) => `${record.id}@${record.revision}`;
export const labelOf = (record) => `${record.title} · r${record.revision}`;
export const isCurrent = (record) => record.revision === record.current;
export const showDate = (value) => new Date(`${value.slice(0, 10)}T12:00:00`).toLocaleDateString(dateLocale(), { dateStyle: "medium" });
export const showTime = (value) => new Date(value).toLocaleString(dateLocale(), { dateStyle: "medium", timeStyle: "short" });
export function today() {
  const now = new Date();
  return new Date(now - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

export const MATH_KINDS = ["Math paper", "Proof", "Derivation", "Theorem", "Lemma", "Math notes"];
export const KINDS = ["Experiment", "Dataset", "Analysis", "Simulation", "Simulation validation", "Baseline comparison",
  "Field observation", "Decision", "Workaround", ...MATH_KINDS];
export const TEXT_FIELDS = [["problem", "Question"], ["context", "Setup and assumptions"], ["method", "Method"],
  ["results", "Results"], ["assets", "Equipment"], ["quality", "Limitations"]];
