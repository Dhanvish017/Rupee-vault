const express = require('express');
const router = express.Router();
const { db } = require('../db');
const { authenticate, requireRoles } = require('../middleware/auth');

router.use(authenticate);

// GET /api/admin/platform-stats
router.get('/admin/platform-stats', requireRoles('super_admin'), (req, res) => {
  const orgs = db.prepare('SELECT * FROM organizations ORDER BY id DESC').all();
  const totalUsers = db.prepare('SELECT COUNT(*) as count FROM users').get().count;
  const txs = db.prepare('SELECT * FROM transactions').all();

  const totalCompanies = orgs.length;
  const activeCompanies = orgs.filter(o => o.status === 'active').length;
  const suspendedCompanies = orgs.filter(o => o.status === 'suspended').length;
  const inactiveCompanies = orgs.filter(o => o.status !== 'active' && o.status !== 'suspended').length;

  const successTxs = txs.filter(t => t.status === 'SUCCESS');
  const failedTxs = txs.filter(t => t.status === 'FAILED');
  const totalTransactions = txs.length;
  const successRate = totalTransactions > 0 ? Math.round((successTxs.length / totalTransactions) * 100) : 100;
  const failedRate = totalTransactions > 0 ? Math.round((failedTxs.length / totalTransactions) * 100) : 0;

  const totalFundsPaise = totalCompanies * 100000000;
  const totalExpensesPaise = successTxs.reduce((sum, t) => sum + (Number(t.amount_paise) || 0), 0);

  const companies = orgs.map(org => {
    const userCount = db.prepare('SELECT COUNT(*) as count FROM users WHERE organization_id = ?').get(org.id).count;
    const orgPaid = db.prepare("SELECT COALESCE(SUM(amount_paise), 0) as total FROM transactions WHERE organization_id = ? AND status = 'SUCCESS'").get(org.id).total;
    return {
      id: String(org.id),
      name: org.name,
      createdAt: org.created_at,
      userCount,
      totalPaymentsPaise: orgPaid || 0,
      status: org.status === 'active' ? 'active' : org.status === 'suspended' ? 'suspended' : 'inactive',
    };
  });

  // Category breakdown from transactions
  const catTotals = new Map();
  for (const t of successTxs) {
    const cat = t.category || 'General';
    catTotals.set(cat, (catTotals.get(cat) || 0) + (Number(t.amount_paise) || 0));
  }
  const palette = ['#6366f1', '#10b981', '#f59e0b', '#ec4899', '#3b82f6'];
  const spendingCategories = [];
  if (totalExpensesPaise > 0) {
    let idx = 0;
    for (const [name, amount] of catTotals.entries()) {
      spendingCategories.push({
        name,
        percentage: Math.round((amount / totalExpensesPaise) * 100),
        color: palette[idx % palette.length],
      });
      idx++;
    }
  }

  const audits = db.prepare('SELECT * FROM audit_events ORDER BY id DESC LIMIT 10').all();
  const recentActivities = audits.map(a => ({
    id: String(a.id),
    title: a.action,
    description: `${a.object_type || 'system'} ${a.object_id || ''}`.trim(),
    time: a.created_at,
    icon: '📊',
    color: '#6366f1',
  }));

  res.json({
    totalCompanies,
    activeCompanies,
    suspendedCompanies,
    inactiveCompanies,
    totalUsers,
    totalTransactions,
    totalFundsPaise,
    totalExpensesPaise,
    successRate,
    failedRate,
    companies,
    recentActivities,
    spendingCategories,
    monthlyData: [
      { month: 'Oct', funds: totalFundsPaise, expenses: Math.round(totalExpensesPaise * 0.4) },
      { month: 'Nov', funds: totalFundsPaise, expenses: Math.round(totalExpensesPaise * 0.6) },
      { month: 'Dec', funds: totalFundsPaise, expenses: totalExpensesPaise },
    ],
  });
});

// POST /api/admin/companies
router.post('/admin/companies', requireRoles('super_admin'), (req, res) => {
  const name = String(req.body.name || '').trim();
  if (!name) return res.status(400).json({ detail: 'Company name is required.' });
  const result = db.prepare(`
    INSERT INTO organizations (name, plan, status, created_at)
    VALUES (?, 'PoC', 'active', datetime('now'))
  `).run(name);
  res.json({
    ok: true,
    company: {
      id: String(result.lastInsertRowid),
      name,
      status: 'active',
    },
  });
});

// GET /api/audit (JSON or CSV)
router.get('/audit', (req, res) => {
  const limit = Math.min(Number(req.query.limit) || 100, 1000);
  const rows = req.user.role === 'super_admin'
    ? db.prepare('SELECT * FROM audit_events ORDER BY id DESC LIMIT ?').all(limit)
    : db.prepare('SELECT * FROM audit_events WHERE organization_id = ? ORDER BY id DESC LIMIT ?').all(req.user.organization_id || 0, limit);

  const usersById = new Map(db.prepare('SELECT id, email FROM users').all().map(u => [u.id, u.email]));

  if (req.query.format === 'csv') {
    const header = 'created_at,actor_email,action,entity_type,entity_id,details';
    const lines = rows.map(r => [
      r.created_at || '',
      usersById.get(r.actor_id) || 'system',
      r.action || '',
      r.object_type || '',
      r.object_id || '',
      `"${String(r.details || '').replace(/"/g, '""')}"`,
    ].join(','));
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="audit-log.csv"');
    return res.send([header, ...lines].join('\n'));
  }

  res.json({
    records: rows.map(r => ({
      created_at: r.created_at || '',
      actor_email: usersById.get(r.actor_id) || null,
      action: r.action || '',
      entity_type: r.object_type || '',
      entity_id: r.object_id ? String(r.object_id) : null,
      ip: '127.0.0.1',
      user_agent: null,
      before_json: null,
      after_json: r.details || null,
    })),
  });
});

// GET /api/notifications
router.get('/notifications', (req, res) => {
  const rows = db.prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY id DESC LIMIT 50').all(req.user.id);
  const unreadCount = rows.filter(r => !r.read).length;
  res.json({
    notifications: rows.map(r => ({
      id: String(r.id),
      title: r.title,
      message: r.message,
      type: r.type,
      read: r.read,
      created_at: r.created_at,
    })),
    unreadCount,
  });
});

// PATCH /api/notifications/:id/read
router.patch('/notifications/:id/read', (req, res) => {
  db.prepare('UPDATE notifications SET read = 1 WHERE id = ? AND user_id = ?').run(req.params.id, req.user.id);
  res.json({ success: true });
});

// POST /api/notifications/read-all
router.post('/notifications/read-all', (req, res) => {
  db.prepare('UPDATE notifications SET read = 1 WHERE user_id = ?').run(req.user.id);
  res.json({ success: true });
});

module.exports = router;
