import { useState } from "react";
import { Badge, Col, Form, Row } from "react-bootstrap";
import { useTranslation } from "react-i18next";
import { api } from "./api.js";
import { ActionForm, Choice, Empty, Field, Loading, Section, isCurrent, showDate, today, useLoad, useWorkspace } from "./ui.jsx";

export default function Equipment() {
  const { t } = useTranslation();
  const { id, canEdit } = useWorkspace();
  const reviews = useLoad(`/api/workspaces/${id}/reviews`);
  const catalog = useLoad(`/api/workspaces/${id}/catalog`);
  const [chosen, setChosen] = useState("");
  if (!reviews.data || !catalog.data) return <Loading error={reviews.error || catalog.error} />;

  const events = reviews.data.equipment;
  const records = catalog.data.records.filter(isCurrent);
  const namesIn = (record) => record.assets.split("\n").map((name) => name.trim()).filter(Boolean);
  const names = [...new Set([...events.map((item) => item.asset), ...records.flatMap(namesIn)])].sort();
  const selected = names.includes(chosen) ? chosen : names[0];
  return (
    <Row>
      <Col lg={7}>
        <Section title={t("History")}>
          {!names.length ? <Empty>{t("No equipment yet. Add an event, or name equipment in a record.")}</Empty> : <>
            <Form.Select aria-label={t("Equipment")} className="mb-3" value={selected} onChange={(event) => setChosen(event.target.value)}>
              {names.map((name) => <option key={name}>{name}</option>)}
            </Form.Select>
            {events.filter((item) => item.asset === selected).sort((a, b) => b.date.localeCompare(a.date)).map((item, index) => (
              <p key={index} className="prose border-bottom pb-2"><Badge bg="secondary">{t(item.event)}</Badge> {showDate(item.date)} · {item.author}{"\n"}{item.note}</p>
            ))}
            <h3 className="h6">{t("Used in")}</h3>
            <ul>{records.filter((item) => namesIn(item).includes(selected)).map((item) => (
              <li key={item.id}><a href={`#/${id}/notebook/${item.id}`}>{item.title}</a></li>))}</ul>
          </>}
        </Section>
      </Col>
      {canEdit && <Col lg={5}>
        <Section title={t("Add an event")}>
          <ActionForm submit={t("Add event")} reset onSubmit={async (values) => {
            await api(`/api/workspaces/${id}/equipment`, "POST", values);
            setChosen(values.asset.trim());
            reviews.reload();
          }}>
            <Field label={t("Equipment name or number")} name="asset" required maxLength={120} placeholder="ENC-02" />
            <Choice label={t("Event")} name="event" options={["Calibration", "Issue", "Maintenance", "Note"].map((item) => [item, t(item)])} />
            <Field label={t("Date")} name="date" type="date" defaultValue={today()} required />
            <Field label={t("What happened?")} name="note" as="textarea" required maxLength={1000} />
          </ActionForm>
        </Section>
      </Col>}
    </Row>
  );
}
