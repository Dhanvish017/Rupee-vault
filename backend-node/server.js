require('dotenv').config({ path: require('path').resolve(__dirname, '../.env') });
const express = require('express');
const cors = require('cors');
const { db } = require('./db');

const app = express();
const PORT = process.env.PORT || 8000;

// Enable CORS for frontend Vite dev server
app.use(cors({
  origin: (origin, callback) => callback(null, true),
  credentials: true,
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Razorpay-Signature', 'X-Payout-Idempotency'],
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']
}));

app.use(express.json({
  limit: '10mb',
  verify: (req, res, buf) => {
    req.rawBody = buf;
  }
}));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Logging middleware
app.use((req, res, next) => {
  const start = Date.now();
  res.on('finish', () => {
    const duration = Date.now() - start;
    console.log(`INFO:     ${req.ip || '127.0.0.1'} - "${req.method} ${req.originalUrl} HTTP/1.1" ${res.statusCode} (${duration}ms)`);
  });
  next();
});

// Health check
app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    backend: 'Node.js / Express',
    database: 'SQLite',
    timestamp: new Date().toISOString()
  });
});

// Mount modular routers
const authRouter = require('./routes/auth');
const superadminRouter = require('./routes/superadmin');
const adminRouter = require('./routes/admin');
const companyRouter = require('./routes/company');
const orgRouter = require('./routes/organization');
const employeeRouter = require('./routes/employee');
const paymentsRouter = require('./routes/payments');
const { router: payrollRouter, webhookHandler: razorpayxWebhookHandler } = require('./routes/payroll');

// Unauthenticated webhook receiver secured with HMAC-SHA256 signature verification
app.post('/api/webhooks/razorpayx', razorpayxWebhookHandler);

app.use('/api/auth', authRouter);
app.use('/api/superadmin', superadminRouter);
app.use('/api/company', companyRouter);
app.use('/api/organization', orgRouter);
app.use('/api/employee', employeeRouter);
app.use('/api/payroll', payrollRouter);
app.use('/api', adminRouter);
app.use('/api', paymentsRouter);

// Fallback error handler
app.use((err, req, res, next) => {
  console.error('Server error:', err);
  res.status(500).json({ detail: err.message || 'Internal Server Error' });
});

if (require.main === module) {
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`=======================================================`);
    console.log(`  Project E-Rupee Node.js + SQLite Backend`);
    console.log(`  Listening on http://localhost:${PORT}`);
    console.log(`  Database: SQLite (database/erupee_sqlite.db)`);
    console.log(`=======================================================`);
  });
}

module.exports = app;
