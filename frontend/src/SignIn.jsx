import { useState } from "react";
import { Button, Card, Col, Container, Row } from "react-bootstrap";
import { api } from "./api.js";
import { LegalLinks } from "./Legal.jsx";
import { ActionForm, Field } from "./ui.jsx";

export default function SignIn({ github, codeNeeded, onDone }) {
  const [creating, setCreating] = useState(false);
  async function send(values) {
    await api(creating ? "/api/signup" : "/api/login", "POST", values);
    await onDone();     // The session then says whether a 2FA code is still needed
  }
  async function sendCode(values) {
    await api("/api/login/code", "POST", values);
    await onDone();
  }
  async function startAgain() {
    await api("/api/logout", "POST");
    await onDone();
  }
  return (
    <Container as="main" className="py-5">
      <Card className="overflow-hidden mx-auto border-0 shadow-sm">
        <Row className="g-0">
          <Col md={6} className="hero text-white p-5 d-flex flex-column justify-content-center">
            <p className="fw-bold fs-5">LabTrace</p>
            <h1 className="display-5 fw-bold">Know what to recheck when research changes.</h1>
            <p className="mb-0">Record experiments and proofs together. When a source changes, LabTrace shows which work relied on it.</p>
          </Col>
          <Col md={6} className="p-5">{codeNeeded ? (
            <>
              <h2 className="h4 mb-3">Enter your code</h2>
              <p>Open your authenticator app and type the 6-digit code for LabTrace. Lost your phone? Use one of your recovery codes.</p>
              <ActionForm onSubmit={sendCode} submit="Sign in">
                <Field label="Code" name="code" autoComplete="one-time-code" autoFocus required maxLength={20} />
              </ActionForm>
              <Button variant="link" className="d-block px-0 my-3" onClick={startAgain}>Use a different account</Button>
              <LegalLinks />
            </>
          ) : <>
            <h2 className="h4 mb-3">{creating ? "Create your account" : "Sign in"}</h2>
            <ActionForm key={creating} onSubmit={send} submit={creating ? "Create account" : "Sign in"}>
              {creating && <Field label="Name" name="name" autoComplete="name" maxLength={80} required />}
              <Field label="Email" name="email" type="email" autoComplete="email" maxLength={254} required />
              <Field label="Password" name="password" type="password" maxLength={128} required
                minLength={creating ? 10 : 1} hint={creating ? "Use at least 10 characters." : ""}
                autoComplete={creating ? "new-password" : "current-password"} />
            </ActionForm>
            {github && <Button href="/auth/github" variant="outline-primary" className="mt-3">Sign in with GitHub</Button>}
            <Button variant="link" className="d-block px-0 my-3" onClick={() => setCreating(!creating)}>
              {creating ? "I already have an account" : "Create an account"}
            </Button>
            <LegalLinks />
          </>}</Col>
        </Row>
      </Card>
    </Container>
  );
}
