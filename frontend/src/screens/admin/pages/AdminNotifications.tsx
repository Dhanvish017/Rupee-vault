import { useState, useEffect } from "react";
import { apiRequest, type AuditEntry } from "../../../lib/auth";

interface NotificationItem {
  id: string;
  title: string;
  message: string;
  time: string;
  type: "info" | "warning" | "success" | "error";
  read: boolean;
}

const TYPE_STYLES: Record<string, { bg: string; icon: string }> = {
  info: { bg: "#e0f2fe", icon: "ℹ️" },
  warning: { bg: "#fef3c7", icon: "⚠️" },
  success: { bg: "#d1fae5", icon: "✅" },
  error: { bg: "#fee2e2", icon: "❌" },
};

export default function AdminNotifications() {
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    apiRequest<{ records: AuditEntry[] }>("/api/audit?limit=25")
      .then(({ records }) => {
        const items: NotificationItem[] = (records || []).map((log, index) => {
          let type: "info" | "warning" | "success" | "error" = "info";
          let title = "Platform Event";
          let message = `${log.action} on ${log.entity_type}`;

          if (log.action.includes("create")) {
            type = "success";
            title = log.action === "company.create" ? "New Company Registered" : "New Resource Created";
            message = log.actor_email ? `Created by ${log.actor_email}` : `Resource created`;
          } else if (log.action.includes("reject") || log.action.includes("fail")) {
            type = "error";
            title = "Action Failed or Rejected";
            message = `Action ${log.action} was recorded`;
          } else if (log.action.includes("paid") || log.action.includes("approve")) {
            type = "success";
            title = "Payment Approved / Settled";
            message = `Payment update recorded by ${log.actor_email || "System"}`;
          }

          return {
            id: String(index + 1),
            title,
            message,
            time: new Date(log.created_at).toLocaleString("en-IN"),
            type,
            read: false,
          };
        });
        setNotifications(items);
      })
      .catch(() => setNotifications([]))
      .finally(() => setLoading(false));
  }, []);

  const unreadCount = notifications.filter((n) => !n.read).length;

  const markAllRead = () => {
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
  };

  const markRead = (id: string) => {
    setNotifications((prev) => prev.map((n) => n.id === id ? { ...n, read: true } : n));
  };

  return (
    <div className="admin-page">
      <div className="admin-page__header">
        <div>
          <h1>Notifications</h1>
          <p>{unreadCount} unread notification{unreadCount !== 1 ? "s" : ""}</p>
        </div>
        {unreadCount > 0 && (
          <button type="button" className="admin-btn admin-btn--outline" onClick={markAllRead}>
            Mark all as read
          </button>
        )}
      </div>

      {loading ? (
        <div className="admin-loading">Loading notifications…</div>
      ) : (
        <div className="admin-notifications-list">
          {notifications.map((n) => {
            const style = TYPE_STYLES[n.type];
            return (
              <div
                key={n.id}
                className={`admin-notification ${n.read ? "" : "admin-notification--unread"}`}
                onClick={() => markRead(n.id)}
              >
                <span className="admin-notification__icon" style={{ backgroundColor: style.bg }}>
                  {style.icon}
                </span>
                <div className="admin-notification__content">
                  <strong>{n.title}</strong>
                  <p>{n.message}</p>
                  <span className="admin-notification__time">{n.time}</span>
                </div>
                {!n.read && <span className="admin-notification__dot" />}
              </div>
            );
          })}
          {notifications.length === 0 && (
            <p className="admin-table__empty">No notifications at this time.</p>
          )}
        </div>
      )}
    </div>
  );
}
