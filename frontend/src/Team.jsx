// Questions for teammates and review requests.
import { useState } from "react";
import { Badge, Col, Form, Row } from "react-bootstrap";
import { api } from "./api.js";
import { ActionForm, Choice, Empty, Field, Loading, Section, isCurrent, labelOf, refOf, useLoad, useWorkspace } from "./ui.jsx";

export default function Team() {
  const { id, user, canEdit } = useWorkspace();
  const catalog = useLoad(`/api/workspaces/${id}/catalog`);
  const reviews = useLoad(`/api/workspaces/${id}/reviews`);
  const [onlyMine, setOnlyMine] = useState(false);
  if (!catalog.data || !reviews.data) return <Loading error={catalog.error || reviews.error} />;

  const { records, members } = catalog.data;
  const find = (reference) => records.find((item) => refOf(item) === reference);
  const nameOf = (userId) => members.find((item) => item.id === userId)?.name || "Former member";
  const visible = (item) => !onlyMine || item.assignee === user.id;
  const link = (reference) => <a href={`#/${id}/notebook/${find(reference).id}`}>{labelOf(find(reference))}</a>;
  const options = records.filter(isCurrent).map((item) => [refOf(item), labelOf(item)]);
  async function send(path, values) {
    await api(path, "POST", values);
    catalog.reload();
    reviews.reload();
  }
  const questions = catalog.data.handoffs.filter(visible);
  const requests = reviews.data.math.filter(visible);
  return (
    <>
      <Form.Check type="switch" id="only-mine" label="Only show what is assigned to me" className="mb-3" checked={onlyMine} onChange={(event) => setOnlyMine(event.target.checked)} />
      <Row>
        <Col lg={6}>
          <h2 className="h4">Questions</h2>
          {questions.map((item) => (
            <Section key={item.id}>
              <Badge bg={item.answer ? "success" : "warning"} text={item.answer ? undefined : "dark"}>{item.answer ? "Answered" : "Open"}</Badge>
              <p className="prose fw-semibold my-2">{item.question}</p>
              <p>For {nameOf(item.assignee)}, about {link(item.source)}</p>
              {item.answer ? <p className="mb-0">Answer: {link(item.answer)}</p> : item.assignee === user.id && canEdit && (
                <ActionForm submit="Answer" onSubmit={(values) => send(`/api/handoffs/${item.id}/answer`, values)}>
                  <Choice label="Answer with a record" name="record" options={options.filter(([value]) => find(value).id !== find(item.source).id)} />
                </ActionForm>)}
            </Section>
          ))}
          {!questions.length && <Empty>No questions here.</Empty>}
          {canEdit && options.length > 0 && <Section title="Ask a question" className="mt-3">
            <ActionForm submit="Ask" reset onSubmit={(values) => send(`/api/workspaces/${id}/handoffs`, { ...values, assignee: Number(values.assignee) })}>
              <Choice label="About" name="record" options={options} />
              <Choice label="For" name="assignee" options={members.map((item) => [item.id, item.name])} />
              <Field label="Question" name="question" as="textarea" required maxLength={1000} />
            </ActionForm>
          </Section>}
        </Col>
        <Col lg={6}>
          <h2 className="h4">Reviews</h2>
          {requests.map((item) => {
            const decision = item.responses.filter((reply) => reply.status !== "Comment").at(-1)?.status;
            return (
              <Section key={item.id}>
                <Badge bg={decision === "Approve" ? "success" : "warning"} text={decision === "Approve" ? undefined : "dark"}>
                  {{ Approve: "Approved", "Request changes": "Changes requested" }[decision] || "Waiting"}</Badge>
                <p className="my-2">{link(item.record)}{item.line > 0 && `, line ${item.line}`}</p>
                {item.line > 0 && <pre className="bg-light p-2 prose">{find(item.record).latex.split("\n")[item.line - 1]}</pre>}
                <p className="prose"><strong>{item.author} asks {nameOf(item.assignee)}:</strong> {item.note}</p>
                {item.responses.map((reply, index) => <p key={index} className="prose border-start ps-3"><strong>{reply.author} · {reply.status}:</strong> {reply.note}</p>)}
                {canEdit && <details><summary>Respond</summary>
                  <ActionForm submit="Send" reset className="mt-2" onSubmit={(values) => send(`/api/math-reviews/${item.id}/responses`, values)}>
                    <Choice label="Decision" name="status" options={(item.assignee === user.id ? ["Approve", "Request changes", "Comment"] : ["Comment"]).map((text) => [text, text])} />
                    <Field label="Explanation" name="note" as="textarea" required maxLength={2000} />
                  </ActionForm></details>}
              </Section>
            );
          })}
          {!requests.length && <Empty>No reviews here. Ask for one from any record.</Empty>}
        </Col>
      </Row>
    </>
  );
}
