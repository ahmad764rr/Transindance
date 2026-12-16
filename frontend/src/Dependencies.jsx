// The custom module on screen: a map of who relies on whom, and a list of what to recheck.
import { useState } from "react";
import { Badge, Form } from "react-bootstrap";
import { useTranslation } from "react-i18next";
import { api } from "./api.js";
import { isRtl } from "./i18n.js";
import { Changes } from "./RecordPage.jsx";
import { ActionForm, Empty, Field, Loading, Section, isCurrent, refOf, useLoad, useWorkspace } from "./ui.jsx";

export default function Dependencies() {
  const { t } = useTranslation();
  const { id, canEdit } = useWorkspace();
  const { data, error, reload } = useLoad(`/api/workspaces/${id}/catalog`);
  const [view, setView] = useState("open");
  if (!data) return <Loading error={error} />;
  const byRef = Object.fromEntries(data.records.map((item) => [refOf(item), item]));
  const shown = data.changes.filter((change) => view === "all" || Boolean(change.check) === (view === "checked"))
    .sort((a, b) => a.via.length - b.via.length);      // Direct ones first
  return (
    <>
      <p className="lead">{t("Each arrow points from a source to the work that used it. When a source changes, everything after it needs another look.")}</p>
      <Section title={t("Map")}><DependencyMap records={data.records} changes={data.changes} workspaceId={id} /></Section>
      <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 my-3">
        <h2 className="h4 mb-0">{t("What to recheck")}</h2>
        <Form.Select className="w-auto" aria-label={t("Show")} value={view} onChange={(event) => setView(event.target.value)}>
          <option value="open">{t("Needs a check")}</option><option value="checked">{t("Already checked")}</option><option value="all">{t("All")}</option>
        </Form.Select>
      </div>
      {!shown.length && <Empty>{view === "open" ? t("Everything uses up-to-date sources, or has been checked.") : t("Nothing here yet.")}</Empty>}
      {shown.map((change) => {
        const [record, before, after] = [byRef[change.record], byRef[change.source], byRef[change.latest]];
        return (
          <Section key={`${change.record} ${change.source}`}>
            <h3 className="h5"><a href={`#/${id}/notebook/${record.id}`}>{record.title}</a></h3>
            <p>
              <Badge bg={change.via.length ? "secondary" : "primary"}>{change.via.length ? t("Indirect") : t("Direct")}</Badge>{" "}
              {t("Source")}: <strong>{before.title}</strong> · {t("used r{{used}}, now r{{latest}}", { used: before.revision, latest: after.revision })}
              {change.via.length > 0 && <> · {t("Reached through")}: {change.via.map((reference) => byRef[reference].title).join(", ")}</>}
            </p>
            <details className="mb-3"><summary>{t("See what changed in the source")}</summary><Changes before={before} after={after} /></details>
            {change.check ? <p className="prose mb-0"><strong>{t("Checked by")} {change.check.reviewer}:</strong> {change.check.note}</p>
              : canEdit && <ActionForm submit={t("Mark as checked")} onSubmit={async (values) => {
                await api(`/api/workspaces/${id}/dependency-checks`, "POST", { ...values, record: change.record, source: change.source, latest: change.latest });
                reload();
              }}>
                <Field label={t("Does it still hold? Write what you checked.")} name="note" as="textarea" required maxLength={2000} />
              </ActionForm>}
          </Section>
        );
      })}
    </>
  );
}

const BOX = { width: 245, height: 54, across: 375, down: 78 };

// Sources stand on the left. A record stands one column to the right of its furthest source.
function findColumns(records, sourcesOf) {
  const columns = {};
  function column(id, path = []) {
    if (path.includes(id)) return 0;             // Two records can cite older versions of each other
    if (columns[id] === undefined) {
      columns[id] = Math.max(0, ...sourcesOf(id).map((source) => column(source, [...path, id]) + 1));
    }
    return columns[id];
  }
  records.forEach((record) => column(record.id));
  return columns;
}

function DependencyMap({ records, changes, workspaceId }) {
  const { t } = useTranslation();
  const current = Object.fromEntries(records.filter(isCurrent).map((item) => [item.id, item]));
  const arrows = Object.values(current).flatMap((item) => item.inputs.split(" ").filter(Boolean).map((reference) => {
    const [from, revision] = reference.split("@").map(Number);
    return { from, to: item.id, revision, latest: current[from].revision };
  }));
  const linked = Object.values(current).filter((item) => arrows.some((arrow) => arrow.from === item.id || arrow.to === item.id)).sort((a, b) => a.id - b.id);
  if (!linked.length) return <Empty>{t("No links yet. Edit a record and choose its sources.")}</Empty>;

  const columns = findColumns(linked, (id) => arrows.filter((arrow) => arrow.to === id).map((arrow) => arrow.from));
  const used = {};                               // How many boxes each column already has
  const place = Object.fromEntries(linked.map((item) => {
    const column = columns[item.id];
    used[column] = (used[column] || 0) + 1;
    return [item.id, { x: 10 + column * BOX.across, y: 20 + (used[column] - 1) * BOX.down }];
  }));
  const width = 20 + Math.max(...Object.values(columns)) * BOX.across + BOX.width;
  const height = 30 + Math.max(...Object.values(used)) * BOX.down;
  // In Arabic the map reads from right to left: move every box to the opposite side.
  const rtl = isRtl();
  if (rtl) for (const spot of Object.values(place)) spot.x = width - spot.x - BOX.width;
  const textX = (id) => place[id].x + (rtl ? BOX.width - 10 : 10);      // Text starts at the reading side
  const needsCheck = (item) => changes.some((change) => change.record === refOf(item) && !change.check);
  const shorten = (title) => (title.length > 24 ? `${title.slice(0, 23)}…` : title);
  return (
    <div className="map">
      <svg width={width} height={height} role="group" aria-label={t("Dependency map")}>
        <defs><marker id="arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="5" markerHeight="5" orient="auto"><polygon points="0,0 8,4 0,8" fill="#6f8f86" /></marker></defs>
        {arrows.map(({ from, to, revision, latest }) => {
          const [x1, y1] = [place[from].x + (rtl ? 0 : BOX.width), place[from].y + BOX.height / 2];
          const [x2, y2] = [place[to].x + (rtl ? BOX.width : 0), place[to].y + BOX.height / 2];
          const middle = (x1 + x2) / 2;
          const old = revision !== latest;
          return (
            <g key={`${from}-${to}-${revision}`}>
              <path className={old ? "old" : ""} markerEnd="url(#arrow)" d={`M${x1},${y1} C${middle},${y1} ${middle},${y2} ${x2},${y2}`} />
              {old && <text className="old-label" x={middle} y={(y1 + y2) / 2 - 7} textAnchor="middle">{t("used r{{used}}, now r{{latest}}", { used: revision, latest })}</text>}
            </g>
          );
        })}
        {linked.map((item) => (
          <a key={item.id} href={`#/${workspaceId}/notebook/${item.id}`} className={needsCheck(item) ? "warn" : ""}
            aria-label={`${item.title}, ${t("Revision")} ${item.revision}${needsCheck(item) ? `, ${t("needs a check")}` : ""}`}>
            <title>{item.title}</title>
            <rect x={place[item.id].x} y={place[item.id].y} width={BOX.width} height={BOX.height} rx="8" />
            <text x={textX(item.id)} y={place[item.id].y + 23}>{shorten(item.title)}</text>
            <text className="small" x={textX(item.id)} y={place[item.id].y + 42}>{t(item.kind)} · r{item.revision}{needsCheck(item) && ` · ${t("needs a check")}`}</text>
          </a>
        ))}
      </svg>
      <p className="small text-secondary mb-0">{t("Orange boxes need a check. A dashed arrow means the source has a newer revision.")}</p>
    </div>
  );
}
