// The record list with search, filters, sorting and pages. The backend does the filtering.
import { useState } from "react";
import { Badge, Button, Card, Col, Form, Pagination, Row } from "react-bootstrap";
import RecordForm from "./RecordForm.jsx";
import RecordPage from "./RecordPage.jsx";
import { BulkBar, ExportImport } from "./Transfer.jsx";
import { Empty, KINDS, Loading, showDate, useLoad, useWorkspace } from "./ui.jsx";

const START = { q: "", project: "", kind: "", start: "", end: "", show: "all", order: "new", page: 1 };

export default function Notebook({ recordId }) {
  return recordId ? <RecordPage key={recordId} id={recordId} /> : <RecordList />;
}

export function readBookmarks(userId) {
  try { return JSON.parse(localStorage.getItem(`labtrace.bookmarks.${userId}`)) || []; } catch { return []; }
}

function RecordList() {
  const { id, user, canEdit } = useWorkspace();
  const [filters, setFilters] = useState(START);
  const [writing, setWriting] = useState(false);
  const [chosen, setChosen] = useState([]);       // Record ids ticked for a bulk action
  const { show, ...search } = filters;
  if (show === "mine") search.author = user.id;
  if (show === "bookmarks") search.bookmarks = readBookmarks(user.id).join(",") || "0";
  const { data, error, reload } = useLoad(`/api/workspaces/${id}/records?${new URLSearchParams(search)}`);

  // Every filter goes back to page 1
  const control = (name) => ({
    value: filters[name],
    onChange: (event) => setFilters({ ...filters, page: 1, [name]: event.target.value }),
  });
  return (
    <>
      <Card body className="mb-4">
        <Row className="g-3">
          <Col md={6}><Form.Label htmlFor="search">Search</Form.Label>
            <Form.Control id="search" type="search" maxLength={150} placeholder="Title, question, result or project" {...control("q")} /></Col>
          <Filter label="Project" {...control("project")} options={[["", "All projects"], ...(data?.projects || []).map((name) => [name, name])]} />
          <Filter label="Type" {...control("kind")} options={[["", "All types"], ...KINDS.map((name) => [name, name])]} />
          <Col xs={6} md={3}><Form.Label htmlFor="start">From</Form.Label><Form.Control id="start" type="date" {...control("start")} /></Col>
          <Col xs={6} md={3}><Form.Label htmlFor="end">Through</Form.Label><Form.Control id="end" type="date" {...control("end")} /></Col>
          <Filter label="Show" {...control("show")} options={[["all", "Everyone’s records"], ["mine", "My records"], ["bookmarks", "My bookmarks"]]} />
          <Filter label="Order" {...control("order")} options={[["new", "Newest first"], ["old", "Oldest first"]]} />
        </Row>
      </Card>
      <div className="d-flex justify-content-between align-items-center mb-3">
        <span role="status">{data ? `${data.total} ${data.total === 1 ? "record" : "records"}` : ""}</span>
        <div className="d-flex flex-wrap justify-content-end gap-2">
          <ExportImport />
          <Button variant="outline-primary" onClick={() => setFilters(START)}>Clear filters</Button>
          {canEdit && <Button onClick={() => setWriting(true)}>New record</Button>}
        </div>
      </div>
      {chosen.length > 0 && <BulkBar chosen={chosen} projects={data?.projects || []} onDone={() => { setChosen([]); reload(); }} />}
      {!data ? <Loading error={error} /> : data.records.map((record) => (
        <RecordCard key={record.id} record={record} workspaceId={id} selectable={canEdit} chosen={chosen.includes(record.id)}
          onChoose={(on) => setChosen(on ? [...chosen, record.id] : chosen.filter((item) => item !== record.id))} />
      ))}
      {data && !data.total && <Empty>No records match. Clear the filters or add a record.</Empty>}
      {data?.pages > 1 && (
        <Pagination className="justify-content-center">
          <Pagination.Prev disabled={data.page === 1} onClick={() => setFilters({ ...filters, page: data.page - 1 })} />
          <Pagination.Item active>{data.page} of {data.pages}</Pagination.Item>
          <Pagination.Next disabled={data.page === data.pages} onClick={() => setFilters({ ...filters, page: data.page + 1 })} />
        </Pagination>
      )}
      {writing && <RecordForm onClose={() => setWriting(false)} />}
    </>
  );
}

function Filter({ label, options, ...select }) {
  return (
    <Col xs={6} md={3}>
      <Form.Label htmlFor={label}>{label}</Form.Label>
      <Form.Select id={label} {...select}>{options.map(([value, text]) => <option key={value} value={value}>{text}</option>)}</Form.Select>
    </Col>
  );
}

function RecordCard({ record, workspaceId, selectable, chosen, onChoose }) {
  return (
    <Card className={`mb-2 position-relative ${chosen ? "border-primary" : ""}`}>
      <Card.Body>
        {selectable && <Form.Check inline id={`choose-${record.id}`} className="choose-record me-2" checked={chosen}
          onChange={(event) => onChoose(event.target.checked)} aria-label={`Choose ${record.title}`} />}
        <Badge bg="primary" className="me-2">{record.kind}</Badge>
        <span className="text-secondary small">{record.project} · {showDate(record.performed_on)}</span>
        <h2 className="h5 mt-2 mb-1">
          <a className="stretched-link text-decoration-none" href={`#/${workspaceId}/notebook/${record.id}`}>{record.title}</a>
        </h2>
        <p className="mb-2 text-truncate">{record.results || record.problem}</p>
        <span className="text-secondary small">{record.author} · Files: {record.file_count} · Comments: {record.comment_count}</span>
      </Card.Body>
    </Card>
  );
}
