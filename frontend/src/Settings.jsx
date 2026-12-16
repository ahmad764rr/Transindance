import { Alert, Col, Row } from "react-bootstrap";
import { api } from "./api.js";
import { ActionForm, Choice, Field, Loading, Section, useLoad, useWorkspace } from "./ui.jsx";

const ROLES = [["editor", "Editor: can read and write"], ["viewer", "Viewer: can only read"]];

export default function Settings({ onWorkspaceChange }) {
  const { id, role, invite_code: code } = useWorkspace();
  const path = `/api/workspaces/${id}`;
  const { data, error, reload } = useLoad(path);
  if (role !== "owner") return <Alert variant="info">Only the workspace owner can open the settings.</Alert>;
  if (!data) return <Loading error={error} />;

  async function change(target, method, values) {
    await api(path + target, method, values);
    reload();
    onWorkspaceChange();
  }
  return (
    <Row>
      <Col lg={7}>
        <Section title="Members">
          {data.members.map((member) => (
            <div key={member.id} className="border-bottom py-3">
              <strong>{member.name}</strong> <span className="text-secondary">{member.email}</span>
              {member.role === "owner" ? <div>Owner</div> : (
                <div className="d-flex flex-wrap gap-2 align-items-end mt-2">
                  <ActionForm key={member.role} submit="Save role" variant="outline-primary" className="d-flex flex-wrap gap-2 align-items-end"
                    onSubmit={(values) => change(`/members/${member.id}`, "PUT", values)}>
                    <Choice label={<span className="visually-hidden">Role of {member.name}</span>} name="role"
                      defaultValue={member.role} options={ROLES} className="" />
                  </ActionForm>
                  <ActionForm submit="Remove" variant="outline-danger" onSubmit={async () => {
                    if (window.confirm(`Remove ${member.name}? The invite code will also change.`)) await change(`/members/${member.id}`, "DELETE");
                  }} />
                </div>
              )}
            </div>
          ))}
        </Section>
        <Section title="Add a member">
          <ActionForm submit="Add member" reset onSubmit={(values) => change("/members", "POST", values)}>
            <Field label="Email of an existing account" name="email" type="email" required maxLength={254} />
            <Choice label="Role" name="role" options={ROLES} />
          </ActionForm>
        </Section>
      </Col>
      <Col lg={5}>
        <Section title="Invite code">
          <p>Teammates enter this code under “New or join”. They join as editors.</p>
          <code className="fs-5">{code}</code>
        </Section>
        <Section title="Name">
          <ActionForm key={data.name} submit="Rename" onSubmit={(values) => change("", "PUT", values)}>
            <Field label="Workspace name" name="name" defaultValue={data.name} required maxLength={100} />
          </ActionForm>
        </Section>
        <Section title="Delete workspace" className="border-danger">
          <ActionForm submit="Delete everything" variant="danger" onSubmit={async (values) => {
            await api(path, "DELETE", values);
            location.hash = "#/";
            onWorkspaceChange();
          }}>
            <Field label={`Type “${data.name}” to confirm`} name="confirm" required />
          </ActionForm>
        </Section>
      </Col>
    </Row>
  );
}

export function JoinOrCreate({ onDone }) {
  async function open(path, values) {
    const { id } = await api(path, "POST", values);
    await onDone();
    location.hash = `#/${id}/notebook`;
  }
  return (
    <>
      <h1 className="mb-4">Open a workspace</h1>
      <Row>
        <Col md={6}><Section title="Create a workspace">
          <ActionForm submit="Create" onSubmit={(values) => open("/api/workspaces", values)}>
            <Field label="Name of your team or project" name="name" required maxLength={100} />
          </ActionForm>
        </Section></Col>
        <Col md={6}><Section title="Join your team">
          <ActionForm submit="Join" onSubmit={(values) => open("/api/join", values)}>
            <Field label="Invite code" name="code" required maxLength={50} />
          </ActionForm>
        </Section></Col>
      </Row>
    </>
  );
}
