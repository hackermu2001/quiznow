import { db } from './db.js';

export const PLANS = {
  free: {
    id: 'free',
    name: 'Gratis',
    tagline: 'Cocok untuk coba-coba dan kelas kecil',
    monthlyPrice: 0,
    yearlyPrice: 0,
    maxPlayers: 10,
    maxQuizzes: 3,
    allowTypeAnswer: false,
    allowCsvExport: false,
    badgeColor: '#64748b',
    features: [
      'Maksimal 10 pemain per sesi live',
      'Maksimal 3 kuis tersimpan',
      'Tipe soal Pilihan Ganda & Benar/Salah',
      'Papan skor real-time & Podium',
      'Ringkasan laporan permainan',
    ],
  },
  pro: {
    id: 'pro',
    name: 'Pro',
    tagline: 'Untuk guru, trainer, dan komunitas aktif',
    monthlyPrice: 49000,
    yearlyPrice: 470000,
    maxPlayers: 100,
    maxQuizzes: -1, // unlimited
    allowTypeAnswer: true,
    allowCsvExport: false,
    badgeColor: '#1368ce',
    popular: true,
    features: [
      'Maksimal 100 pemain per sesi live',
      'Kuis tersimpan tanpa batas (Unlimited)',
      'Semua tipe soal termasuk Ketik Jawaban',
      'Acak soal, acak jawaban & Auto-advance',
      'Laporan detail & analisis per soal',
    ],
  },
  business: {
    id: 'business',
    name: 'Business',
    tagline: 'Untuk event besar, perusahaan, & sekolah',
    monthlyPrice: 149000,
    yearlyPrice: 1430000,
    maxPlayers: 500,
    maxQuizzes: -1, // unlimited
    allowTypeAnswer: true,
    allowCsvExport: true,
    badgeColor: '#d89e00',
    features: [
      'Maksimal 500 pemain per sesi live',
      'Kuis tersimpan tanpa batas (Unlimited)',
      'Semua tipe soal termasuk Ketik Jawaban',
      'Ekspor laporan hasil ke CSV / Excel',
      'Prioritas performa & badge Business',
    ],
  },
};

export function getEffectivePlanId(user) {
  if (!user || !user.plan || user.plan === 'free') return 'free';
  if (!PLANS[user.plan]) return 'free';
  if (user.subscription_expires_at) {
    const exp = new Date(user.subscription_expires_at).getTime();
    if (!Number.isNaN(exp) && exp < Date.now()) {
      return 'free';
    }
  }
  return user.plan;
}

export function getPlanForUser(user) {
  const planId = getEffectivePlanId(user);
  return PLANS[planId] || PLANS.free;
}

export function getUserPlanById(userId) {
  if (!userId) return PLANS.free;
  const user = db
    .prepare('SELECT id, plan, subscription_expires_at FROM users WHERE id = ?')
    .get(userId);
  return getPlanForUser(user);
}

export function formatUserWithPlan(user) {
  if (!user) return null;
  const planObj = getPlanForUser(user);
  return {
    id: user.id,
    username: user.username,
    email: user.email,
    avatar: user.avatar,
    plan: planObj.id,
    planName: planObj.name,
    subscriptionExpiresAt: planObj.id === 'free' ? null : user.subscription_expires_at || null,
    limits: {
      maxPlayers: planObj.maxPlayers,
      maxQuizzes: planObj.maxQuizzes,
      allowTypeAnswer: planObj.allowTypeAnswer,
      allowCsvExport: planObj.allowCsvExport,
    },
  };
}
