import { useState, useRef, useEffect } from "react";
import { employeeApi, type QRValidationResult } from "../../../lib/employee";
import { formatINR } from "../../../lib/orgadmin";
import {
  CameraIcon,
  CheckCircleIcon,
  AlertCircleIcon,
} from "../../../components/Icons";

/** Fake merchant/test codes are development-only; production users must enter a real QR payload. */
const DEMO_MODE = import.meta.env.DEV || ["true", "1", "yes"].includes(String(import.meta.env.VITE_DEMO_MODE ?? "").toLowerCase());

interface EmployeeScanPayProps {
  initialPolicyId?: string | null;
  onPaymentSuccess?: () => void;
}

export default function EmployeeScanPay({
  onPaymentSuccess,
}: EmployeeScanPayProps) {
  // Step state: 'SCAN' | 'VERIFY' | 'RECEIPT'
  const [step, setStep] = useState<"SCAN" | "VERIFY" | "RECEIPT">("SCAN");

  // Scanner state
  const [cameraActive, setCameraActive] = useState(false);
  const [manualCode, setManualCode] = useState("");
  const [manualAmount, setManualAmount] = useState("");
  const [validating, setValidating] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);

  // Validation Result
  const [validationResult, setValidationResult] = useState<QRValidationResult | null>(null);
  const [payAmount, setPayAmount] = useState("");
  const [referenceNote, setReferenceNote] = useState("");
  const [paying, setPaying] = useState(false);
  const [paymentError, setPaymentError] = useState<string | null>(null);

  // Completed Receipt
  const [receipt, setReceipt] = useState<any | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  // Stop camera when unmounting or changing step
  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, []);

  const startCamera = async () => {
    try {
      setValidationError(null);
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "environment" },
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        videoRef.current.play();
      }
      setCameraActive(true);
    } catch (err: any) {
      console.warn("Camera access denied or unavailable", err);
      setValidationError("Camera access not available. You can enter a merchant code manually.");
      setCameraActive(false);
    }
  };

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  };

  const handleValidate = async (payload: string, amountPaise?: number) => {
    if (!payload.trim()) {
      setValidationError("Please enter a merchant code or scan a QR code.");
      return;
    }

    setValidating(true);
    setValidationError(null);
    stopCamera();

    try {
      const res = await employeeApi.validateQR(payload.trim(), amountPaise);
      setValidationResult(res);
      setStep("VERIFY");
      if (res.amount_paise) {
        setPayAmount((res.amount_paise / 100).toString());
      } else if (manualAmount) {
        setPayAmount(manualAmount);
      }
    } catch (err: any) {
      setValidationError(err.message || "Failed to validate QR code.");
    } finally {
      setValidating(false);
    }
  };

  const handleConfirmPayment = async () => {
    if (!validationResult || !validationResult.authorized || !validationResult.policy || !validationResult.merchant) {
      return;
    }

    const amountNum = parseFloat(payAmount);
    if (isNaN(amountNum) || amountNum <= 0) {
      setPaymentError("Please enter a valid amount.");
      return;
    }

    const amountPaise = Math.round(amountNum * 100);
    setPaying(true);
    setPaymentError(null);

    try {
      const res = await employeeApi.payQR({
        policy_id: validationResult.policy.id,
        merchant_code: validationResult.merchant.merchant_code,
        amount_paise: amountPaise,
        reference_note: referenceNote || `QR Payment at ${validationResult.merchant.merchant_name}`,
        scan_id: validationResult.scan_id,
      });

      setReceipt(res.receipt);
      setStep("RECEIPT");
      onPaymentSuccess?.();
    } catch (err: any) {
      setPaymentError(err.message || "Payment execution failed.");
    } finally {
      setPaying(false);
    }
  };

  const resetAll = () => {
    stopCamera();
    setStep("SCAN");
    setValidationResult(null);
    setReceipt(null);
    setManualCode("");
    setManualAmount("");
    setPayAmount("");
    setReferenceNote("");
    setValidationError(null);
    setPaymentError(null);
  };

  return (
    <div style={{ maxWidth: "680px", margin: "0 auto", display: "flex", flexDirection: "column", gap: "20px" }}>
      {/* Step Indicator Header */}
      <div
        className="admin-card"
        style={{
          padding: "18px 24px",
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          background: "linear-gradient(135deg, #452267 0%, #51449d 100%)",
          color: "#ffffff",
          borderRadius: "14px",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
          <CameraIcon size={24} />
          <div>
            <h1 style={{ margin: 0, fontSize: "18px", fontWeight: 700, color: "#ffffff" }}>
              Corporate QR Scan &amp; Pay
            </h1>
            <div style={{ fontSize: "12px", opacity: 0.85 }}>
              Instant merchant verification and automated policy deduction
            </div>
          </div>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: "6px", fontSize: "12px", fontWeight: 600 }}>
          <span style={{ opacity: step === "SCAN" ? 1 : 0.6 }}>1. Scan</span> &rarr;
          <span style={{ opacity: step === "VERIFY" ? 1 : 0.6 }}>2. Verify</span> &rarr;
          <span style={{ opacity: step === "RECEIPT" ? 1 : 0.6 }}>3. Receipt</span>
        </div>
      </div>

      {/* STEP 1: SCANNER & CODE INPUT */}
      {step === "SCAN" && (
        <div className="admin-card" style={{ padding: "24px", display: "flex", flexDirection: "column", gap: "20px" }}>
          {/* Camera View Area */}
          <div
            style={{
              width: "100%",
              height: "260px",
              background: "#0f172a",
              borderRadius: "12px",
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              justifyContent: "center",
              position: "relative",
              overflow: "hidden",
            }}
          >
            {cameraActive ? (
              <video
                ref={videoRef}
                style={{ width: "100%", height: "100%", objectFit: "cover" }}
                playsInline
                muted
              />
            ) : (
              <div style={{ textAlign: "center", color: "#94a3b8", padding: "20px" }}>
                <CameraIcon size={48} />
                <div style={{ fontSize: "14px", fontWeight: 500, color: "#e2e8f0", marginTop: "10px" }}>
                  Camera Scanner
                </div>
                <div style={{ fontSize: "12px", marginTop: "4px" }}>
                  Click below to activate your camera and scan any Bharat QR or UPI Merchant code.
                </div>
              </div>
            )}

            {/* Target Reticle Overlay */}
            {cameraActive && (
              <div
                style={{
                  position: "absolute",
                  width: "180px",
                  height: "180px",
                  border: "2px solid #38bdf8",
                  borderRadius: "12px",
                  boxShadow: "0 0 0 9999px rgba(0, 0, 0, 0.4)",
                  pointerEvents: "none",
                }}
              />
            )}
          </div>

          {/* Camera Buttons */}
          <div style={{ display: "flex", gap: "10px", justifyContent: "center" }}>
            {!cameraActive ? (
              <button
                type="button"
                onClick={startCamera}
                className="admin-btn admin-btn--primary"
                style={{ display: "flex", alignItems: "center", gap: "8px", padding: "10px 20px" }}
              >
                <CameraIcon size={18} />
                <span>Start Camera Scanner</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={stopCamera}
                className="admin-btn admin-btn--outline"
                style={{ padding: "10px 20px" }}
              >
                Stop Camera
              </button>
            )}
          </div>

          <div style={{ textAlign: "center", fontSize: "12px", color: "#94a3b8", textTransform: "uppercase", letterSpacing: "1px" }}>
            &mdash; OR ENTER MERCHANT CODE &mdash;
          </div>

          {/* Manual Input Form */}
          <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
            <div>
              <label style={{ fontSize: "12.5px", fontWeight: 600, color: "#1e1b4b", display: "block", marginBottom: "4px" }}>
                Merchant Code / QR Payload
              </label>
              <input
                type="text"
                placeholder="Merchant code or upi://pay?... QR payload"
                value={manualCode}
                onChange={(e) => setManualCode(e.target.value)}
                style={{
                  width: "100%",
                  padding: "10px 14px",
                  borderRadius: "8px",
                  border: "1px solid #cbd5e1",
                  fontSize: "14px",
                  boxSizing: "border-box",
                }}
              />
            </div>

            <div>
              <label style={{ fontSize: "12.5px", fontWeight: 600, color: "#1e1b4b", display: "block", marginBottom: "4px" }}>
                Amount in ₹ (Optional for pre-scan check)
              </label>
              <input
                type="number"
                placeholder="e.g. 1500"
                value={manualAmount}
                onChange={(e) => setManualAmount(e.target.value)}
                style={{
                  width: "100%",
                  padding: "10px 14px",
                  borderRadius: "8px",
                  border: "1px solid #cbd5e1",
                  fontSize: "14px",
                  boxSizing: "border-box",
                }}
              />
            </div>

            {validationError && (
              <div
                style={{
                  padding: "10px 14px",
                  borderRadius: "8px",
                  background: "#fef2f2",
                  border: "1px solid #fecdd3",
                  color: "#b91c1c",
                  fontSize: "13px",
                  display: "flex",
                  alignItems: "center",
                  gap: "8px",
                }}
              >
                <AlertCircleIcon size={16} />
                <span>{validationError}</span>
              </div>
            )}

            <button
              type="button"
              disabled={validating || !manualCode.trim()}
              onClick={() => handleValidate(manualCode, manualAmount ? Math.round(Number(manualAmount) * 100) : undefined)}
              className="admin-btn admin-btn--primary"
              style={{
                padding: "12px",
                fontSize: "14px",
                fontWeight: 600,
                opacity: validating || !manualCode.trim() ? 0.6 : 1,
              }}
            >
              {validating ? "Verifying Merchant & Policy..." : "Verify Merchant QR & Proceed"}
            </button>
          </div>

          {/* Quick Demo QR Selector - development / explicit demo flag only */}
          {DEMO_MODE && (
          <div style={{ marginTop: "10px", padding: "14px", background: "#f8fafc", borderRadius: "10px", border: "1px dashed #cbd5e1" }}>
            <div style={{ fontSize: "11px", fontWeight: 700, color: "#64748b", textTransform: "uppercase", marginBottom: "8px" }}>
              Demo-only test codes (not real merchants)
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
              <button
                type="button"
                onClick={() => handleValidate("3000", 150000)}
                style={{
                  padding: "6px 12px",
                  borderRadius: "6px",
                  background: "#e0e7ff",
                  color: "#3730a3",
                  border: "none",
                  fontSize: "12px",
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                IndiGo Airlines (Code 3000, ₹1,500)
              </button>
              <button
                type="button"
                onClick={() => handleValidate("Taj Hotels:HOTEL01", 350000)}
                style={{
                  padding: "6px 12px",
                  borderRadius: "6px",
                  background: "#e0e7ff",
                  color: "#3730a3",
                  border: "none",
                  fontSize: "12px",
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                Taj Hotels (Code HOTEL01, ₹3,500)
              </button>
              <button
                type="button"
                onClick={() => handleValidate("UNAUTH:9999", 50000)}
                style={{
                  padding: "6px 12px",
                  borderRadius: "6px",
                  background: "#fee2e2",
                  color: "#991b1b",
                  border: "none",
                  fontSize: "12px",
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                Unauthorized Merchant (Code 9999)
              </button>
            </div>
          </div>
          )}
        </div>
      )}

      {/* STEP 2: VERIFICATION RESULT & PAYMENT CONFIRMATION */}
      {step === "VERIFY" && validationResult && (
        <div className="admin-card" style={{ padding: "24px", display: "flex", flexDirection: "column", gap: "20px" }}>
          {/* AUTHORIZED SCREEN */}
          {validationResult.authorized ? (
            <>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "12px",
                  padding: "16px",
                  background: "#f0fdf4",
                  borderRadius: "10px",
                  border: "1px solid #bbf7d0",
                }}
              >
                <div style={{ color: "#16a34a" }}>
                  <CheckCircleIcon size={32} />
                </div>
                <div>
                  <h3 style={{ margin: 0, fontSize: "16px", fontWeight: 700, color: "#166534" }}>
                    Authorized Corporate Merchant
                  </h3>
                  <div style={{ fontSize: "12.5px", color: "#15803d", marginTop: "2px" }}>
                    Verified against active policy: <strong>{validationResult.policy?.policy_name}</strong>
                  </div>
                </div>
              </div>

              {/* Merchant Details Box */}
              <div style={{ background: "#f8fafc", borderRadius: "10px", padding: "16px", display: "flex", flexDirection: "column", gap: "10px" }}>
                <div style={{ display: "flex", justifyContent: "space-between" }}>
                  <span style={{ fontSize: "13px", color: "#64748b" }}>Merchant Name:</span>
                  <span style={{ fontSize: "14px", fontWeight: 700, color: "#1e1b4b" }}>
                    {validationResult.merchant?.merchant_name}
                  </span>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between" }}>
                  <span style={{ fontSize: "13px", color: "#64748b" }}>Merchant Code / Category:</span>
                  <span style={{ fontSize: "13px", fontWeight: 600, color: "#1e1b4b" }}>
                    {validationResult.merchant?.merchant_code} &bull; {validationResult.merchant?.category}
                  </span>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between", borderTop: "1px dashed #cbd5e1", paddingTop: "8px" }}>
                  <span style={{ fontSize: "13px", color: "#065f46", fontWeight: 600 }}>Available Policy Balance:</span>
                  <span style={{ fontSize: "15px", fontWeight: 800, color: "#059669" }}>
                    {formatINR(Number(validationResult.available_balance_paise || 0))}
                  </span>
                </div>
                {validationResult.limits?.per_tx_limit_paise && validationResult.limits.per_tx_limit_paise > 0 ? (
                  <div style={{ display: "flex", justifyContent: "space-between", fontSize: "12px", color: "#64748b" }}>
                    <span>Per-Transaction Limit:</span>
                    <span>{formatINR(validationResult.limits.per_tx_limit_paise)}</span>
                  </div>
                ) : null}
              </div>

              {/* Amount Input */}
              <div>
                <label style={{ fontSize: "13px", fontWeight: 700, color: "#1e1b4b", display: "block", marginBottom: "6px" }}>
                  Amount to Pay (₹)
                </label>
                <div style={{ position: "relative" }}>
                  <span style={{ position: "absolute", left: "14px", top: "12px", fontSize: "16px", fontWeight: 700, color: "#64748b" }}>
                    ₹
                  </span>
                  <input
                    type="number"
                    step="0.01"
                    placeholder="0.00"
                    value={payAmount}
                    onChange={(e) => setPayAmount(e.target.value)}
                    style={{
                      width: "100%",
                      padding: "12px 14px 12px 34px",
                      borderRadius: "8px",
                      border: "2px solid #6366f1",
                      fontSize: "20px",
                      fontWeight: 700,
                      color: "#1e1b4b",
                      boxSizing: "border-box",
                      outline: "none",
                    }}
                  />
                </div>

                {/* Quick Rupee Chips */}
                <div style={{ display: "flex", gap: "8px", marginTop: "8px" }}>
                  {[500, 1000, 2500, 5000].map((chip) => (
                    <button
                      key={chip}
                      type="button"
                      onClick={() => setPayAmount(chip.toString())}
                      style={{
                        padding: "4px 10px",
                        borderRadius: "6px",
                        border: "1px solid #e2e8f0",
                        background: "#ffffff",
                        fontSize: "12px",
                        color: "#475569",
                        cursor: "pointer",
                      }}
                    >
                      +₹{chip}
                    </button>
                  ))}
                </div>
              </div>

              {/* Reference Note */}
              <div>
                <label style={{ fontSize: "12.5px", fontWeight: 600, color: "#1e1b4b", display: "block", marginBottom: "4px" }}>
                  Expense Purpose / Reference Note (Optional)
                </label>
                <input
                  type="text"
                  placeholder="e.g. Flight to Mumbai client meeting"
                  value={referenceNote}
                  onChange={(e) => setReferenceNote(e.target.value)}
                  style={{
                    width: "100%",
                    padding: "10px 14px",
                    borderRadius: "8px",
                    border: "1px solid #cbd5e1",
                    fontSize: "13.5px",
                    boxSizing: "border-box",
                  }}
                />
              </div>

              {paymentError && (
                <div
                  style={{
                    padding: "10px 14px",
                    borderRadius: "8px",
                    background: "#fef2f2",
                    border: "1px solid #fecdd3",
                    color: "#b91c1c",
                    fontSize: "13px",
                  }}
                >
                  {paymentError}
                </div>
              )}

              {/* Action Buttons */}
              <div style={{ display: "flex", gap: "10px" }}>
                <button
                  type="button"
                  onClick={resetAll}
                  className="admin-btn admin-btn--outline"
                  style={{ flex: 1, padding: "12px" }}
                >
                  Cancel &amp; Rescan
                </button>
                <button
                  type="button"
                  disabled={paying || !payAmount || parseFloat(payAmount) <= 0}
                  onClick={handleConfirmPayment}
                  className="admin-btn admin-btn--primary"
                  style={{
                    flex: 2,
                    padding: "12px",
                    fontSize: "14px",
                    fontWeight: 700,
                    opacity: paying || !payAmount || parseFloat(payAmount) <= 0 ? 0.6 : 1,
                  }}
                >
                  {paying ? "Processing e₹ Payment..." : `Confirm & Pay ₹${payAmount || "0"} via e₹ Wallet`}
                </button>
              </div>
            </>
          ) : (
            /* UNAUTHORIZED / REJECTED SCREEN */
            <>
              <div
                style={{
                  display: "flex",
                  alignItems: "flex-start",
                  gap: "12px",
                  padding: "18px",
                  background: "#fef2f2",
                  borderRadius: "10px",
                  border: "1px solid #fecdd3",
                }}
              >
                <div style={{ color: "#dc2626", marginTop: "2px" }}>
                  <AlertCircleIcon size={32} />
                </div>
                <div>
                  <h3 style={{ margin: 0, fontSize: "16px", fontWeight: 700, color: "#991b1b" }}>
                    Payment Not Permitted: {validationResult.status}
                  </h3>
                  <p style={{ margin: "6px 0 0", fontSize: "13px", color: "#b91c1c", lineHeight: "1.4" }}>
                    {validationResult.reason || "This merchant is not authorized under your corporate budget policies."}
                  </p>
                </div>
              </div>

              <div style={{ background: "#f8fafc", padding: "14px", borderRadius: "8px", fontSize: "12.5px", color: "#64748b" }}>
                <div style={{ fontWeight: 600, color: "#1e1b4b", marginBottom: "4px" }}>
                  Security &amp; Policy Compliance Logged:
                </div>
                This scan attempt has been recorded in your organization's administrative audit log for compliance.
              </div>

              <button
                type="button"
                onClick={resetAll}
                className="admin-btn admin-btn--primary"
                style={{ padding: "12px", fontSize: "14px", fontWeight: 600 }}
              >
                Return &amp; Scan Another QR
              </button>
            </>
          )}
        </div>
      )}

      {/* STEP 3: DIGITAL PAYMENT RECEIPT */}
      {step === "RECEIPT" && receipt && (
        <div className="admin-card" style={{ padding: "26px", display: "flex", flexDirection: "column", gap: "20px" }}>
          <div style={{ textAlign: "center" }}>
            <div
              style={{
                width: "56px",
                height: "56px",
                borderRadius: "50%",
                background: "#dcfce7",
                color: "#16a34a",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                margin: "0 auto 12px",
              }}
            >
              <CheckCircleIcon size={32} />
            </div>
            <h2 style={{ margin: 0, fontSize: "20px", fontWeight: 700, color: "#1e1b4b" }}>
              Payment Successful!
            </h2>
            <div style={{ fontSize: "13px", color: "#64748b", marginTop: "4px" }}>
              Settled via Corporate Digital Rupee (e₹) Sub-ledger
            </div>
          </div>

          {/* Receipt Card */}
          <div
            style={{
              background: "#f8fafc",
              border: "1px dashed #cbd5e1",
              borderRadius: "12px",
              padding: "20px",
              display: "flex",
              flexDirection: "column",
              gap: "10px",
              fontSize: "13px",
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between" }}>
              <span style={{ color: "#64748b" }}>Receipt Number:</span>
              <span style={{ fontWeight: 700, color: "#1e1b4b", fontFamily: "monospace" }}>
                {receipt.receipt_number}
              </span>
            </div>
            <div style={{ display: "flex", justifyContent: "space-between" }}>
              <span style={{ color: "#64748b" }}>Transaction ID:</span>
              <span style={{ fontWeight: 600, color: "#1e1b4b", fontFamily: "monospace", fontSize: "11.5px" }}>
                {receipt.transaction_id}
              </span>
            </div>
            <div style={{ display: "flex", justifyContent: "space-between" }}>
              <span style={{ color: "#64748b" }}>Merchant:</span>
              <span style={{ fontWeight: 700, color: "#1e1b4b" }}>{receipt.merchant_name}</span>
            </div>
            <div style={{ display: "flex", justifyContent: "space-between" }}>
              <span style={{ color: "#64748b" }}>Category:</span>
              <span style={{ fontWeight: 600 }}>{receipt.category}</span>
            </div>
            <div style={{ display: "flex", justifyContent: "space-between" }}>
              <span style={{ color: "#64748b" }}>Policy Applied:</span>
              <span style={{ fontWeight: 600, color: "#4f46e5" }}>{receipt.policy_name}</span>
            </div>
            <div style={{ display: "flex", justifyContent: "space-between" }}>
              <span style={{ color: "#64748b" }}>Payment Method:</span>
              <span style={{ fontWeight: 600 }}>{receipt.payment_method}</span>
            </div>
            <div style={{ display: "flex", justifyContent: "space-between" }}>
              <span style={{ color: "#64748b" }}>Date &amp; Time:</span>
              <span>{new Date(receipt.date).toLocaleString()}</span>
            </div>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                borderTop: "1px solid #e2e8f0",
                paddingTop: "12px",
                marginTop: "4px",
              }}
            >
              <span style={{ fontSize: "15px", fontWeight: 700, color: "#1e1b4b" }}>Amount Paid:</span>
              <span style={{ fontSize: "20px", fontWeight: 800, color: "#059669" }}>
                {formatINR(receipt.amount_paise)}
              </span>
            </div>
          </div>

          {/* Buttons */}
          <div style={{ display: "flex", gap: "10px" }}>
            <button
              type="button"
              onClick={() => window.print()}
              className="admin-btn admin-btn--outline"
              style={{ flex: 1, padding: "10px" }}
            >
              Print Receipt
            </button>
            <button
              type="button"
              onClick={resetAll}
              className="admin-btn admin-btn--primary"
              style={{ flex: 1, padding: "10px" }}
            >
              Done &amp; Return
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
