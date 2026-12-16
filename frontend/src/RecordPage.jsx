// One record: its content, earlier revisions, sources, files, reviews and discussion.
import { useState } from "react";
import { Alert, Badge, Button, Col, Form, Row } from "react-bootstrap";
import { api } from "./api.js";
import { CsvModal, PhotoModal } from "./Attachments.jsx";
import { filesAt, hasPreview, isCsv } from "./files.js";
import Latex, { downloadTex } from "./Latex.jsx";
import { readBookmarks } from "./Notebook.jsx";
import RecordForm from "./RecordForm.jsx";
import { ActionForm, Choice, Detail, Empty, Field, Loading, Section, TEXT_FIELDS, labelOf, refOf, showDate, showTime, useLoad, useWorkspace } from "./ui.jsx";

export default function RecordPage({ id }) {
  const { id: workspaceId, canEdit, role, user } = useWorkspace();
  const { data: record, error, reload } = useLoad(`/api/records/${id}`);
  const { data: catalog } = useLoad(`/api/workspaces/${workspaceId}/catalog`);
  const [chosen, setChosen] = useState(null);      // An older revision, or null for the current one
  const [editing, setEditing] = useState(false);
  const [failure, setFailure] = useState("");
  if (!record) return <Loading error={error} />;
  if (record.workspace_id !== workspaceId) return <Alert variant="info">This record belongs to another workspace.</Alert>;

  const number = chosen || record.revision;
  const shown = record.revisions.find((item) => item.revision === number);
  const previous = record.revisions.find((item) => item.revision === number - 1);
  const content = shown.snapshot;
  const toCheck = (catalog?.changes || []).filter((item) => item.record === `${id}@${record.revision}` && !item.check);

  async function act(action) {
    setFailure("");
    try { await action(); } catch (problem) { setFailure(problem.message); }
  }
  const remove = () => act(async () => {
    if (!window.confirm("Delete this record with all its revisions, files and comments?")) return;
    await api(`/api/records/${id}`, "DELETE");
    location.hash = `#/${workspaceId}/notebook`;
  });
  return (
    <>
      <a href={`#/${workspaceId}/notebook`}>Back to all records</a>
      <div className="d-flex flex-wrap justify-content-between gap-3 my-3">
        <div>
          <Badge bg="primary">{content.kind}</Badge>
          <h2 className="my-1">{content.title}</h2>
          <span className="text-secondary">{content.project} · {showDate(content.performed_on)} · {record.author}</span>
        </div>
        <div className="d-flex flex-wrap gap-2 align-items-start no-print">
          <Bookmark id={id} userId={user.id} />
          {content.latex && <Button variant="outline-primary" onClick={() => downloadTex(content)}>Download .tex</Button>}
          {canEdit && <Button onClick={() => setEditing(true)}>Edit</Button>}
          {canEdit && (role === "owner" || record.author_id === user.id) && <Button variant="outline-danger" onClick={remove}>Delete</Button>}
        </div>
      </div>
      {failure && <Alert variant="danger">{failure}</Alert>}
      {toCheck.length > 0 && <Alert variant="warning">
        A source of this record has changed. <a href={`#/${workspaceId}/dependencies`}>Check whether it still holds</a>.
      </Alert>}
      <Row>
        <Col lg={8}>
          <Section>
            {content.latex && <Latex source={content.latex} />}
            {TEXT_FIELDS.map(([key, title]) => <Detail key={key} title={title} text={content[key]} />)}
          </Section>
          <Files record={record} number={number} canEdit={canEdit && !chosen} act={act} reload={reload} />
          <Discussion record={record} canEdit={canEdit} reload={reload} />
        </Col>
        <Col lg={4}>
          <Section title="Revisions">
            <Form.Select aria-label="Revision" value={number} onChange={(event) =>
              setChosen(Number(event.target.value) === record.revision ? null : Number(event.target.value))}>
              {record.revisions.map((item) => <option key={item.revision} value={item.revision}>Revision {item.revision} · {item.editor}</option>)}
            </Form.Select>
            <p className="small text-secondary my-2">Saved {showTime(shown.created_at)}</p>
            {previous && <details><summary>What changed since revision {previous.revision}</summary><Changes before={previous.snapshot} after={content} /></details>}
          </Section>
          <Links title="Uses" empty="No sources linked." workspaceId={workspaceId}
            records={(catalog?.records || []).filter((item) => content.inputs.split(" ").includes(refOf(item)))} />
          <Links title="Used by" empty="No record uses this yet." workspaceId={workspaceId}
            records={(catalog?.records || []).filter((item) => item.revision === item.current
              && item.inputs.split(" ").some((reference) => reference.startsWith(`${id}@`)))} />
          {canEdit && catalog && <AskForReview reference={`${id}@${number}`} latex={content.latex} members={catalog.members} />}
        </Col>
      </Row>
      {editing && <RecordForm record={record} onClose={() => setEditing(false)} />}
    </>
  );
}

function Bookmark({ id, userId }) {
  const [bookmarks, setBookmarks] = useState(() => readBookmarks(userId));
  const saved = bookmarks.includes(id);
  function toggle() {
    const next = saved ? bookmarks.filter((item) => item !== id) : [...bookmarks, id];
    localStorage.setItem(`labtrace.bookmarks.${userId}`, JSON.stringify(next));
    setBookmarks(next);
  }
  return <Button variant="outline-primary" aria-pressed={saved} onClick={toggle}>{saved ? "Bookmarked" : "Bookmark"}</Button>;
}

export function Changes({ before, after }) {
  const fields = [["title", "Title"], ...TEXT_FIELDS, ["latex", "LaTeX"], ["inputs", "Sources"]].filter(([key]) => before[key] !== after[key]);
  if (!fields.length) return <Empty>The text is the same. Only files changed.</Empty>;
  return fields.map(([key, title]) => (
    <div key={key} className="my-3">
      <h3 className="h6">{title}</h3>
      <p className="prose bg-danger-subtle rounded p-2 mb-1"><span className="visually-hidden">Before: </span>{before[key] || "(empty)"}</p>
      <p className="prose bg-success-subtle rounded p-2"><span className="visually-hidden">After: </span>{after[key] || "(empty)"}</p>
    </div>
  ));
}

function Links({ title, records, empty, workspaceId }) {
  return (
    <Section title={title}>
      {records.map((item) => <div key={refOf(item)}><a href={`#/${workspaceId}/notebook/${item.id}`}>{labelOf(item)}</a></div>)}
      {!records.length && <Empty>{empty}</Empty>}
    </Section>
  );
}

function AskForReview({ reference, latex, members }) {
  const { id } = useWorkspace();
  const [sent, setSent] = useState(false);
  const lines = latex.split("\n").map((line, index) => [index + 1, `${index + 1}: ${line.slice(0, 60)}`]).filter(([, text]) => text.split(": ")[1].trim());
  return (
    <Section title="Ask for a review">
      <ActionForm submit="Ask" variant="outline-primary" reset onSubmit={async (values) => {
        await api(`/api/workspaces/${id}/math-reviews`, "POST", {
          record: reference, note: values.note, assignee: Number(values.assignee), line: Number(values.line || 0) });
        setSent(true);
      }}>
        <Choice label="Reviewer" name="assignee" options={members.map((item) => [item.id, item.name])} />
        {latex && <Choice label="Where" name="line" options={[[0, "The whole text"], ...lines]} />}
        <Field label="What should they check?" name="note" as="textarea" required maxLength={2000} />
      </ActionForm>
      {sent && <p role="status" className="mt-2 mb-0">Sent. Find it under <a href={`#/${id}/team`}>Team</a>.</p>}
    </Section>
  );
}

function Files({ record, number, canEdit, act, reload }) {
  const [open, setOpen] = useState(null);
  const files = filesAt(record, number);
  const remove = (file) => act(async () => {
    if (!window.confirm(`Remove ${file.name}? Earlier revisions keep it.`)) return;
    await api(`/api/attachments/${file.id}`, "DELETE", { revision: record.revision });
    reload();
  });
  return (
    <Section title="Files">
      {!files.length && <Empty>No files in this revision.</Empty>}
      <Row className="g-3">
        {files.filter((file) => file.photo_type).map((file) => (
          <Col sm={6} key={file.id}>
            <button type="button" className="btn p-0 border" onClick={() => setOpen(file)}>
              <img className="img-fluid rounded" src={`/api/attachments/${file.id}/photo`} alt={file.caption || file.name} />
            </button>
            <p className="small my-1">{file.caption || file.name}</p>
          </Col>
        ))}
      </Row>
      {files.map((file) => (
        <div key={file.id} className="d-flex flex-wrap align-items-center gap-2 border-top py-2 mt-2">
          <span className="me-auto text-break">{file.name} <span className="text-secondary small">{Math.ceil(file.size / 1024)} KiB</span></span>
          {file.photo_type && <Button size="sm" variant="outline-primary" onClick={() => setOpen(file)}>Photo notes</Button>}
          {isCsv(file) && <Button size="sm" variant="outline-primary" onClick={() => setOpen(file)}>Plot</Button>}
          {hasPreview(file) && <Button size="sm" variant="outline-primary" href={`/api/attachments/${file.id}/preview`} target="_blank">Preview</Button>}
          <Button size="sm" variant="outline-primary" href={`/api/attachments/${file.id}`}>Download</Button>
          {canEdit && <Button size="sm" variant="outline-danger" onClick={() => remove(file)}>Remove</Button>}
        </div>
      ))}
      {open && (open.photo_type ? <PhotoModal file={open} onClose={() => setOpen(null)} /> : <CsvModal file={open} onClose={() => setOpen(null)} />)}
    </Section>
  );
}

function Discussion({ record, canEdit, reload }) {
  return (
    <Section title="Discussion">
      {!record.comments.length && <Empty>No comments yet.</Empty>}
      {record.comments.map((item) => (
        <div key={item.id} className="border-bottom py-2">
          <strong>{item.author}</strong> <span className="text-secondary small">{showTime(item.created_at)}</span>
          <p className="prose mb-0">{item.body}</p>
        </div>
      ))}
      {canEdit && <ActionForm submit="Post comment" reset className="mt-3" onSubmit={async (values) => {
        await api(`/api/records/${record.id}/comments`, "POST", values);
        reload();
      }}>
        <Field label="Comment" name="body" as="textarea" required maxLength={4000} />
      </ActionForm>}
    </Section>
  );
}
