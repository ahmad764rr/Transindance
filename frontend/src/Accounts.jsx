// Site administration: create, read, update and delete accounts.
import { Accordion, Col, Row } from "react-bootstrap";
import { useTranslation } from "react-i18next";
import { api } from "./api.js";
import { ActionForm, Choice, Field, Loading, Section, useLoad } from "./ui.jsx";

const ROLES = [["member", "Member"], ["admin", "Administrator"]];

export default function Accounts({ user: me }) {
  const { t } = useTranslation();
  const { data, error, reload } = useLoad("/api/admin/users");
  if (!data) return <Loading error={error} />;
  async function change(path, method, values) {
    await api(`/api/admin/users${path}`, method, values);
    reload();
  }
  return (
    <>
      <h1 className="mb-4">{t("Accounts")}</h1>
      <Row>
        <Col lg={7}>
          <Accordion className="mb-3">
            {data.map((user) => (
              <Accordion.Item key={user.id} eventKey={String(user.id)}>
                <Accordion.Header>{user.name} · {user.email}{user.role === "admin" && ` · ${t("Administrator")}`}</Accordion.Header>
                <Accordion.Body>
                  <ActionForm submit={t("Save")} onSubmit={(values) => change(`/${user.id}`, "PUT", values)}>
                    <Field label={t("Name")} name="name" defaultValue={user.name} required maxLength={80} />
                    <Choice label={t("Role")} name="role" defaultValue={user.role} options={ROLES.map(([value, text]) => [value, t(text)])} />
                  </ActionForm>
                  {user.id !== me.id && <><hr />
                    <ActionForm submit={t("Delete account")} variant="danger" onSubmit={(values) => change(`/${user.id}`, "DELETE", values)}>
                      <Field label={t("Type the email to confirm")} name="confirm" required />
                    </ActionForm></>}
                </Accordion.Body>
              </Accordion.Item>
            ))}
          </Accordion>
        </Col>
        <Col lg={5}>
          <Section title={t("Create an account")}>
            <ActionForm submit={t("Create")} reset onSubmit={(values) => change("", "POST", values)}>
              <Field label={t("Name")} name="name" required maxLength={80} />
              <Field label={t("Email")} name="email" type="email" required maxLength={254} />
              <Field label={t("First password")} name="password" type="password" required minLength={10} maxLength={128} autoComplete="new-password" />
              <Choice label={t("Role")} name="role" options={ROLES.map(([value, text]) => [value, t(text)])} />
            </ActionForm>
          </Section>
        </Col>
      </Row>
    </>
  );
}
