// Questions for teammates and review requests.
import { useState } from "react";
import { Badge, Col, Form, Row } from "react-bootstrap";
import { useTranslation } from "react-i18next";
import { api } from "./api.js";
import { ActionForm, Choice, Empty, Field, Loading, Section, isCurrent, labelOf, refOf, useLoad, useWorkspace } from "./ui.jsx";

export default function Team() {
  const { t } = useTranslation();
  const { id, user, canEdit } = useWorkspace();
  const catalog = useLoad(`/api/workspaces/${id}/catalog`);
  const reviews = useLoad(`/api/workspaces/${id}/reviews`);
  const [onlyMine, setOnlyMine] = useState(false);
  if (!catalog.data || !reviews.data) return <Loading error={catalog.error || reviews.error} />;

  const { records, members } = catalog.data;
  const find = (reference) => records.find((item) => refOf(item) === reference);
  const nameOf = (userId) => members.find((item) => item.id === userId)?.name || t("Former member");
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
      <Form.Check type="switch" id="only-mine" label={t("Only show what is assigned to me")} className="mb-3" checked={onlyMine} onChange={(event) => setOnlyMine(event.target.checked)} />
      <Row>
        <Col lg={6}>
          <h2 className="h4">{t("Questions")}</h2>
          {questions.map((item) => (
            <Section key={item.id}>
              <Badge bg={item.answer ? "success" : "warning"} text={item.answer ? undefined : "dark"}>{item.answer ? t("Answered") : t("Open")}</Badge>
              <p className="prose fw-semibold my-2">{item.question}</p>
              <p>{t("For")}: {nameOf(item.assignee)} · {t("About")}: {link(item.source)}</p>
              {item.answer ? <p className="mb-0">{t("Answer")}: {link(item.answer)}</p> : item.assignee === user.id && canEdit && (
                <ActionForm submit={t("Answer")} onSubmit={(values) => send(`/api/handoffs/${item.id}/answer`, values)}>
                  <Choice label={t("Answer with a record")} name="record" options={options.filter(([value]) => find(value).id !== find(item.source).id)} />
                </ActionForm>)}
            </Section>
          ))}
          {!questions.length && <Empty>{t("No questions here.")}</Empty>}
          {canEdit && options.length > 0 && <Section title={t("Ask a question")} className="mt-3">
            <ActionForm submit={t("Ask")} reset onSubmit={(values) => send(`/api/workspaces/${id}/handoffs`, { ...values, assignee: Number(values.assignee) })}>
              <Choice label={t("About")} name="record" options={options} />
              <Choice label={t("For")} name="assignee" options={members.map((item) => [item.id, item.name])} />
              <Field label={t("Question")} name="question" as="textarea" required maxLength={1000} />
            </ActionForm>
          </Section>}
        </Col>
        <Col lg={6}>
          <h2 className="h4">{t("Reviews")}</h2>
          {requests.map((item) => {
            const decision = item.responses.filter((reply) => reply.status !== "Comment").at(-1)?.status;
            return (
              <Section key={item.id}>
                <Badge bg={decision === "Approve" ? "success" : "warning"} text={decision === "Approve" ? undefined : "dark"}>
                  {{ Approve: t("Approved"), "Request changes": t("Changes requested") }[decision] || t("Waiting")}</Badge>
                <p className="my-2">{link(item.record)}{item.line > 0 && ` · ${t("Line")} ${item.line}`}</p>
                {item.line > 0 && <pre className="bg-light p-2 prose">{find(item.record).latex.split("\n")[item.line - 1]}</pre>}
                <p className="prose"><strong>{t("{{from}} asks {{to}}", { from: item.author, to: nameOf(item.assignee) })}:</strong> {item.note}</p>
                {item.responses.map((reply, index) => <p key={index} className="prose border-start ps-3"><strong>{reply.author} · {t(reply.status)}:</strong> {reply.note}</p>)}
                {canEdit && <details><summary>{t("Respond")}</summary>
                  <ActionForm submit={t("Send")} reset className="mt-2" onSubmit={(values) => send(`/api/math-reviews/${item.id}/responses`, values)}>
                    <Choice label={t("Decision")} name="status" options={(item.assignee === user.id ? ["Approve", "Request changes", "Comment"] : ["Comment"]).map((text) => [text, t(text)])} />
                    <Field label={t("Explanation")} name="note" as="textarea" required maxLength={2000} />
                  </ActionForm></details>}
              </Section>
            );
          })}
          {!requests.length && <Empty>{t("No reviews here. Ask for one from any record.")}</Empty>}
        </Col>
      </Row>
    </>
  );
}
