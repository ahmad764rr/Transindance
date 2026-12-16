// Site administration: create, read, update and delete accounts.
import { Accordion, Col, Row } from "react-bootstrap";
import { api } from "./api.js";
import { ActionForm, Choice, Field, Loading, Section, useLoad } from "./ui.jsx";

const ROLES = [["member", "Member"], ["admin", "Administrator"]];

export default function Accounts({ user: me }) {
  const { data, error, reload } = useLoad("/api/admin/users");
  if (!data) return <Loading error={error} />;
  async function change(path, method, values) {
    await api(`/api/admin/users${path}`, method, values);
    reload();
  }
  return (
    <>
      <h1 className="mb-4">Accounts</h1>
      <Row>
        <Col lg={7}>
          <Accordion className="mb-3">
            {data.map((user) => (
              <Accordion.Item key={user.id} eventKey={String(user.id)}>
                <Accordion.Header>{user.name} · {user.email}{user.role === "admin" && " · Administrator"}</Accordion.Header>
                <Accordion.Body>
                  <ActionForm submit="Save" onSubmit={(values) => change(`/${user.id}`, "PUT", values)}>
                    <Field label="Name" name="name" defaultValue={user.name} required maxLength={80} />
                    <Choice label="Role" name="role" defaultValue={user.role} options={ROLES} />
                  </ActionForm>
                  {user.id !== me.id && <><hr />
                    <ActionForm submit="Delete account" variant="danger" onSubmit={(values) => change(`/${user.id}`, "DELETE", values)}>
                      <Field label="Type the email to confirm" name="confirm" required />
                    </ActionForm></>}
                </Accordion.Body>
              </Accordion.Item>
            ))}
          </Accordion>
        </Col>
        <Col lg={5}>
          <Section title="Create an account">
            <ActionForm submit="Create" reset onSubmit={(values) => change("", "POST", values)}>
              <Field label="Name" name="name" required maxLength={80} />
              <Field label="Email" name="email" type="email" required maxLength={254} />
              <Field label="First password" name="password" type="password" required minLength={10} maxLength={128} autoComplete="new-password" />
              <Choice label="Role" name="role" options={ROLES} />
            </ActionForm>
          </Section>
        </Col>
      </Row>
    </>
  );
}
