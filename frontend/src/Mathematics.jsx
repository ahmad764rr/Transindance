// A reading view for papers, proofs, lemmas and other mathematical records.
import { useState } from "react";
import { Alert, Badge, Button, Col, Form, ListGroup, Row } from "react-bootstrap";
import Latex, { downloadTex } from "./Latex.jsx";
import RecordForm from "./RecordForm.jsx";
import { Detail, Empty, Loading, MATH_KINDS, Section, TEXT_FIELDS, isCurrent, refOf, useLoad, useWorkspace } from "./ui.jsx";

export default function Mathematics({ recordId }) {
  const { id, canEdit } = useWorkspace();
  const { data, error } = useLoad(`/api/workspaces/${id}/catalog`);
  const [words, setWords] = useState("");
  const [kind, setKind] = useState("");
  const [writing, setWriting] = useState(false);
  if (!data) return <Loading error={error} />;

  const all = data.records.filter((item) => isCurrent(item) && (MATH_KINDS.includes(item.kind) || item.latex));
  const list = all.filter((item) => (!kind || item.kind === kind)
    && `${item.title} ${item.author} ${item.project} ${item.latex}`.toLowerCase().includes(words.toLowerCase()));
  const open = all.find((item) => item.id === recordId) || all.find((item) => item.kind === "Math paper") || all[0];
  const needsCheck = (item) => data.changes.some((change) => change.record === refOf(item) && !change.check);
  return (
    <Row>
      <Col lg={4}>
        <Section>
          {canEdit && <Button className="mb-3" onClick={() => setWriting(true)}>New writing</Button>}
          <Form.Control type="search" aria-label="Search" placeholder="Title, author or equation" value={words} onChange={(event) => setWords(event.target.value)} />
          <Form.Select className="my-2" aria-label="Type" value={kind} onChange={(event) => setKind(event.target.value)}>
            <option value="">All types</option>{MATH_KINDS.map((name) => <option key={name}>{name}</option>)}
          </Form.Select>
          <ListGroup variant="flush">
            {list.map((item) => (
              <ListGroup.Item key={item.id} action href={`#/${id}/mathematics/${item.id}`} active={item === open}>
                {item.title}<br /><small>{item.kind}</small> {needsCheck(item) && <Badge bg="warning" text="dark">Needs check</Badge>}
              </ListGroup.Item>
            ))}
          </ListGroup>
          {!list.length && <Empty>No mathematical writing found.</Empty>}
        </Section>
      </Col>
      <Col lg={8}>
        {open && <Section>
          <div className="d-flex flex-wrap justify-content-between gap-2 mb-3">
            <div><h2 className="mb-1">{open.title}</h2><span className="text-secondary">{open.author} · Revision {open.revision}</span></div>
            <div className="d-flex gap-2 align-items-start">
              {open.latex && <Button variant="outline-primary" onClick={() => downloadTex(open)}>Download .tex</Button>}
              <Button variant="outline-primary" href={`#/${id}/notebook/${open.id}`}>Open record</Button>
            </div>
          </div>
          {needsCheck(open) && <Alert variant="warning">A source of this text has changed. <a href={`#/${id}/dependencies`}>Check whether it still holds</a>.</Alert>}
          {open.latex ? <Latex source={open.latex} /> : TEXT_FIELDS.map(([key, title]) => <Detail key={key} title={title} text={open[key]} />)}
        </Section>}
      </Col>
      {writing && <RecordForm kind="Math notes" onClose={() => setWriting(false)} />}
    </Row>
  );
}
