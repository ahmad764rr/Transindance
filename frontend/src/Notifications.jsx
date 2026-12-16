// The bell in the top bar, and a short message in the corner when something new arrives.
import { useEffect, useRef, useState } from "react";
import { Badge, Dropdown, Toast, ToastContainer } from "react-bootstrap";
import { useTranslation } from "react-i18next";
import { api } from "./api.js";
import { translateNotification } from "./i18n.js";
import { showTime } from "./ui.jsx";

// "changes" goes up after every live update, so the bell loads again at the right moment.
export default function Notifications({ changes }) {
  const { t } = useTranslation();
  const [data, setData] = useState({ unread: 0, items: [] });
  const [arrived, setArrived] = useState(null);
  const newest = useRef(null);          // The newest notification we already know

  useEffect(() => {
    api("/api/notifications").then((reply) => {
      const first = reply.items[0];
      if (newest.current !== null && first && first.id > newest.current) setArrived(first);
      newest.current = first?.id || 0;
      setData(reply);
    }, () => {});                       // The main page already reports connection problems
  }, [changes]);

  async function markRead() {
    await api("/api/notifications/read", "POST");
    setData({ unread: 0, items: data.items.map((item) => ({ ...item, is_read: true })) });
  }
  return (
    <>
      <Dropdown align="end">
        <Dropdown.Toggle size="sm" variant="outline-primary">
          {t("Notifications")} {data.unread > 0 && <Badge bg="warning" text="dark">{data.unread}</Badge>}
        </Dropdown.Toggle>
        <Dropdown.Menu className="notifications">
          {data.unread > 0 && <><Dropdown.Item as="button" onClick={markRead}>{t("Mark all as read")}</Dropdown.Item><Dropdown.Divider /></>}
          {data.items.map((item) => (
            <Dropdown.Item key={item.id} href={item.address || "#/"} className={`text-wrap ${item.is_read ? "" : "fw-semibold"}`}>
              {translateNotification(item.text)}<br /><small className="text-secondary fw-normal">{showTime(item.created_at)}</small>
            </Dropdown.Item>
          ))}
          {!data.items.length && <Dropdown.ItemText className="text-secondary">{t("Nothing yet.")}</Dropdown.ItemText>}
        </Dropdown.Menu>
      </Dropdown>
      <ToastContainer position="bottom-end" className="p-3 position-fixed">
        <Toast show={Boolean(arrived)} onClose={() => setArrived(null)} delay={6000} autohide>
          <Toast.Header><strong className="me-auto">{t("New")}</strong></Toast.Header>
          <Toast.Body>{arrived && translateNotification(arrived.text)}</Toast.Body>
        </Toast>
      </ToastContainer>
    </>
  );
}
