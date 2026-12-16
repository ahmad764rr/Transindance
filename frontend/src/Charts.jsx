// All charts. Chart.js draws them and react-chartjs-2 wraps them as React components.
import { Chart, registerables } from "chart.js";
import { useState } from "react";
import { Col, Form, Row } from "react-bootstrap";
import { useTranslation } from "react-i18next";
import { Bar, Line, Pie, Scatter } from "react-chartjs-2";
import { isRtl } from "./i18n.js";
import { Empty } from "./ui.jsx";

Chart.register(...registerables);
export const COLORS = ["#145f51", "#d97706", "#4f6bc4", "#b4456e", "#5c9e45", "#7a5aa6", "#2b93a8", "#8a6d3b"];
const CHARTS = { bar: Bar, line: Line, pie: Pie };

// rows is a list of { label, count }
export function CountChart({ type, rows, label }) {
  const { t } = useTranslation();
  if (!rows.some((row) => row.count)) return <Empty>{t("Nothing to show for this period.")}</Empty>;
  const Drawing = CHARTS[type];
  const data = {
    labels: rows.map((row) => row.label),
    datasets: [{ label, data: rows.map((row) => row.count), backgroundColor: type === "pie" ? COLORS : COLORS[0], borderColor: type === "pie" ? "#fff" : COLORS[0] }],
  };
  const options = {
    maintainAspectRatio: false, animation: false,
    plugins: { legend: { display: type === "pie", position: isRtl() ? "left" : "right", rtl: isRtl() }, tooltip: { rtl: isRtl() } },
    scales: type === "pie" ? {} : { y: { position: isRtl() ? "right" : "left", beginAtZero: true, ticks: { precision: 0 } }, x: { reverse: isRtl(), ticks: { maxTicksLimit: 8 } } },
  };
  return <div className="chart"><Drawing data={data} options={options} aria-label={`${label}: ${rows.filter((row) => row.count).map((row) => `${row.label} ${row.count}`).join(", ")}`} role="img" /></div>;
}

// Plot one or more CSV files on the same axes. Each set is { name, columns, rows }.
export function Plot({ sets, onAxes }) {
  const { t } = useTranslation();
  const shared = sets[0].columns.filter((name) => sets.every((set) => set.columns.includes(name) && set.rows.some((row) => typeof row[name] === "number")));
  const [x, setX] = useState(shared[0]);
  const [y, setY] = useState(shared[1]);
  if (shared.length < 2) return <Empty>{t("These files need two number columns with the same names.")}</Empty>;
  const data = { datasets: sets.map((set, index) => ({
    label: set.name, showLine: true, pointRadius: set.rows.length > 60 ? 0 : 3, borderWidth: 2,
    borderColor: COLORS[index], backgroundColor: COLORS[index], data: set.rows.map((row) => ({ x: row[x], y: row[y] })),
  })) };
  const axis = (text) => ({ title: { display: true, text } });
  return (
    <>
      <Row className="mb-3">
        {[["Horizontal", x, setX], ["Vertical", y, setY]].map(([label, value, change]) => (
          <Col xs={6} key={label}><Form.Label htmlFor={`axis-${label}`}>{t(`${label} axis`)}</Form.Label>
            <Form.Select id={`axis-${label}`} value={value} onChange={(event) => change(event.target.value)}>
              {shared.map((name) => <option key={name}>{name}</option>)}
            </Form.Select></Col>
        ))}
      </Row>
      <div className="chart"><Scatter data={data} options={{ maintainAspectRatio: false, animation: false, plugins: { legend: { rtl: isRtl() }, tooltip: { rtl: isRtl() } }, scales: { x: axis(x), y: axis(y) } }}
        role="img" aria-label={t("{{y}} against {{x}}", { y, x }) + ": " + sets.map((set) => set.name).join(", ")} /></div>
      {onAxes?.(x, y)}
    </>
  );
}
