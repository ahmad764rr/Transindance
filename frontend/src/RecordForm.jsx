// The window for writing a new record or the next revision of an existing one.
import { useState } from "react";
import { Alert, Button, Col, Form, Modal, ProgressBar, Row } from "react-bootstrap";
import { upload } from "./api.js";
import { checkFiles, encodeFile } from "./files.js";
import Latex, { EXAMPLE } from "./Latex.jsx";
import { ActionForm, Choice, Field, KINDS, MATH_KINDS, isCurrent, labelOf, refOf, today, useLoad, useWorkspace } from "./ui.jsx";

export default function RecordForm({ record: opened, kind: firstKind = "Experiment", onClose }) {
  const { id } = useWorkspace();
  // Keep the revision that was open when editing began. Live updates must not change it, because
  // the backend compares it with the newest revision to detect that a teammate saved first.
  const [record] = useState(opened);
  const [kind, setKind] = useState(record?.kind || firstKind);
  const [latex, setLatex] = useState(record?.latex || "");
  const [inputs, setInputs] = useState(record?.inputs.split(" ").filter(Boolean) || []);
  const [files, setFiles] = useState([]);
  const [progress, setProgress] = useState(null);
  // A new revision only makes sense once something changed. The backend checks again on save.
  const [edited, setEdited] = useState(!record);
  const change = (setter) => (value) => { setter(value); setEdited(true); };
  const summaryNeeded = !(MATH_KINDS.includes(kind) && latex.trim());

  async function send({ files: _, ...values }) {
    await checkFiles(files);
    const attachments = await Promise.all(files.map((file, index) => encodeFile(file, values[`caption-${index}`])));
    const body = { ...values, kind, latex, inputs: inputs.join(" "), attachments, revision: record?.revision };
    if (files.length) setProgress(0);
    try {
      const saved = record
        ? await upload(`/api/records/${record.id}`, "PUT", body, setProgress)
        : await upload(`/api/workspaces/${id}/records`, "POST", body, setProgress);
      onClose();
      if (!saved.unchanged) location.hash = `#/${id}/notebook/${saved.id}`;
    } finally {
      setProgress(null);
    }
  }
  return (
    <Modal show onHide={onClose} size="xl" backdrop="static" aria-labelledby="record-form-title">
      <Modal.Header closeButton><Modal.Title id="record-form-title">{record ? "Edit record" : "New record"}</Modal.Title></Modal.Header>
      <Modal.Body>
        <ActionForm submit={record ? `Save as revision ${record.revision + 1}` : "Save record"} onSubmit={send}
          ready={edited} waiting="Change something to save a new revision." onInput={() => setEdited(true)}>
          <Row>
            <Col md={8}><Field label="Title" name="title" defaultValue={record?.title} required maxLength={160} /></Col>
            <Col md={4}><Choice label="Type" name="kind" value={kind} onChange={(event) => change(setKind)(event.target.value)}
              options={KINDS.map((name) => [name, name])} /></Col>
            <Col md={8}><Field label="Project" name="project" defaultValue={record?.project} required maxLength={100} /></Col>
            <Col md={4}><Field label="Date of the work" name="performed_on" type="date" defaultValue={record?.performed_on || today()} required /></Col>
          </Row>
          <LatexEditor value={latex} onChange={change(setLatex)} open={MATH_KINDS.includes(kind) || Boolean(latex)} />
          <Field label="Question" name="problem" as="textarea" rows={2} defaultValue={record?.problem} required={summaryNeeded} maxLength={500} />
          <Field label="Method" name="method" as="textarea" rows={3} defaultValue={record?.method} required={summaryNeeded} maxLength={12000} />
          <Field label="Results" name="results" as="textarea" rows={3} defaultValue={record?.results} required={summaryNeeded} maxLength={12000} />
          <SourcePicker recordId={record?.id} chosen={inputs} onChange={change(setInputs)} />
          <details className="mb-3">
            <summary className="mb-2">More details (optional)</summary>
            <Field label="Setup and assumptions" name="context" as="textarea" defaultValue={record?.context} maxLength={12000} />
            <Field label="Equipment, one per line" name="assets" as="textarea" defaultValue={record?.assets} maxLength={12000} />
            <Field label="Limitations" name="quality" as="textarea" defaultValue={record?.quality} maxLength={12000} />
          </details>
          <Field label="Files" name="files" type="file" multiple onChange={(event) => change(setFiles)([...event.target.files])}
            hint="Up to 3 files of 5 MiB each: photos, CSV, PDF, Office documents, text or code." />
          {files.map((file, index) => file.type.startsWith("image/") && (
            <Field key={file.name} label={`Caption for ${file.name}`} name={`caption-${index}`} maxLength={300} />
          ))}
          {progress !== null && <ProgressBar now={progress} label={`${progress}%`} className="mb-3" />}
        </ActionForm>
      </Modal.Body>
    </Modal>
  );
}

function LatexEditor({ value, onChange, open }) {
  const [message, setMessage] = useState("");
  async function importFile(event) {
    const file = event.target.files[0];
    if (!file) return;
    const source = await file.text();
    if (source.length > 48000) setMessage("Choose a .tex file of up to 48,000 characters.");
    else { onChange(source); setMessage(`${file.name} imported.`); }
  }
  return (
    <details className="mb-3" open={open}>
      <summary className="mb-2">Mathematics (LaTeX)</summary>
      <Row>
        <Col lg={6}>
          <Form.Label htmlFor="latex">Source</Form.Label>
          <Form.Control id="latex" as="textarea" rows={12} className="font-monospace" maxLength={48000} spellCheck={false}
            value={value} onChange={(event) => onChange(event.target.value)} />
          <div className="d-flex flex-wrap gap-2 my-2">
            <Button size="sm" variant="outline-primary" onClick={() => onChange(`${value}\n${EXAMPLE}`.trim())}>Insert an example</Button>
            <Form.Control size="sm" type="file" accept=".tex" className="w-auto" aria-label="Import a .tex file" onChange={importFile} />
          </div>
          {message && <Alert variant="info" className="py-2">{message}</Alert>}
        </Col>
        <Col lg={6}><p className="mb-2">Preview</p><div className="border rounded p-3"><Latex source={value} /></div></Col>
      </Row>
    </details>
  );
}

// Choose the exact revisions this work relies on. These become arrows in the dependency map.
function SourcePicker({ recordId, chosen, onChange }) {
  const { id } = useWorkspace();
  const [words, setWords] = useState("");
  const { data } = useLoad(`/api/workspaces/${id}/catalog`);
  const choices = (data?.records || []).filter((item) => item.id !== recordId && (isCurrent(item) || chosen.includes(refOf(item)))
    && item.title.toLowerCase().includes(words.toLowerCase()));
  const toggle = (reference) => onChange(chosen.includes(reference) ? chosen.filter((item) => item !== reference) : [...chosen, reference]);
  return (
    <fieldset className="border rounded p-3 mb-3">
      <legend className="fs-6 fw-semibold">Sources: which records does this rely on?</legend>
      <Form.Control size="sm" type="search" className="mb-2" placeholder="Find a title" aria-label="Find a source" value={words}
        onChange={(event) => setWords(event.target.value)} />
      <div className="source-picker">
        {choices.map((item) => <Form.Check key={refOf(item)} id={`source-${refOf(item)}`} checked={chosen.includes(refOf(item))}
          onChange={() => toggle(refOf(item))} label={labelOf(item) + (isCurrent(item) ? "" : " (older revision)")} />)}
        {!choices.length && <span className="text-secondary">No other records to choose.</span>}
      </div>
    </fieldset>
  );
}
