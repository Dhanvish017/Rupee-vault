
const axios = require("axios");

const keyId = process.env.RAZORPAYX_KEY_ID;
const keySecret = process.env.RAZORPAYX_KEY_SECRET;

if (!keyId || !keySecret) {
  throw new Error("RazorpayX API credentials are missing from .env");
}

if (process.env.RAZORPAYX_MODE !== "test") {
  throw new Error("RazorpayX test mode is not enabled");
}

if (!keyId.startsWith("rzp_test_")) {
  throw new Error("Expected a Razorpay TEST Key ID");
}

const razorpayx = axios.create({
  baseURL: "https://api.razorpay.com/v1",
  auth: {
    username: keyId,
    password: keySecret
  },
  headers: {
    "Content-Type": "application/json"
  },
  timeout: 15000
});

async function testConnection() {
  const response = await razorpayx.get("/contacts", {
    params: { count: 1 }
  });

  return response.data;
}

module.exports = {
  razorpayx,
  testConnection
};
