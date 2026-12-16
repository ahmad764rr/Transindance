// Windows for looking at a CSV file or a photo with numbered notes.
import { useEffect, useState } from "react";
import { Button, Modal, Table } from "react-bootstrap";
import { api } from "./api.js";
import { readCsv } from "./files.js";
import { Plot } from "./Charts.jsx";
import { ActionForm, Field, Loading, useLoad, useWorkspace } from "./ui.jsx";

function Window({ title, onClose, children }) {
  return (
    <Modal show onHide={onClose} size="lg" aria-labelledby="window-title">
      <Modal.Header closeButton><Modal.Title id="window-title" className="text-break">{title}</Modal.Title></Modal.Header>
      <Modal.Body>{children}</Modal.Body>
    </Modal>
  );
}

export function CsvModal({ file, onClose }) {
  const [data, setData] = useState(null);
  useEffect(() => { readCsv(file).then(setData); }, [file]);
  return (
    <Window title={file.name} onClose={onClose}>
      {!data ? <Loading /> : <>
        <Plot sets={[{ name: file.name, ...data }]} />
        <h3 className="h6 mt-4">First 20 of {data.rows.length} rows</h3>
        <Table responsive size="sm">
          <thead><tr>{data.columns.map((name) => <th key={name}>{name}</th>)}</tr></thead>
          <tbody>{data.rows.slice(0, 20).map((row, index) => <tr key={index}>{data.columns.map((name) => <td key={name}>{row[name]}</td>)}</tr>)}</tbody>
        </Table>
      </>}
    </Window>
  );
}

export function PhotoModal({ file, onClose }) {
  const { id, canEdit } = useWorkspace();
  const { data, error, reload } = useLoad(`/api/workspaces/${id}/reviews`);
  const [place, setPlace] = useState(null);
  const notes = (data?.photo_notes || []).filter((item) => item.attachment === file.id);
  const pins = notes.filter((item) => !item.parent);
  const send = async (values) => {
    await api(`/api/attachments/${file.id}/notes`, "POST", values);
    setPlace(null);
    reload();
  };
  function choosePlace(event) {
    const box = event.currentTarget.getBoundingClientRect();
    setPlace({ x: Math.round((100 * (event.clientX - box.left)) / box.width), y: Math.round((100 * (event.clientY - box.top)) / box.height) });
  }
  return (
    <Window title={file.caption || file.name} onClose={onClose}>
      <div className="photo">
        <img className="img-fluid rounded" src={`/api/attachments/${file.id}/photo`} alt={file.caption || file.name} onClick={canEdit ? choosePlace : undefined} />
        {[...pins, ...(place ? [place] : [])].map((pin, index) => (
          <span key={index} className="pin badge rounded-pill bg-primary border border-white" style={{ left: `${pin.x}%`, top: `${pin.y}%` }}>{index + 1}</span>
        ))}
      </div>
      {error && <Loading error={error} />}
      {pins.map((pin, index) => (
        <div key={pin.id} className="border-bottom py-3">
          <p className="prose mb-1"><strong>{index + 1}. {pin.author}:</strong> {pin.note}</p>
          {notes.filter((item) => item.parent === pin.id).map((reply) => <p key={reply.id} className="prose ms-4 mb-1"><strong>{reply.author}:</strong> {reply.note}</p>)}
          {canEdit && <details className="ms-4"><summary>Reply</summary>
            <ActionForm submit="Send reply" variant="outline-primary" reset onSubmit={(values) => send({ ...values, parent: pin.id })}>
              <Field label="Reply" name="note" required maxLength={1000} className="my-2" />
            </ActionForm></details>}
        </div>
      ))}
      {canEdit && (place
        ? <ActionForm submit={`Save note ${pins.length + 1}`} className="mt-3" onSubmit={(values) => send({ ...values, ...place })}>
            <Field label={`Note ${pins.length + 1}`} name="note" required maxLength={1000} autoFocus />
          </ActionForm>
        : <p className="mt-3 mb-0">Click the photo to add a note. <Button variant="link" className="p-0 align-baseline" onClick={() => setPlace({ x: 50, y: 50 })}>Add one in the middle</Button></p>)}
    </Window>
  );
}
