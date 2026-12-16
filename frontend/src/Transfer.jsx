// Export and import a whole workspace, and act on several records at once (bulk operations).
import { useState } from "react";
import { Alert, Button, ButtonGroup, Dropdown, Form, Modal, ProgressBar, Table } from "react-bootstrap";
import { api, upload } from "./api.js";
import { useWorkspace } from "./ui.jsx";

const MAX_IMPORT_BYTES = 20 * 1024 * 1024;   // The server accepts 24 MiB, and JSON text grows a little when sent

export function ExportImport() {
  const { id, canEdit } = useWorkspace();
  const [importing, setImporting] = useState(false);
  return (
    <>
      <Dropdown as={ButtonGroup}>
        <Dropdown.Toggle variant="outline-primary" id="export-menu">Export</Dropdown.Toggle>
        <Dropdown.Menu>
          <Dropdown.Item href={`/api/workspaces/${id}/export.json`} download>
            Everything (JSON)<div className="small text-secondary">Revisions, sources, files, comments, equipment</div>
          </Dropdown.Item>
          <Dropdown.Item href={`/api/workspaces/${id}/export.csv`} download>
            Records table (CSV)<div className="small text-secondary">Current revisions, for a spreadsheet</div>
          </Dropdown.Item>
        </Dropdown.Menu>
      </Dropdown>
      {canEdit && <Button variant="outline-primary" onClick={() => setImporting(true)}>Import</Button>}
      {importing && <ImportDialog onClose={() => setImporting(false)} />}
    </>
  );
}

function ImportDialog({ onClose }) {
  const { id, name } = useWorkspace();
  const [data, setData] = useState(null);         // The parsed file
  const [preview, setPreview] = useState(null);   // What the server found in it
  const [error, setError] = useState("");
  const [progress, setProgress] = useState(null);
  const [done, setDone] = useState(null);

  async function choose(event) {
    const file = event.target.files[0];
    setData(null); setPreview(null); setError(""); setDone(null);
    if (!file) return;
    try {
      if (file.size > MAX_IMPORT_BYTES) throw new Error("Choose a file of up to 20 MiB. Export without large files, or split it.");
      const parsed = JSON.parse(await file.text());
      if (parsed?.format !== "labtrace-workspace") throw new Error("This is not a LabTrace export. Use a file made with Export → Everything (JSON).");
      setData(parsed);
      setProgress(0);
      setPreview(await upload(`/api/workspaces/${id}/import?preview=1`, "POST", parsed, setProgress));
    } catch (failure) {
      setError(failure instanceof SyntaxError ? "The file is not valid JSON." : failure.message);
    }
    setProgress(null);
  }
  async function confirm() {
    setError("");
    setProgress(0);
    try {
      setDone(await upload(`/api/workspaces/${id}/import`, "POST", data, setProgress));
    } catch (failure) {
      setError(failure.message);
    }
    setProgress(null);
  }
  return (
    <Modal show onHide={onClose} aria-labelledby="import-title">
      <Modal.Header closeButton><Modal.Title id="import-title">Import into {name}</Modal.Title></Modal.Header>
      <Modal.Body>
        {done ? <Alert variant="success" className="mb-0">Imported {done.records} records with {done.revisions} revisions.</Alert> : <>
          <p>Choose a JSON export of a LabTrace workspace. Its records are added here as new records, and their sources keep
            pointing at the same revisions. You become their author; the original names stay in the imported comments.</p>
          <Form.Group controlId="import-file" className="mb-3">
            <Form.Label>Export file</Form.Label>
            <Form.Control type="file" accept=".json,application/json" onChange={choose} />
          </Form.Group>
          {progress !== null && <ProgressBar now={progress} label={`${progress}%`} className="mb-3" />}
          {error && <Alert variant="danger">{error}</Alert>}
          {preview && <>
            <p className="mb-2">The file is valid{preview.workspace && <> (from <strong>{preview.workspace}</strong>)</>}. It will add:</p>
            <Table size="sm" className="mb-2">
              <tbody>
                {[["Records", preview.records], ["Revisions", preview.revisions], ["Files", preview.files],
                  ["Comments", preview.comments], ["Equipment entries", preview.equipment]].map(([label, count]) => (
                  <tr key={label}><td>{label}</td><td className="text-end">{count}</td></tr>
                ))}
              </tbody>
            </Table>
            {preview.titles.length > 0 && <p className="small text-secondary">Including: {preview.titles.join(", ")}{preview.records > preview.titles.length && "…"}</p>}
          </>}
        </>}
      </Modal.Body>
      <Modal.Footer>
        <Button variant="outline-primary" onClick={onClose}>{done ? "Close" : "Cancel"}</Button>
        {!done && <Button disabled={!preview || progress !== null} onClick={confirm}>Import {preview ? `${preview.records} records` : ""}</Button>}
      </Modal.Footer>
    </Modal>
  );
}

// Shown above the record list while some records are ticked.
export function BulkBar({ chosen, projects, onDone }) {
  const { id } = useWorkspace();
  const [project, setProject] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function act(body, question) {
    if (question && !window.confirm(question)) return;
    setBusy(true);
    setError("");
    try {
      await api(`/api/workspaces/${id}/records/bulk`, "POST", { ...body, ids: chosen });
      onDone();
    } catch (failure) {
      setError(failure.message);
    }
    setBusy(false);
  }
  const count = `${chosen.length} ${chosen.length === 1 ? "record" : "records"}`;
  return (
    <div className="border rounded bg-white p-3 mb-3" role="region" aria-label="Actions for the chosen records">
      <Form className="d-flex flex-wrap align-items-end gap-2" onSubmit={(event) => {
        event.preventDefault();
        act({ action: "move", project: project.trim() });
      }}>
        <strong className="me-2 align-self-center">{count} chosen</strong>
        <Form.Group controlId="bulk-project">
          <Form.Label className="small mb-1">Move to project</Form.Label>
          <Form.Control size="sm" list="bulk-projects" required maxLength={100} value={project}
            onChange={(event) => setProject(event.target.value)} />
          <datalist id="bulk-projects">{projects.map((item) => <option key={item} value={item} />)}</datalist>
        </Form.Group>
        <Button size="sm" type="submit" disabled={busy || !project.trim()}>Move</Button>
        <Button size="sm" variant="outline-danger" disabled={busy}
          onClick={() => act({ action: "delete" }, `Delete ${count}? This cannot be undone.`)}>Delete</Button>
        <Button size="sm" variant="link" onClick={() => onDone()}>Clear selection</Button>
      </Form>
      {error && <Alert variant="danger" className="py-2 mt-2 mb-0">{error}</Alert>}
    </div>
  );
}
