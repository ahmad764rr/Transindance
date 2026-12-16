import { Container } from "react-bootstrap";
import { useTranslation } from "react-i18next";

export function LegalLinks() {
  const { t } = useTranslation();
  return <nav aria-label={t("Legal")} className="small"><a href="/privacy" className="me-3">{t("Privacy Policy")}</a><a href="/terms">{t("Terms of Service")}</a></nav>;
}

function LegalPage({ title, sections }) {
  return (
    <Container as="main" className="py-5 col-lg-7">
      <a href="/">Back to LabTrace</a>
      <h1 className="my-4">{title}</h1>
      {sections.map(([heading, text]) => <section key={heading}><h2 className="h5">{heading}</h2><p>{text}</p></section>)}
    </Container>
  );
}

export function PrivacyPage() {
  return <LegalPage title="Privacy Policy" sections={[
    ["What we store", "We store your name, your email address and a salted hash of your password. We also store what you add to a workspace: records and their earlier revisions, files, comments, reviews, questions and the dates of your changes. If you sign in with GitHub, we store your verified email and your GitHub account number. We do not keep your GitHub password or access token."],
    ["Who can see it", "Members of a workspace can see everything in that workspace. Its owner manages who belongs to it. Site administrators manage accounts. Whoever runs this installation controls the server and its database."],
    ["Cookies and browser storage", "One signed cookie keeps you signed in for up to seven days. Your browser also stores your bookmarks. We use no advertising or tracking cookies."],
    ["How long we keep it", "Records stay until someone deletes them or their workspace. A file removed from a record remains visible in the earlier revisions that included it. Deleting the record or the workspace removes it completely."],
    ["Deleting your account", "Ask a site administrator. Deletion erases your name, email and sign-in details. Your contributions stay in shared workspaces under the name “Former member”, so that your team’s research history remains complete."],
  ]} />;
}

export function TermsPage() {
  return <LegalPage title="Terms of Service" sections={[
    ["Using LabTrace", "LabTrace is a shared notebook for scientific and mathematical work. Use your own account, keep your password private and share invite codes only with people who should join."],
    ["Your content", "You keep the rights to your work. Upload only material that you may share with your workspace, and follow your laboratory’s rules on confidential and personal data."],
    ["Acceptable use", "Do not upload harmful files, try to access other workspaces or disturb the service. A workspace owner can remove members, and a site administrator can close accounts."],
    ["What the checks mean", "LabTrace points out work that relies on an older source. It does not prove that a result is right or wrong. That judgment belongs to your team."],
    ["Availability", "LabTrace is a student project and comes without a guarantee of availability. Keep your own copies of important data. Deleted workspaces cannot be restored."],
  ]} />;
}
