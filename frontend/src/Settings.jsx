import { Alert, Col, Row } from "react-bootstrap";
import { useTranslation } from "react-i18next";
import { api } from "./api.js";
import { ActionForm, Choice, Field, Loading, Section, useLoad, useWorkspace } from "./ui.jsx";

const ROLES = [["editor", "Editor: can read and write"], ["viewer", "Viewer: can only read"]];

export default function Settings({ onWorkspaceChange }) {
  const { t } = useTranslation();
  const { id, role, invite_code: code } = useWorkspace();
  const path = `/api/workspaces/${id}`;
  const { data, error, reload } = useLoad(path);
  if (role !== "owner") return <Alert variant="info">{t("Only the workspace owner can open the settings.")}</Alert>;
  if (!data) return <Loading error={error} />;

  async function change(target, method, values) {
    await api(path + target, method, values);
    reload();
    onWorkspaceChange();
  }
  return (
    <Row>
      <Col lg={7}>
        <Section title={t("Members")}>
          {data.members.map((member) => (
            <div key={member.id} className="border-bottom py-3">
              <strong>{member.name}</strong> <span className="text-secondary">{member.email}</span>
              {member.role === "owner" ? <div>{t("Owner")}</div> : (
                <div className="d-flex flex-wrap gap-2 align-items-end mt-2">
                  <ActionForm key={member.role} submit={t("Save role")} variant="outline-primary" className="d-flex flex-wrap gap-2 align-items-end"
                    onSubmit={(values) => change(`/members/${member.id}`, "PUT", values)}>
                    <Choice label={<span className="visually-hidden">{t("Role of {{name}}", { name: member.name })}</span>} name="role"
                      defaultValue={member.role} options={ROLES.map(([value, text]) => [value, t(text)])} className="" />
                  </ActionForm>
                  <ActionForm submit={t("Remove")} variant="outline-danger" onSubmit={async () => {
                    if (window.confirm(t("Remove {{name}}? The invite code will also change.", { name: member.name }))) await change(`/members/${member.id}`, "DELETE");
                  }} />
                </div>
              )}
            </div>
          ))}
        </Section>
        <Section title={t("Add a member")}>
          <ActionForm submit={t("Add member")} reset onSubmit={(values) => change("/members", "POST", values)}>
            <Field label={t("Email of an existing account")} name="email" type="email" required maxLength={254} />
            <Choice label={t("Role")} name="role" options={ROLES.map(([value, text]) => [value, t(text)])} />
          </ActionForm>
        </Section>
      </Col>
      <Col lg={5}>
        <Section title={t("Invite code")}>
          <p>{t("Teammates enter this code under “New or join”. They join as editors.")}</p>
          <code className="fs-5">{code}</code>
        </Section>
        <Section title={t("Name")}>
          <ActionForm key={data.name} submit={t("Rename")} onSubmit={(values) => change("", "PUT", values)}>
            <Field label={t("Workspace name")} name="name" defaultValue={data.name} required maxLength={100} />
          </ActionForm>
        </Section>
        <Section title={t("Delete workspace")} className="border-danger">
          <ActionForm submit={t("Delete everything")} variant="danger" onSubmit={async (values) => {
            await api(path, "DELETE", values);
            location.hash = "#/";
            onWorkspaceChange();
          }}>
            <Field label={t("Type “{{name}}” to confirm", { name: data.name })} name="confirm" required />
          </ActionForm>
        </Section>
      </Col>
    </Row>
  );
}

export function JoinOrCreate({ onDone }) {
  const { t } = useTranslation();
  async function open(path, values) {
    const { id } = await api(path, "POST", values);
    await onDone();
    location.hash = `#/${id}/notebook`;
  }
  return (
    <>
      <h1 className="mb-4">{t("Open a workspace")}</h1>
      <Row>
        <Col md={6}><Section title={t("Create a workspace")}>
          <ActionForm submit={t("Create")} onSubmit={(values) => open("/api/workspaces", values)}>
            <Field label={t("Name of your team or project")} name="name" required maxLength={100} />
          </ActionForm>
        </Section></Col>
        <Col md={6}><Section title={t("Join your team")}>
          <ActionForm submit={t("Join")} onSubmit={(values) => open("/api/join", values)}>
            <Field label={t("Invite code")} name="code" required maxLength={50} />
          </ActionForm>
        </Section></Col>
      </Row>
    </>
  );
}
