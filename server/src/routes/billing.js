import { Router } from 'express';
import crypto from 'node:crypto';
import { db } from '../db.js';
import { requireAuth } from '../auth.js';
import { PLANS, formatUserWithPlan } from '../plans.js';

const router = Router();

function getMidtransConfig() {
  const serverKey = (process.env.MIDTRANS_SERVER_KEY || '').trim();
  const clientKey = (process.env.MIDTRANS_CLIENT_KEY || '').trim();
  const isProduction = String(process.env.MIDTRANS_IS_PRODUCTION || 'false').toLowerCase() === 'true';
  return {
    enabled: Boolean(serverKey && clientKey),
    serverKey,
    clientKey,
    isProduction,
    snapApiUrl: isProduction
      ? 'https://app.midtrans.com/snap/v1/transactions'
      : 'https://app.sandbox.midtrans.com/snap/v1/transactions',
    snapJsUrl: isProduction
      ? 'https://app.midtrans.com/snap/snap.js'
      : 'https://app.sandbox.midtrans.com/snap/snap.js',
  };
}

function activateSubscription(userId, planId, billingCycle) {
  const days = billingCycle === 'yearly' ? 365 : 30;
  const user = db.prepare('SELECT plan, subscription_expires_at FROM users WHERE id = ?').get(userId);

  let baseTime = Date.now();
  if (user?.plan === planId && user?.subscription_expires_at) {
    const existingExp = new Date(user.subscription_expires_at).getTime();
    if (!Number.isNaN(existingExp) && existingExp > baseTime) {
      baseTime = existingExp;
    }
  }

  const expiresAt = new Date(baseTime + days * 24 * 60 * 60 * 1000).toISOString();
  db.prepare('UPDATE users SET plan = ?, subscription_expires_at = ? WHERE id = ?').run(
    planId,
    expiresAt,
    userId
  );
  return expiresAt;
}

router.get('/plans', (_req, res) => {
  const mt = getMidtransConfig();
  res.json({
    plans: Object.values(PLANS),
    midtrans: {
      enabled: mt.enabled,
      clientKey: mt.enabled ? mt.clientKey : '',
      isProduction: mt.isProduction,
      snapJsUrl: mt.snapJsUrl,
    },
  });
});

router.get('/me', requireAuth, (req, res) => {
  const userRow = db
    .prepare('SELECT id, username, email, avatar, plan, subscription_expires_at FROM users WHERE id = ?')
    .get(req.user.id);

  const quizCountRow = db
    .prepare('SELECT COUNT(*) as count FROM quizzes WHERE user_id = ?')
    .get(req.user.id);

  const transactions = db
    .prepare(
      `SELECT id, order_id, plan, billing_cycle, amount, status, provider, payment_type, paid_at, created_at
       FROM transactions
       WHERE user_id = ?
       ORDER BY created_at DESC
       LIMIT 20`
    )
    .all(req.user.id);

  res.json({
    user: formatUserWithPlan(userRow),
    usage: {
      quizCount: quizCountRow?.count || 0,
    },
    transactions,
  });
});

router.post('/checkout', requireAuth, async (req, res) => {
  const { plan: planId, billingCycle = 'monthly' } = req.body || {};

  if (!['pro', 'business'].includes(planId)) {
    return res.status(400).json({ error: 'Pilih paket Pro atau Business.' });
  }
  if (!['monthly', 'yearly'].includes(billingCycle)) {
    return res.status(400).json({ error: 'Siklus tagihan harus monthly atau yearly.' });
  }

  const plan = PLANS[planId];
  const amount = billingCycle === 'yearly' ? plan.yearlyPrice : plan.monthlyPrice;
  const txId = crypto.randomUUID();
  const orderId = `QN-${Date.now()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  const mt = getMidtransConfig();

  if (!mt.enabled) {
    // Demo / Simulation Mode
    db.prepare(
      `INSERT INTO transactions (id, order_id, user_id, plan, billing_cycle, amount, status, provider)
       VALUES (?, ?, ?, ?, ?, ?, 'pending', 'demo')`
    ).run(txId, orderId, req.user.id, planId, billingCycle, amount);

    return res.status(201).json({
      mode: 'demo',
      orderId,
      plan: planId,
      planName: plan.name,
      billingCycle,
      amount,
    });
  }

  // Real Midtrans Snap API
  try {
    const authHeader = 'Basic ' + Buffer.from(`${mt.serverKey}:`).toString('base64');
    const snapRes = await fetch(mt.snapApiUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: authHeader,
      },
      body: JSON.stringify({
        transaction_details: {
          order_id: orderId,
          gross_amount: amount,
        },
        item_details: [
          {
            id: `${planId}-${billingCycle}`,
            price: amount,
            quantity: 1,
            name: `QuizNow ${plan.name} (${billingCycle === 'yearly' ? 'Tahunan' : 'Bulanan'})`,
          },
        ],
        customer_details: {
          first_name: req.user.username,
          email: req.user.email,
        },
      }),
    });

    const snapData = await snapRes.json();
    if (!snapRes.ok || !snapData.token) {
      console.error('Midtrans Snap error:', snapData);
      return res.status(502).json({
        error: snapData.error_messages?.[0] || 'Gagal membuat transaksi Midtrans.',
      });
    }

    db.prepare(
      `INSERT INTO transactions (id, order_id, user_id, plan, billing_cycle, amount, status, provider, snap_token, snap_redirect_url)
       VALUES (?, ?, ?, ?, ?, ?, 'pending', 'midtrans', ?, ?)`
    ).run(txId, orderId, req.user.id, planId, billingCycle, amount, snapData.token, snapData.redirect_url || '');

    return res.status(201).json({
      mode: 'midtrans',
      orderId,
      snapToken: snapData.token,
      redirectUrl: snapData.redirect_url,
      clientKey: mt.clientKey,
      snapJsUrl: mt.snapJsUrl,
      amount,
    });
  } catch (err) {
    console.error('Midtrans request failed:', err);
    return res.status(502).json({ error: 'Tidak dapat terhubung ke server Midtrans.' });
  }
});

// Demo payment confirmation (only for provider='demo')
router.post('/demo-confirm', requireAuth, (req, res) => {
  const { orderId, paymentType = 'qris_demo' } = req.body || {};
  const tx = db
    .prepare('SELECT * FROM transactions WHERE order_id = ? AND user_id = ?')
    .get(orderId, req.user.id);

  if (!tx) {
    return res.status(404).json({ error: 'Transaksi tidak ditemukan.' });
  }
  if (tx.provider !== 'demo') {
    return res.status(403).json({ error: 'Konfirmasi demo hanya untuk transaksi simulasi.' });
  }
  if (tx.status === 'paid') {
    const userRow = db
      .prepare('SELECT id, username, email, avatar, plan, subscription_expires_at FROM users WHERE id = ?')
      .get(req.user.id);
    return res.json({ ok: true, user: formatUserWithPlan(userRow) });
  }

  const paidAt = new Date().toISOString();
  db.prepare(
    `UPDATE transactions SET status = 'paid', payment_type = ?, paid_at = ? WHERE id = ?`
  ).run(paymentType, paidAt, tx.id);

  activateSubscription(tx.user_id, tx.plan, tx.billing_cycle);

  const userRow = db
    .prepare('SELECT id, username, email, avatar, plan, subscription_expires_at FROM users WHERE id = ?')
    .get(req.user.id);

  res.json({ ok: true, user: formatUserWithPlan(userRow) });
});

// Midtrans HTTP Notification Webhook
router.post('/webhook/midtrans', (req, res) => {
  const mt = getMidtransConfig();
  if (!mt.enabled) {
    return res.status(503).json({ error: 'Midtrans tidak dikonfigurasi.' });
  }

  const {
    order_id,
    status_code,
    gross_amount,
    signature_key,
    transaction_status,
    fraud_status,
    payment_type,
  } = req.body || {};

  if (!order_id || !status_code || !gross_amount || !signature_key) {
    return res.status(400).json({ error: 'Payload webhook tidak lengkap.' });
  }

  const expectedSig = crypto
    .createHash('sha512')
    .update(`${order_id}${status_code}${gross_amount}${mt.serverKey}`)
    .digest('hex');

  if (expectedSig !== signature_key) {
    return res.status(403).json({ error: 'Signature Midtrans tidak valid.' });
  }

  const tx = db.prepare('SELECT * FROM transactions WHERE order_id = ?').get(order_id);
  if (!tx) {
    return res.status(404).json({ error: 'Order tidak ditemukan.' });
  }

  const isSuccess =
    transaction_status === 'settlement' ||
    (transaction_status === 'capture' && fraud_status === 'accept');

  if (isSuccess && tx.status !== 'paid') {
    const paidAt = new Date().toISOString();
    db.prepare(
      `UPDATE transactions SET status = 'paid', payment_type = ?, paid_at = ? WHERE id = ?`
    ).run(payment_type || 'midtrans', paidAt, tx.id);
    activateSubscription(tx.user_id, tx.plan, tx.billing_cycle);
  } else if (['deny', 'cancel'].includes(transaction_status)) {
    db.prepare(`UPDATE transactions SET status = 'failed', payment_type = ? WHERE id = ?`).run(
      payment_type || null,
      tx.id
    );
  } else if (transaction_status === 'expire') {
    db.prepare(`UPDATE transactions SET status = 'expired', payment_type = ? WHERE id = ?`).run(
      payment_type || null,
      tx.id
    );
  }

  res.json({ ok: true });
});

router.post('/cancel', requireAuth, (req, res) => {
  db.prepare("UPDATE users SET plan = 'free', subscription_expires_at = NULL WHERE id = ?").run(
    req.user.id
  );
  const userRow = db
    .prepare('SELECT id, username, email, avatar, plan, subscription_expires_at FROM users WHERE id = ?')
    .get(req.user.id);
  res.json({ ok: true, user: formatUserWithPlan(userRow) });
});

export default router;
