// The signed-in person's own settings: two-factor sign-in (2FA) with an authenticator app.
import QRCode from "qrcode";
import { useEffect, useState } from "react";
import { Alert, Badge, Button, Col, Row } from "react-bootstrap";
import { api, download } from "./api.js";
import { ActionForm, Field, Loading, Section, useLoad } from "./ui.jsx";

export default function Account({ user }) {
  const { data, error, reload } = useLoad("/api/account/2fa");
  const [setup, setSetup] = useState(null);           // { secret, address } while turning 2FA on
  const [codes, setCodes] = useState(null);           // Recovery codes, shown once
  if (!data) return <Loading error={error} />;

  const password = data.needs_password && (
    <Field label="Your password" name="password" type="password" autoComplete="current-password" required maxLength={128} />
  );
  const codeField = (label) => (
    <Field label={label} name="code" autoComplete="one-time-code" inputMode="text" required maxLength={20}
      hint="The 6 digits from your app, or one recovery code." />
  );
  return (
    <>
      <h1 className="mb-1">Account</h1>
      <p className="text-secondary mb-4">{user.name} · {user.email}</p>
      <Row>
        <Col lg={7}>
          <Section title={<>Two-factor sign-in {data.enabled ? <Badge bg="success">On</Badge> : <Badge bg="secondary">Off</Badge>}</>}>
            {codes && <RecoveryCodes codes={codes} onDone={() => setCodes(null)} />}
            {!data.enabled && !setup && <>
              <p>After your password, LabTrace will also ask for a 6-digit code from an authenticator app on your phone,
                such as Google Authenticator, Microsoft Authenticator or 1Password. A stolen password is then not enough.</p>
              <ActionForm submit="Set up two-factor sign-in" onSubmit={async (values) => setSetup(await api("/api/account/2fa/setup", "POST", values))}>
                {password}
              </ActionForm>
            </>}
            {setup && <>
              <ol>
                <li>Open your authenticator app and scan this code.</li>
                <li>Type the 6 digits that the app shows.</li>
              </ol>
              <QrImage address={setup.address} />
              <p className="small text-secondary">Cannot scan? Enter this key in the app: <code className="user-select-all">{setup.secret}</code></p>
              <ActionForm submit="Turn on" onSubmit={async (values) => {
                const reply = await api("/api/account/2fa/enable", "POST", values);
                setSetup(null);
                setCodes(reply.recovery_codes);
                reload();
              }}>
                <Field label="Code from the app" name="code" autoComplete="one-time-code" inputMode="numeric"
                  pattern="[0-9 ]{6,7}" required maxLength={7} />
              </ActionForm>
            </>}
            {data.enabled && !codes && <>
              <p>Sign-in asks for a code from your app. You have <strong>{data.recovery_left}</strong> unused recovery codes.</p>
              {data.recovery_left < 3 && <Alert variant="warning">Few recovery codes are left. Make new ones below.</Alert>}
              <h3 className="h6 mt-4">New recovery codes</h3>
              <p className="small text-secondary">The old codes stop working.</p>
              <ActionForm submit="Make new recovery codes" variant="outline-primary" reset onSubmit={async (values) => {
                setCodes((await api("/api/account/2fa/recovery-codes", "POST", values)).recovery_codes);
                reload();
              }}>
                {password}{codeField("Code")}
              </ActionForm>
              <h3 className="h6 mt-4">Turn off</h3>
              <ActionForm submit="Turn off two-factor sign-in" variant="outline-danger" reset onSubmit={async (values) => {
                await api("/api/account/2fa/disable", "POST", values);
                reload();
              }}>
                {password}{codeField("Code")}
              </ActionForm>
            </>}
          </Section>
        </Col>
      </Row>
    </>
  );
}

function QrImage({ address }) {
  const [image, setImage] = useState("");
  useEffect(() => { QRCode.toDataURL(address, { width: 200, margin: 1 }).then(setImage); }, [address]);
  return image ? <img src={image} width="200" height="200" alt="QR code for your authenticator app" className="mb-3 border rounded" />
    : <Loading />;
}

function RecoveryCodes({ codes, onDone }) {
  return (
    <Alert variant="success">
      <p className="fw-semibold">Save these recovery codes now. They are shown only once.</p>
      <p className="small">Each one signs you in once if you lose your phone.</p>
      <ul className="list-unstyled font-monospace row row-cols-2 mb-3">
        {codes.map((code) => <li key={code} className="col">{code}</li>)}
      </ul>
      <div className="d-flex flex-wrap gap-2">
        <Button size="sm" variant="outline-primary" onClick={() => download("labtrace-recovery-codes.txt", "text/plain", `${codes.join("\n")}\n`)}>
          Download as a text file
        </Button>
        <Button size="sm" onClick={onDone}>I saved them</Button>
      </div>
    </Alert>
  );
}
