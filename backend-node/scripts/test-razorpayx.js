
const path = require("path");

require("dotenv").config({
  path: path.resolve(__dirname, "../../.env")
});

const {
  testConnection,
  getSourceAccountNumber,
  getWebhookSecret,
  verifyWebhookSignature
} = require("../services/razorpayx");

async function main() {
  try {
    console.log("Connecting to RazorpayX Test API...");

    const result = await testConnection();

    console.log("RazorpayX authentication successful!");
    console.log("Response entity:", result.entity);
    console.log("Contacts count returned:", result.count);
    console.log("Test Mode:", process.env.RAZORPAYX_MODE);
    console.log("Source Account Configured:", Boolean(getSourceAccountNumber()));
    console.log("Webhook Secret Configured:", Boolean(getWebhookSecret()));

    const samplePayload = JSON.stringify({ event: "payout.processed", payload: { payout: { entity: { id: "pout_test", status: "processed" } } } });
    const sigOk = verifyWebhookSignature(samplePayload, "invalid_sig", "sample_secret") === false;
    console.log("Webhook Signature Rejection Check:", sigOk ? "PASS" : "FAIL");
    console.log("Connection verified.");
  } catch (error) {
    console.error("RazorpayX connection failed.");

    console.error(
      "HTTP Status:",
      error.response?.status || "No response"
    );

    console.error(
      "Error:",
      error.response?.data?.error?.description || error.message
    );
    process.exitCode = 1;
  }
}

main();
