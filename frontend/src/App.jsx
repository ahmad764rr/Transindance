// Decides which screen to show: sign-in, or one view of the open workspace.
import { useCallback, useEffect, useState } from "react";
import { Alert, Button, Container, Form, Nav, Navbar } from "react-bootstrap";
import { api } from "./api.js";
import Account from "./Account.jsx";
import Accounts from "./Accounts.jsx";
import Compare from "./Compare.jsx";
import Dashboard from "./Dashboard.jsx";
import Dependencies from "./Dependencies.jsx";
import Equipment from "./Equipment.jsx";
import { LegalLinks } from "./Legal.jsx";
import Mathematics from "./Mathematics.jsx";
import Notifications from "./Notifications.jsx";
import Notebook from "./Notebook.jsx";
import Settings from "./Settings.jsx";
import SignIn from "./SignIn.jsx";
import Team from "./Team.jsx";
import { Loading, WorkspaceContext } from "./ui.jsx";
import { JoinOrCreate } from "./Settings.jsx";

const VIEWS = {
  notebook: ["Notebook", Notebook],
  mathematics: ["Mathematics", Mathematics],
  dependencies: ["Dependencies", Dependencies],
  compare: ["Compare", Compare],
  team: ["Team", Team],
  equipment: ["Equipment", Equipment],
  dashboard: ["Dashboard", Dashboard],
  settings: ["Settings", Settings],
};

// The address holds the position, for example #/3/notebook/12 = workspace 3, notebook, record 12.
function useAddress() {
  const read = () => location.hash.slice(2).split("/");
  const [address, setAddress] = useState(read);
  useEffect(() => {
    const update = () => { setAddress(read()); window.scrollTo(0, 0); };
    window.addEventListener("hashchange", update);
    return () => window.removeEventListener("hashchange", update);
  }, []);
  return address;
}

export default function App() {
  const [session, setSession] = useState(null);
  const [error, setError] = useState("");
  const load = useCallback(() => api("/api/session").then(setSession, (failure) => setError(failure.message)), []);
  useEffect(() => { load(); }, [load]);
  if (!session) return <Container className="py-5"><Loading error={error} /></Container>;
  if (!session.user) return <SignIn github={session.github} codeNeeded={session.code_needed} onDone={load} />;
  return <Main user={session.user} onSessionChange={load} />;
}

function Main({ user, onSessionChange }) {
  const [workspaceId, view = "notebook", recordId] = useAddress();
  const [workspaces, setWorkspaces] = useState(null);
  const [error, setError] = useState("");
  const [changes, setChanges] = useState(0);

  const refresh = useCallback(() => api("/api/workspaces").then(
    (list) => { setWorkspaces(list); setChanges((number) => number + 1); },
    (failure) => (failure.status === 401 ? onSessionChange() : setError(failure.message)),
  ), [onSessionChange]);
  useEffect(() => { refresh(); }, [refresh]);

  const open = workspaces?.find((item) => item.id === Number(workspaceId)) || workspaces?.[0];
  useLiveUpdates(open?.id, refresh);

  async function signOut() {
    await api("/api/logout", "POST");
    location.hash = "";
    onSessionChange();
  }

  const adminPage = workspaceId === "accounts" && user.role === "admin";
  const accountPage = workspaceId === "account";
  const [title, View] = VIEWS[view] || VIEWS.notebook;
  const canEdit = open?.role !== "viewer";
  return (
    <>
      <Navbar expand="md" bg="white" className="border-bottom no-print">
        <Container>
          <Navbar.Brand href="#/" className="fw-bold">
            <img src="/favicon.svg" alt="" width="28" className="me-2" />LabTrace
          </Navbar.Brand>
          <Navbar.Toggle aria-controls="menu" />
          <Navbar.Collapse id="menu" className="gap-2 justify-content-end">
            {open && <Form.Select className="w-auto my-2 my-md-0" aria-label="Workspace" value={open.id}
              onChange={(event) => { location.hash = `#/${event.target.value}/notebook`; }}>
              {workspaces.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
            </Form.Select>}
            <Nav.Link href="#/new" className="px-2 py-2">New or join</Nav.Link>
            {user.role === "admin" && <Nav.Link href="#/accounts" className="px-2 py-2">Accounts</Nav.Link>}
            <Notifications changes={changes} />
            <Nav.Link href="#/account" className="px-2 py-2" title="Your account and two-factor sign-in">{user.name}</Nav.Link>
            <Button size="sm" variant="outline-primary" onClick={signOut}>Sign out</Button>
          </Navbar.Collapse>
        </Container>
      </Navbar>
      <Container as="main" className="py-4">
        {error && <Alert variant="danger">{error}</Alert>}
        {!workspaces ? <Loading /> : accountPage ? <Account user={user} /> : adminPage ? <Accounts user={user} />
          : !open || workspaceId === "new" ? <JoinOrCreate onDone={refresh} /> : (
            <WorkspaceContext.Provider value={{ ...open, canEdit, user, changes }}>
              <Nav variant="underline" className="view-nav mb-4 no-print" activeKey={view} aria-label="Workspace views">
                {Object.entries(VIEWS).map(([key, [label]]) => (key !== "settings" || open.role === "owner") && (
                  <Nav.Item key={key}><Nav.Link eventKey={key} href={`#/${open.id}/${key}`}>{label}</Nav.Link></Nav.Item>
                ))}
              </Nav>
              <p className="text-primary fw-semibold mb-1">{open.name}{!canEdit && " · read only"}</p>
              <h1 className="mb-4">{title}</h1>
              <View key={open.id} recordId={Number(recordId) || null} onWorkspaceChange={refresh} />
            </WorkspaceContext.Provider>
          )}
      </Container>
      <footer className="container border-top py-3 no-print"><LegalLinks /></footer>
    </>
  );
}

// Listen for server-sent events. The browser reconnects by itself if the connection drops.
function useLiveUpdates(workspaceId, refresh) {
  useEffect(() => {
    if (!workspaceId) return undefined;
    const stream = new EventSource(`/api/workspaces/${workspaceId}/stream`);
    stream.addEventListener("ready", refresh);
    stream.addEventListener("changed", refresh);
    stream.addEventListener("access-ended", () => { stream.close(); refresh(); });
    return () => stream.close();
  }, [workspaceId, refresh]);
}
