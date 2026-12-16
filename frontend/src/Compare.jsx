// Put two record revisions side by side and draw their measurements on one chart.
import { useEffect, useState } from "react";
import { Button, Col, Form, Row } from "react-bootstrap";
import { useTranslation } from "react-i18next";
import { api } from "./api.js";
import { Plot } from "./Charts.jsx";
import { filesAt, isCsv, readCsv } from "./files.js";
import Latex from "./Latex.jsx";
import { ActionForm, Detail, Empty, Field, Loading, Section, TEXT_FIELDS, labelOf, refOf, showDate, useLoad, useWorkspace } from "./ui.jsx";

export default function Compare() {
  const { t } = useTranslation();
  const { id, canEdit } = useWorkspace();
  const catalog = useLoad(`/api/workspaces/${id}/catalog`);
  const reviews = useLoad(`/api/workspaces/${id}/reviews`);
  const [pair, setPair] = useState(null);
  if (!catalog.data || !reviews.data) return <Loading error={catalog.error || reviews.error} />;

  const { records } = catalog.data;
  const saved = reviews.data.comparisons;
  const { left, right } = pair || saved[0] || { left: records[0] && refOf(records[0]), right: records[1] && refOf(records[1]) };
  const find = (reference) => records.find((item) => refOf(item) === reference);
  const [first, second] = [find(left), find(right)];
  const note = saved.find((item) => item.left === left && item.right === right);
  if (!first || !second) return <Empty>{t("Add two records to compare them.")}</Empty>;
  return (
    <>
      {saved.length > 0 && <Section title={t("Saved comparisons")}>
        <div className="d-flex flex-wrap gap-2">{saved.map((item) => (
          <Button key={item.id} size="sm" variant={item === note ? "primary" : "outline-primary"} onClick={() => setPair(item)}>{item.name}</Button>))}</div>
        {note && <div className="mt-3"><Detail title={t("Interpretation")} text={note.interpretation} /><Detail title={t("Open question")} text={note.question} /></div>}
      </Section>}
      <Row>
        {[["First", first, (value) => setPair({ left: value, right })], ["Second", second, (value) => setPair({ left, right: value })]].map(([label, record, change]) => (
          <Col md={6} key={label}><Section>
            <Form.Label htmlFor={label}>{t(`${label} record`)}</Form.Label>
            <Form.Select id={label} value={refOf(record)} onChange={(event) => change(event.target.value)} className="mb-3">
              {records.map((item) => <option key={refOf(item)} value={refOf(item)}>{labelOf(item)}</option>)}
            </Form.Select>
            <p className="text-secondary">{t(record.kind)} · {showDate(record.performed_on)}</p>
            {record.latex && <Latex source={record.latex} />}
            {TEXT_FIELDS.map(([key, title]) => <Detail key={key} title={title} text={record[key]} />)}
          </Section></Col>
        ))}
      </Row>
      <Section title={t("Measurements")}><Measurements key={left + right} records={[first, second]} /></Section>
      {canEdit && first.id !== second.id && <Section title={t("Save this comparison")}>
        <ActionForm submit={t("Save comparison")} reset onSubmit={async (values) => {
          await api(`/api/workspaces/${id}/comparisons`, "POST", { ...values, left, right });
          setPair({ left, right });
          reviews.reload();
        }}>
          <Field label={t("Name")} name="name" required maxLength={120} />
          <Field label={t("What does it show? (optional)")} name="interpretation" as="textarea" maxLength={2000} />
          <Field label={t("Open question (optional)")} name="question" as="textarea" maxLength={1000} />
        </ActionForm>
      </Section>}
    </>
  );
}

// Uses the first CSV file of each revision.
function Measurements({ records }) {
  const { t } = useTranslation();
  const [sets, setSets] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => {
    Promise.all(records.map(async (record) => {
      const full = await api(`/api/records/${record.id}`);
      const file = filesAt(full, record.revision).find(isCsv);
      return file && { name: labelOf(record), ...await readCsv(file) };
    })).then(setSets, (failure) => setError(failure.message));
    // The parent gives this component a new key when the records change, so it loads once.
  }, []);
  if (!sets) return <Loading error={error} />;
  if (!sets.every(Boolean)) return <Empty>{t("Both records need a CSV file.")}</Empty>;
  return <Plot sets={sets} onAxes={(x, y) => <LargestDifference sets={sets} x={x} y={y} />} />;
}

// Compare the two files wherever they share the same x value.
function LargestDifference({ sets: [first, second], x, y }) {
  const { t } = useTranslation();
  const [tolerance, setTolerance] = useState("");
  const valueAt = new Map(first.rows.map((row) => [row[x], row[y]]));
  const differences = second.rows.filter((row) => valueAt.has(row[x])).map((row) => Math.abs(row[y] - valueAt.get(row[x])));
  if (!differences.length) return <p className="mt-3 mb-0">{t("The files share no {{x}} values, so there is no difference to calculate.", { x })}</p>;
  const outside = differences.filter((value) => value > Number(tolerance)).length;
  return (
    <div className="mt-3">
      <p>{t("Largest difference in {{y}}", { y })}: <strong>{Number(Math.max(...differences).toPrecision(4))}</strong> · {t("Shared points: {{count}}", { count: differences.length })}</p>
      <Form.Label htmlFor="tolerance">{t("Acceptable difference")}</Form.Label>
      <Form.Control id="tolerance" type="number" min="0" step="any" className="w-auto" value={tolerance} onChange={(event) => setTolerance(event.target.value)} />
      {tolerance !== "" && <p className="mt-2 mb-0" role="status">{t("Points outside it: {{outside}} of {{total}}", { outside, total: differences.length })}</p>}
    </div>
  );
}
