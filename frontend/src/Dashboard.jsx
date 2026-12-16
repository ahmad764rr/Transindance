// Analytics: filters, four numbers, three charts, and export. It reloads by itself after every change.
import { useState } from "react";
import { Button, Card, Col, Row } from "react-bootstrap";
import { download } from "./api.js";
import { CountChart } from "./Charts.jsx";
import { Choice, Field, Loading, Section, useLoad, useWorkspace } from "./ui.jsx";

export default function Dashboard() {
  const { id, name } = useWorkspace();
  const [filters, setFilters] = useState({ start: "", end: "", member: "" });
  const { data, error } = useLoad(`/api/workspaces/${id}/dashboard?${new URLSearchParams(filters)}`);
  if (!data) return <Loading error={error} />;
  const change = (event) => setFilters({ ...filters, [event.target.name]: event.target.value });
  const total = (rows) => rows.reduce((sum, row) => sum + row.count, 0);
  const numbers = [["Records", total(data.types)], ["Changes made", total(data.activity)], ...data.open.map((row) => [row.label, row.count])];

  function exportCsv() {
    const groups = { "Changes per day": data.activity, "Records by type": data.types, "Records by project": data.projects, "Open now": data.open };
    const cell = (value) => `"${String(value).replace(/^([=+\-@])/, "'$1").replaceAll('"', '""')}"`;   // Excel must not run a title as a formula
    const rows = Object.entries(groups).flatMap(([group, items]) => items.map((row) => [group, row.label, row.count].map(cell).join(",")));
    download("labtrace-dashboard.csv", "text/csv", `Group,Label,Count\n${rows.join("\n")}`);
  }
  return (
    <>
      <Card body className="mb-3 no-print">
        <Row className="g-3 align-items-end">
          <Col xs={6} md={3}><Field label="From" name="start" type="date" value={filters.start || data.start} onChange={change} className="" /></Col>
          <Col xs={6} md={3}><Field label="Through" name="end" type="date" value={filters.end || data.end} onChange={change} className="" /></Col>
          <Col md={3}><Choice label="Member" name="member" value={filters.member} onChange={change} className=""
            options={[["", "Everyone"], ...data.members.map((item) => [item.id, item.name])]} /></Col>
          <Col md={3} className="d-flex gap-2">
            <Button variant="outline-primary" onClick={exportCsv}>Export CSV</Button>
            <Button variant="outline-primary" onClick={() => window.print()}>Save as PDF</Button>
          </Col>
        </Row>
      </Card>
      {error && <Loading error={error} />}
      <p className="text-secondary">{name}, {data.start} to {data.end}</p>
      <Row className="g-3 mb-3">{numbers.map(([label, count]) => (
        <Col xs={6} lg={3} key={label}><Card body><div className="fs-2 fw-bold">{count}</div>{label}</Card></Col>))}</Row>
      <Section title="Changes per day"><CountChart type="line" rows={data.activity} label="Changes" /></Section>
      <Row>
        <Col lg={6}><Section title="Records by type"><CountChart type="pie" rows={data.types} label="Records" /></Section></Col>
        <Col lg={6}><Section title="Records by project"><CountChart type="bar" rows={data.projects} label="Records" /></Section></Col>
      </Row>
    </>
  );
}
