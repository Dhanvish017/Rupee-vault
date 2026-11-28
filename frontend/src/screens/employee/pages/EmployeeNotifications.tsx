import { useState, useEffect } from "react";
import { employeeApi, type EmployeeNotification } from "../../../lib/employee";
import { BellIcon } from "../../../components/Icons";

export default function EmployeeNotifications() {
  const [notifications, setNotifications] = useState<EmployeeNotification[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<"ALL" | "UNREAD">("ALL");

  useEffect(() => {
    loadNotifications();
  }, []);

  const loadNotifications = async () => {
    setLoading(true);
    try {
      const res = await employeeApi.getNotifications();
      setNotifications(res.notifications || []);
    } catch (err) {
      console.error("Failed to load notifications", err);
    } finally {
      setLoading(false);
    }
  };

  const markRead = async (id: string) => {
    try {
      await employeeApi.markNotificationRead(id);
      setNotifications((prev) =>
        prev.map((n) => (n.id === id ? { ...n, read: 1 } : n))
      );
    } catch (err) {
      console.error("Failed to mark notification read", err);
    }
  };

  const markAllRead = async () => {
    try {
      await employeeApi.markAllNotificationsRead();
      setNotifications((prev) => prev.map((n) => ({ ...n, read: 1 })));
    } catch (err) {
      console.error("Failed to mark all read", err);
    }
  };

  const filtered = notifications.filter((n) => {
    if (filter === "UNREAD" && n.read) return false;
    return true;
  });

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "24px" }}>
      {/* Header */}
      <div
        className="admin-card"
        style={{
          padding: "20px 24px",
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: "16px",
        }}
      >
        <div>
          <h1 style={{ margin: 0, fontSize: "20px", fontWeight: 700, color: "#1e1b4b" }}>
            Notifications &amp; Policy Alerts
          </h1>
        </div>

        <div style={{ display: "flex", gap: "8px" }}>
          <button
            type="button"
            onClick={markAllRead}
            disabled={notifications.filter((n) => !n.read).length === 0}
            className="admin-btn admin-btn--outline"
            style={{ padding: "8px 14px", fontSize: "12.5px" }}
          >
            Mark All as Read
          </button>
        </div>
      </div>

      {/* Filter Tabs */}
      <div style={{ display: "flex", gap: "8px", background: "#f1f5f9", padding: "4px", borderRadius: "8px", alignSelf: "flex-start" }}>
        <button
          type="button"
          onClick={() => setFilter("ALL")}
          style={{
            border: "none",
            padding: "6px 14px",
            borderRadius: "6px",
            fontSize: "12px",
            fontWeight: 600,
            cursor: "pointer",
            background: filter === "ALL" ? "#ffffff" : "transparent",
            color: filter === "ALL" ? "#1e1b4b" : "#64748b",
            boxShadow: filter === "ALL" ? "0 1px 3px rgba(0,0,0,0.1)" : "none",
          }}
        >
          All Notifications ({notifications.length})
        </button>
        <button
          type="button"
          onClick={() => setFilter("UNREAD")}
          style={{
            border: "none",
            padding: "6px 14px",
            borderRadius: "6px",
            fontSize: "12px",
            fontWeight: 600,
            cursor: "pointer",
            background: filter === "UNREAD" ? "#ffffff" : "transparent",
            color: filter === "UNREAD" ? "#1e1b4b" : "#64748b",
            boxShadow: filter === "UNREAD" ? "0 1px 3px rgba(0,0,0,0.1)" : "none",
          }}
        >
          Unread ({notifications.filter((n) => !n.read).length})
        </button>
      </div>

      {/* List */}
      <div className="admin-card" style={{ padding: "20px" }}>
        {loading ? (
          <div style={{ padding: "40px", textAlign: "center", color: "#64748b" }}>
            Loading notifications...
          </div>
        ) : filtered.length === 0 ? (
          <div style={{ padding: "40px", textAlign: "center", color: "#64748b" }}>
            <BellIcon size={32} />
            <div style={{ fontSize: "16px", fontWeight: 600, color: "#1e1b4b", marginTop: "12px" }}>
              No notifications.
            </div>
            <div style={{ fontSize: "13px", marginTop: "4px" }}>
              {filter === "UNREAD" ? "You have no unread notifications." : "You're all caught up!"}
            </div>
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
            {filtered.map((n) => (
              <div
                key={n.id}
                style={{
                  display: "flex",
                  alignItems: "flex-start",
                  justifyContent: "space-between",
                  gap: "16px",
                  padding: "14px 16px",
                  borderRadius: "10px",
                  background: n.read ? "#f8fafc" : "#f0fdf4",
                  borderLeft: `4px solid ${n.read ? "#cbd5e1" : "#10b981"}`,
                  border: `1px solid ${n.read ? "#f1f5f9" : "#bbf7d0"}`,
                }}
              >
                <div style={{ flex: 1 }}>
                  <div style={{ fontSize: "14px", fontWeight: 700, color: "#1e1b4b" }}>
                    {n.title}
                  </div>
                  <div style={{ fontSize: "13px", color: "#475569", marginTop: "4px", lineHeight: "1.4" }}>
                    {n.message}
                  </div>
                  <div style={{ fontSize: "11px", color: "#94a3b8", marginTop: "6px" }}>
                    {new Date(n.created_at).toLocaleString("en-IN", {
                      day: "numeric",
                      month: "short",
                      year: "numeric",
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </div>
                </div>

                {!n.read && (
                  <button
                    type="button"
                    onClick={() => markRead(n.id)}
                    style={{
                      border: "none",
                      background: "transparent",
                      color: "#6366f1",
                      fontSize: "12px",
                      fontWeight: 600,
                      cursor: "pointer",
                      whiteSpace: "nowrap",
                    }}
                  >
                    Mark Read
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
