import { useState, useEffect } from "react";
import { employeeApi, type EmployeeTransaction } from "../../../lib/employee";
import { formatINR } from "../../../lib/orgadmin";
import {
  HistoryNavIcon,
  SearchIcon,
  CheckCircleIcon,
  CloseIcon,
} from "../../../components/Icons";

export default function EmployeeTransactions() {
  const [transactions, setTransactions] = useState<EmployeeTransaction[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("ALL");

  // Selected for Receipt Modal
  const [selectedTx, setSelectedTx] = useState<EmployeeTransaction | null>(null);

  useEffect(() => {
    loadTransactions();
  }, []);

  const loadTransactions = async () => {
    setLoading(true);
    try {
      const res = await employeeApi.getTransactions();
      setTransactions(res.transactions || []);
    } catch (err) {
      console.error("Failed to load transactions", err);
    } finally {
      setLoading(false);
    }
  };

  const filtered = transactions.filter((tx) => {
    if (statusFilter !== "ALL" && tx.status !== statusFilter) return false;
    if (search.trim()) {
      const q = search.toLowerCase();
      return (
        tx.merchant_name.toLowerCase().includes(q) ||
        tx.category.toLowerCase().includes(q) ||
        tx.policy_name.toLowerCase().includes(q) ||
        tx.receipt_number.toLowerCase().includes(q) ||
        tx.id.toLowerCase().includes(q)
      );
    }
    return true;
  });

  const exportCSV = () => {
    const headers = [
      "Transaction ID",
      "Receipt Number",
      "Date",
      "Merchant Name",
      "Merchant Code",
      "Category",
      "Policy Name",
      "Amount (INR)",
      "Status",
      "Payment Method",
    ];

    const rows = filtered.map((tx) => [
      `"${tx.id}"`,
      `"${tx.receipt_number}"`,
      `"${new Date(tx.created_at).toLocaleString()}"`,
      `"${tx.merchant_name}"`,
      `"${tx.merchant_code}"`,
      `"${tx.category}"`,
      `"${tx.policy_name}"`,
      (tx.amount_paise / 100).toFixed(2),
      `"${tx.status}"`,
      `"${tx.payment_method}"`,
    ]);

    const csvContent = "data:text/csv;charset=utf-8," + [headers.join(","), ...rows.map((e) => e.join(","))].join("\n");
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", `employee_transactions_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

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
            Transaction History
          </h1>
        </div>

        <button
          type="button"
          onClick={exportCSV}
          disabled={filtered.length === 0}
          className="admin-btn admin-btn--outline"
          style={{ padding: "8px 16px", fontSize: "13px" }}
        >
          Export CSV ({filtered.length})
        </button>
      </div>

      {/* Filter and Search Bar */}
      <div style={{ display: "flex", gap: "12px", flexWrap: "wrap", alignItems: "center" }}>
        <div style={{ position: "relative", flex: 1, minWidth: "260px" }}>
          <input
            type="text"
            placeholder="Search by merchant, category, policy, receipt #..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            style={{
              width: "100%",
              padding: "10px 14px 10px 38px",
              borderRadius: "8px",
              border: "1px solid #cbd5e1",
              background: "#ffffff",
              color: "#0f172a",
              fontSize: "13.5px",
              outline: "none",
              boxSizing: "border-box",
            }}
          />
          <div style={{ position: "absolute", left: "12px", top: "11px", color: "#94a3b8" }}>
            <SearchIcon size={16} />
          </div>
        </div>

        {/* Status Pills */}
        <div style={{ display: "flex", gap: "6px", background: "#f1f5f9", padding: "4px", borderRadius: "8px" }}>
          {["ALL", "SUCCESS", "FAILED", "REVERSED"].map((status) => (
            <button
              key={status}
              type="button"
              onClick={() => setStatusFilter(status)}
              style={{
                border: "none",
                padding: "6px 12px",
                borderRadius: "6px",
                fontSize: "12px",
                fontWeight: 600,
                cursor: "pointer",
                background: statusFilter === status ? "#ffffff" : "transparent",
                color: statusFilter === status ? "#1e1b4b" : "#64748b",
                boxShadow: statusFilter === status ? "0 1px 3px rgba(0,0,0,0.1)" : "none",
              }}
            >
              {status}
            </button>
          ))}
        </div>
      </div>

      {/* Transactions Table */}
      <div className="admin-card" style={{ padding: "20px" }}>
        {loading ? (
          <div style={{ padding: "40px", textAlign: "center", color: "#64748b" }}>
            Loading transactions...
          </div>
        ) : filtered.length === 0 ? (
          <div style={{ padding: "40px", textAlign: "center", color: "#64748b" }}>
            <HistoryNavIcon size={32} />
            <div style={{ fontSize: "16px", fontWeight: 600, color: "#1e1b4b", marginTop: "12px" }}>
              No transactions found.
            </div>
            <div style={{ fontSize: "13px", marginTop: "4px" }}>
              {search || statusFilter !== "ALL"
                ? "Try adjusting your search query or filter."
                : "No corporate transactions have been recorded yet."}
            </div>
          </div>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table className="admin-table" style={{ width: "100%", borderCollapse: "collapse", fontSize: "13px" }}>
              <thead>
                <tr style={{ background: "#f8fafc", borderBottom: "1px solid #e2e8f0", textAlign: "left", color: "#64748b" }}>
                  <th style={{ padding: "10px 14px" }}>Receipt #</th>
                  <th style={{ padding: "10px 14px" }}>Date &amp; Time</th>
                  <th style={{ padding: "10px 14px" }}>Merchant</th>
                  <th style={{ padding: "10px 14px" }}>Category</th>
                  <th style={{ padding: "10px 14px" }}>Policy Applied</th>
                  <th style={{ padding: "10px 14px" }}>Status</th>
                  <th style={{ padding: "10px 14px", textAlign: "right" }}>Amount</th>
                  <th style={{ padding: "10px 14px", textAlign: "center" }}>Receipt</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((tx) => (
                  <tr key={tx.id} style={{ borderBottom: "1px solid #f1f5f9" }}>
                    <td data-label="Receipt #" style={{ padding: "12px 14px", fontFamily: "monospace", fontWeight: 600, color: "#1e1b4b" }}>
                      {tx.receipt_number}
                    </td>
                    <td data-label="Date & Time" style={{ padding: "12px 14px", color: "#64748b", whiteSpace: "nowrap" }}>
                      {new Date(tx.created_at).toLocaleString("en-IN", {
                        day: "numeric",
                        month: "short",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </td>
                    <td data-label="Merchant" style={{ padding: "12px 14px", fontWeight: 600 }}>{tx.merchant_name}</td>
                    <td data-label="Category" style={{ padding: "12px 14px" }}>
                      <span
                        style={{
                          fontSize: "11px",
                          fontWeight: 600,
                          padding: "2px 8px",
                          borderRadius: "10px",
                          background: "#f1f5f9",
                          color: "#475569",
                        }}
                      >
                        {tx.category}
                      </span>
                    </td>
                    <td data-label="Policy Applied" style={{ padding: "12px 14px", color: "#4f46e5" }}>{tx.policy_name}</td>
                    <td data-label="Status" style={{ padding: "12px 14px" }}>
                      <span
                        style={{
                          fontSize: "11px",
                          fontWeight: 700,
                          padding: "2px 8px",
                          borderRadius: "10px",
                          background: tx.status === "SUCCESS" ? "#ecfdf5" : "#fef2f2",
                          color: tx.status === "SUCCESS" ? "#059669" : "#dc2626",
                        }}
                      >
                        {tx.status}
                      </span>
                    </td>
                    <td data-label="Amount" style={{ padding: "12px 14px", textAlign: "right", fontWeight: 700, color: "#e11d48" }}>
                      -{formatINR(tx.amount_paise)}
                    </td>
                    <td data-label="Receipt" style={{ padding: "12px 14px", textAlign: "center" }}>
                      <button
                        type="button"
                        onClick={() => setSelectedTx(tx)}
                        style={{
                          border: "none",
                          background: "transparent",
                          color: "#6366f1",
                          fontSize: "12px",
                          fontWeight: 600,
                          cursor: "pointer",
                          textDecoration: "underline",
                        }}
                      >
                        View
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Digital Receipt Modal */}
      {selectedTx && (
        <div
          className="admin-modal-overlay"
          onClick={() => setSelectedTx(null)}
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(15, 23, 42, 0.6)",
            backdropFilter: "blur(4px)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 999,
            padding: "20px",
          }}
        >
          <div
            className="admin-card"
            onClick={(e) => e.stopPropagation()}
            style={{
              width: "100%",
              maxWidth: "480px",
              padding: "24px",
              borderRadius: "16px",
              position: "relative",
            }}
          >
            <button
              type="button"
              onClick={() => setSelectedTx(null)}
              style={{
                position: "absolute",
                right: "16px",
                top: "16px",
                border: "none",
                background: "transparent",
                color: "#64748b",
                cursor: "pointer",
              }}
            >
              <CloseIcon size={20} />
            </button>

            <div style={{ textAlign: "center", marginBottom: "16px" }}>
              <div
                style={{
                  width: "48px",
                  height: "48px",
                  borderRadius: "50%",
                  background: "#dcfce7",
                  color: "#16a34a",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  margin: "0 auto 8px",
                }}
              >
                <CheckCircleIcon size={28} />
              </div>
              <h3 style={{ margin: 0, fontSize: "18px", fontWeight: 700, color: "#1e1b4b" }}>
                Payment Receipt
              </h3>
              <div style={{ fontSize: "12px", color: "#64748b", marginTop: "2px" }}>
                Rupee Vault &bull; Corporate e-Rupee Sub-ledger
              </div>
            </div>

            <div
              style={{
                background: "#f8fafc",
                borderRadius: "10px",
                padding: "16px",
                display: "flex",
                flexDirection: "column",
                gap: "8px",
                fontSize: "13px",
                marginBottom: "20px",
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <span style={{ color: "#64748b" }}>Receipt #:</span>
                <span style={{ fontWeight: 700, fontFamily: "monospace" }}>{selectedTx.receipt_number}</span>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <span style={{ color: "#64748b" }}>Tx ID:</span>
                <span style={{ fontWeight: 600, fontFamily: "monospace", fontSize: "11px" }}>{selectedTx.id}</span>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <span style={{ color: "#64748b" }}>Merchant:</span>
                <span style={{ fontWeight: 700 }}>{selectedTx.merchant_name}</span>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <span style={{ color: "#64748b" }}>Merchant Code / Category:</span>
                <span>{selectedTx.merchant_code} &bull; {selectedTx.category}</span>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <span style={{ color: "#64748b" }}>Policy:</span>
                <span style={{ color: "#4f46e5", fontWeight: 600 }}>{selectedTx.policy_name}</span>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <span style={{ color: "#64748b" }}>Date:</span>
                <span>{new Date(selectedTx.created_at).toLocaleString()}</span>
              </div>
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  borderTop: "1px solid #e2e8f0",
                  paddingTop: "10px",
                  marginTop: "4px",
                }}
              >
                <span style={{ fontSize: "14px", fontWeight: 700, color: "#1e1b4b" }}>Amount:</span>
                <span style={{ fontSize: "18px", fontWeight: 800, color: "#059669" }}>
                  {formatINR(selectedTx.amount_paise)}
                </span>
              </div>
            </div>

            <div style={{ display: "flex", gap: "10px" }}>
              <button
                type="button"
                onClick={() => window.print()}
                className="admin-btn admin-btn--outline"
                style={{ flex: 1, padding: "8px" }}
              >
                Print
              </button>
              <button
                type="button"
                onClick={() => setSelectedTx(null)}
                className="admin-btn admin-btn--primary"
                style={{ flex: 1, padding: "8px" }}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
