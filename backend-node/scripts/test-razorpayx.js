
const path = require("path");

require("dotenv").config({
  path: path.resolve(__dirname, "../../.env")
});

const {
  testConnection
} = require("../services/razorpayx");

async function main() {
  try {
    console.log("Connecting to RazorpayX Test API...");

    const result = await testConnection();

    console.log("RazorpayX authentication successful!");
    console.log("Response entity:", result.entity);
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
  }
}

main();
