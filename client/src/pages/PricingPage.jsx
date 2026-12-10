import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Check,
  Crown,
  Sparkles,
  CreditCard,
  ShieldCheck,
  Receipt,
  X,
  Zap,
  QrCode,
  Building2,
  Wallet,
} from 'lucide-react';
import Navbar from '../components/Navbar';
import { apiFetch } from '../utils/api';
import { useAuth } from '../context/AuthContext';

function formatRupiah(amount) {
  if (!amount) return 'Rp 0';
  return 'Rp ' + Number(amount).toLocaleString('id-ID');
}

function loadSnapScript(snapJsUrl, clientKey) {
  return new Promise((resolve, reject) => {
    if (window.snap) return resolve(window.snap);
    const existing = document.querySelector(`script[src="${snapJsUrl}"]`);
    if (existing) {
      existing.addEventListener('load', () => resolve(window.snap));
      return;
    }
    const script = document.createElement('script');
    script.src = snapJsUrl;
    script.setAttribute('data-client-key', clientKey);
    script.onload = () => resolve(window.snap);
    script.onerror = () => reject(new Error('Gagal memuat Midtrans Snap.js'));
    document.head.appendChild(script);
  });
}

export default function PricingPage() {
  const { user, setUser, refreshUser } = useAuth();
  const navigate = useNavigate();

  const [plans, setPlans] = useState([]);
  const [midtrans, setMidtrans] = useState({ enabled: false, clientKey: '', snapJsUrl: '' });
  const [billingCycle, setBillingCycle] = useState('monthly'); // monthly | yearly
  const [usage, setUsage] = useState(null);
  const [transactions, setTransactions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [processingPlan, setProcessingPlan] = useState('');
  const [message, setMessage] = useState({ type: '', text: '' });

  // Demo checkout modal state
  const [demoOrder, setDemoOrder] = useState(null);
  const [demoMethod, setDemoMethod] = useState('qris_demo');
  const [confirmingDemo, setConfirmingDemo] = useState(false);

  async function loadAll() {
    setLoading(true);
    try {
      const plansData = await apiFetch('/api/billing/plans');
      setPlans(plansData.plans || []);
      setMidtrans(plansData.midtrans || { enabled: false });

      if (user) {
        const meData = await apiFetch('/api/billing/me');
        setUsage(meData.usage || null);
        setTransactions(meData.transactions || []);
        if (meData.user) setUser(meData.user);
      }
    } catch (err) {
      setMessage({ type: 'error', text: err.message });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAll();
  }, [Boolean(user)]);

  async function handleCheckout(planId) {
    if (!user) {
      navigate('/auth');
      return;
    }
    if (planId === 'free') return;

    setMessage({ type: '', text: '' });
    setProcessingPlan(planId);

    try {
      const data = await apiFetch('/api/billing/checkout', {
        method: 'POST',
        body: JSON.stringify({ plan: planId, billingCycle }),
      });

      if (data.mode === 'demo') {
        setDemoOrder(data);
        return;
      }

      // Real Midtrans Snap flow
      const snap = await loadSnapScript(data.snapJsUrl, data.clientKey);
      snap.pay(data.snapToken, {
        onSuccess: async () => {
          setMessage({
            type: 'success',
            text: 'Pembayaran berhasil! Paket langgananmu sedang diaktifkan.',
          });
          setTimeout(async () => {
            await refreshUser();
            await loadAll();
          }, 1500);
        },
        onPending: () => {
          setMessage({
            type: 'info',
            text: `Pembayaran menunggu penyelesaian (Order ${data.orderId}). Selesaikan pembayaranmu untuk mengaktifkan paket.`,
          });
          loadAll();
        },
        onError: () => {
          setMessage({ type: 'error', text: 'Pembayaran gagal. Silakan coba lagi.' });
        },
        onClose: () => {
          loadAll();
        },
      });
    } catch (err) {
      setMessage({ type: 'error', text: err.message });
    } finally {
      setProcessingPlan('');
    }
  }

  async function handleConfirmDemo() {
    if (!demoOrder) return;
    setConfirmingDemo(true);
    try {
      const res = await apiFetch('/api/billing/demo-confirm', {
        method: 'POST',
        body: JSON.stringify({ orderId: demoOrder.orderId, paymentType: demoMethod }),
      });
      if (res.user) setUser(res.user);
      setDemoOrder(null);
      setMessage({
        type: 'success',
        text: `Selamat! Paket ${demoOrder.planName} berhasil diaktifkan (Mode Simulasi).`,
      });
      await loadAll();
    } catch (err) {
      setMessage({ type: 'error', text: err.message });
    } finally {
      setConfirmingDemo(false);
    }
  }

  async function handleCancelSubscription() {
    if (!confirm('Yakin ingin membatalkan langganan dan kembali ke paket Gratis?')) return;
    try {
      const res = await apiFetch('/api/billing/cancel', { method: 'POST' });
      if (res.user) setUser(res.user);
      setMessage({ type: 'info', text: 'Langganan telah dibatalkan. Akunmu kini di paket Gratis.' });
      await loadAll();
    } catch (err) {
      setMessage({ type: 'error', text: err.message });
    }
  }

  const currentPlanId = user?.plan || 'free';

  return (
    <div className="min-h-screen flex flex-col bg-[#f2f2f2]">
      <Navbar />

      <main className="max-w-6xl mx-auto w-full px-4 sm:px-6 py-10 space-y-10">
        {/* Hero Header */}
        <div className="text-center max-w-2xl mx-auto space-y-3">
          <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-purple-100 text-[#46178f] text-xs font-extrabold uppercase tracking-wider">
            <Crown className="w-4 h-4" />
            Paket Langganan QuizNow!
          </div>
          <h1 className="font-display font-black text-3xl sm:text-4xl text-slate-900">
            Pilih Paket yang Sesuai untuk Kuis &amp; Eventmu
          </h1>
          <p className="text-slate-600 text-sm sm:text-base">
            Pembayaran instan via <strong>Midtrans</strong> (QRIS, Virtual Account, GoPay, OVO,
            Dana, Kartu Kredit) — aktif otomatis dalam hitungan detik.
          </p>

          {/* Billing Cycle Toggle */}
          <div className="pt-3 flex items-center justify-center">
            <div className="inline-flex bg-white p-1.5 rounded-2xl border border-slate-200 shadow-xs">
              <button
                onClick={() => setBillingCycle('monthly')}
                className={`px-5 py-2 rounded-xl text-sm font-bold transition cursor-pointer ${
                  billingCycle === 'monthly'
                    ? 'bg-[#46178f] text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Bulanan
              </button>
              <button
                onClick={() => setBillingCycle('yearly')}
                className={`px-5 py-2 rounded-xl text-sm font-bold transition flex items-center gap-2 cursor-pointer ${
                  billingCycle === 'yearly'
                    ? 'bg-[#46178f] text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Tahunan
                <span className="px-2 py-0.5 rounded-full bg-emerald-400 text-slate-900 text-[11px] font-black">
                  Hemat 20%
                </span>
              </button>
            </div>
          </div>

          {!midtrans.enabled && (
            <div className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs font-bold mt-2">
              <Sparkles className="w-4 h-4 text-amber-600" />
              Mode Simulasi/Demo aktif (MIDTRANS_SERVER_KEY belum diisi — kamu tetap bisa mencoba
              alur checkout &amp; upgrade penuh!)
            </div>
          )}
        </div>

        {/* Feedback Alert */}
        {message.text && (
          <div
            className={`p-4 rounded-2xl font-bold text-sm border flex items-center justify-between ${
              message.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : message.type === 'error'
                ? 'bg-red-50 border-red-200 text-red-700'
                : 'bg-blue-50 border-blue-200 text-blue-800'
            }`}
          >
            <span>{message.text}</span>
            <button onClick={() => setMessage({ type: '', text: '' })} className="cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Active Plan Banner for logged-in user */}
        {user && (
          <div className="bg-white rounded-2xl p-6 shadow-xs border border-slate-200 flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2.5">
                <span className="text-xs font-extrabold uppercase tracking-wider text-slate-500">
                  Paket Aktif Kamu:
                </span>
                <span
                  className={`px-3 py-0.5 rounded-full text-xs font-black uppercase ${
                    currentPlanId === 'business'
                      ? 'bg-amber-100 text-amber-800'
                      : currentPlanId === 'pro'
                      ? 'bg-blue-100 text-blue-800'
                      : 'bg-slate-200 text-slate-700'
                  }`}
                >
                  {user.planName || 'Gratis'}
                </span>
              </div>
              <p className="text-sm text-slate-600 font-medium">
                Kapasitas: <strong>{user.limits?.maxPlayers || 10} pemain/game</strong> • Kuis
                dibuat:{' '}
                <strong>
                  {usage?.quizCount ?? 0} /{' '}
                  {user.limits?.maxQuizzes === -1 ? '∞' : user.limits?.maxQuizzes || 3}
                </strong>
                {user.subscriptionExpiresAt && (
                  <>
                    {' '}
                    • Berlaku hingga{' '}
                    <strong>
                      {new Date(user.subscriptionExpiresAt).toLocaleDateString('id-ID', {
                        day: 'numeric',
                        month: 'long',
                        year: 'numeric',
                      })}
                    </strong>
                  </>
                )}
              </p>
            </div>

            {currentPlanId !== 'free' && (
              <button
                onClick={handleCancelSubscription}
                className="px-4 py-2 rounded-xl text-xs font-bold text-red-600 bg-red-50 hover:bg-red-100 border border-red-200 cursor-pointer self-start md:self-center"
              >
                Batalkan Langganan
              </button>
            )}
          </div>
        )}

        {/* 3 Pricing Cards */}
        {loading ? (
          <div className="grid md:grid-cols-3 gap-6">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-96 bg-white rounded-2xl animate-pulse border border-slate-200" />
            ))}
          </div>
        ) : (
          <div className="grid md:grid-cols-3 gap-6 items-stretch">
            {plans.map((plan) => {
              const price = billingCycle === 'yearly' ? plan.yearlyPrice : plan.monthlyPrice;
              const isCurrent = user && currentPlanId === plan.id;
              const isPopular = Boolean(plan.popular);

              return (
                <div
                  key={plan.id}
                  className={`bg-white rounded-3xl p-7 flex flex-col justify-between relative transition ${
                    isPopular
                      ? 'border-2 border-[#46178f] shadow-xl scale-[1.01]'
                      : 'border border-slate-200 shadow-sm'
                  }`}
                >
                  {isPopular && (
                    <div className="absolute -top-3.5 left-1/2 -translate-x-1/2 px-4 py-1 rounded-full bg-[#46178f] text-white text-xs font-display font-extrabold uppercase tracking-wider shadow-md">
                      Paling Populer
                    </div>
                  )}

                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <h2 className="font-display font-black text-2xl text-slate-900">
                        {plan.name}
                      </h2>
                      {plan.id === 'business' && <Crown className="w-6 h-6 text-amber-500" />}
                      {plan.id === 'pro' && <Zap className="w-6 h-6 text-[#1368ce]" />}
                    </div>
                    <p className="text-sm text-slate-500 min-h-[2.5rem]">{plan.tagline}</p>

                    <div className="my-6 pb-6 border-b border-slate-100">
                      <div className="flex items-baseline gap-1">
                        <span className="font-display font-black text-4xl text-slate-900">
                          {formatRupiah(price)}
                        </span>
                        {price > 0 && (
                          <span className="text-sm font-bold text-slate-500">
                            /{billingCycle === 'yearly' ? 'tahun' : 'bulan'}
                          </span>
                        )}
                      </div>
                      {billingCycle === 'yearly' && price > 0 && (
                        <p className="text-xs font-bold text-emerald-600 mt-1">
                          Setara {formatRupiah(Math.round(price / 12))}/bulan
                        </p>
                      )}
                    </div>

                    <ul className="space-y-3 mb-8">
                      {plan.features.map((feat) => (
                        <li key={feat} className="flex items-start gap-2.5 text-sm text-slate-700 font-medium">
                          <Check className="w-5 h-5 text-[#26890c] shrink-0 mt-0.5 stroke-[2.5]" />
                          <span>{feat}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div>
                    {isCurrent ? (
                      <button
                        disabled
                        className="w-full py-3.5 rounded-xl bg-slate-100 text-slate-500 font-display font-extrabold text-sm cursor-default"
                      >
                        Paket Aktif Saat Ini
                      </button>
                    ) : plan.id === 'free' ? (
                      <button
                        disabled
                        className="w-full py-3.5 rounded-xl border border-slate-200 text-slate-500 font-display font-bold text-sm"
                      >
                        Paket Dasar
                      </button>
                    ) : (
                      <button
                        onClick={() => handleCheckout(plan.id)}
                        disabled={processingPlan === plan.id}
                        className={`w-full py-3.5 rounded-xl text-white font-display font-extrabold text-sm flex items-center justify-center gap-2 btn-3d cursor-pointer disabled:opacity-60 ${
                          plan.id === 'business'
                            ? 'bg-[#d89e00] hover:bg-[#bd8a00]'
                            : 'bg-[#46178f] hover:bg-[#381272]'
                        }`}
                      >
                        <CreditCard className="w-4 h-4" />
                        {processingPlan === plan.id
                          ? 'Memproses...'
                          : `Upgrade ke ${plan.name}`}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Transaction History */}
        {user && transactions.length > 0 && (
          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center gap-2 font-display font-extrabold text-lg text-slate-900">
              <Receipt className="w-5 h-5 text-[#46178f]" />
              Riwayat Transaksi
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 text-xs uppercase text-slate-500 font-bold">
                  <tr>
                    <th className="px-6 py-3">Order ID</th>
                    <th className="px-6 py-3">Paket</th>
                    <th className="px-6 py-3">Nominal</th>
                    <th className="px-6 py-3">Metode</th>
                    <th className="px-6 py-3">Status</th>
                    <th className="px-6 py-3">Tanggal</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {transactions.map((tx) => (
                    <tr key={tx.id} className="hover:bg-slate-50/60">
                      <td className="px-6 py-3.5 font-mono text-xs font-bold text-slate-700">
                        {tx.order_id}
                      </td>
                      <td className="px-6 py-3.5 font-bold capitalize">
                        {tx.plan} ({tx.billing_cycle === 'yearly' ? 'Tahunan' : 'Bulanan'})
                      </td>
                      <td className="px-6 py-3.5 font-display font-extrabold">
                        {formatRupiah(tx.amount)}
                      </td>
                      <td className="px-6 py-3.5 text-xs uppercase font-semibold text-slate-500">
                        {tx.payment_type || tx.provider}
                      </td>
                      <td className="px-6 py-3.5">
                        <span
                          className={`px-2.5 py-0.5 rounded-full text-xs font-extrabold uppercase ${
                            tx.status === 'paid'
                              ? 'bg-emerald-100 text-emerald-800'
                              : tx.status === 'pending'
                              ? 'bg-amber-100 text-amber-800'
                              : 'bg-red-100 text-red-700'
                          }`}
                        >
                          {tx.status === 'paid'
                            ? 'Lunas'
                            : tx.status === 'pending'
                            ? 'Menunggu'
                            : tx.status}
                        </span>
                      </td>
                      <td className="px-6 py-3.5 text-xs text-slate-500">
                        {new Date(tx.paid_at || tx.created_at).toLocaleString('id-ID')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </main>

      {/* Demo / Simulation Checkout Modal */}
      {demoOrder && (
        <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl space-y-5 animate-pop-in">
            <div className="flex items-center justify-between border-b border-slate-100 pb-4">
              <div>
                <span className="text-[11px] font-extrabold uppercase tracking-wider text-amber-600 bg-amber-50 px-2.5 py-0.5 rounded-full">
                  Simulasi Midtrans Snap
                </span>
                <h3 className="font-display font-black text-xl text-slate-900 mt-1">
                  QuizNow {demoOrder.planName}
                </h3>
              </div>
              <button
                onClick={() => setDemoOrder(null)}
                className="p-2 rounded-xl hover:bg-slate-100 text-slate-500 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="bg-slate-50 rounded-2xl p-4 flex items-center justify-between">
              <div>
                <p className="text-xs font-bold text-slate-500">Order ID</p>
                <p className="font-mono text-xs font-bold text-slate-800">{demoOrder.orderId}</p>
              </div>
              <div className="text-right">
                <p className="text-xs font-bold text-slate-500">Total Tagihan</p>
                <p className="font-display font-black text-2xl text-[#46178f]">
                  {formatRupiah(demoOrder.amount)}
                </p>
              </div>
            </div>

            <div className="space-y-2">
              <p className="text-xs font-extrabold uppercase tracking-wider text-slate-500">
                Pilih Metode Pembayaran (Simulasi)
              </p>
              {[
                { id: 'qris_demo', label: 'QRIS (GoPay / OVO / Dana / ShopeePay)', icon: QrCode },
                { id: 'bca_va_demo', label: 'BCA Virtual Account', icon: Building2 },
                { id: 'ewallet_demo', label: 'GoPay / E-Wallet Instan', icon: Wallet },
              ].map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setDemoMethod(id)}
                  className={`w-full p-3.5 rounded-xl border-2 flex items-center gap-3 text-left text-sm font-bold transition cursor-pointer ${
                    demoMethod === id
                      ? 'border-[#46178f] bg-purple-50 text-[#46178f]'
                      : 'border-slate-200 hover:border-slate-300 text-slate-700'
                  }`}
                >
                  <Icon className="w-5 h-5 shrink-0" />
                  <span>{label}</span>
                </button>
              ))}
            </div>

            <button
              onClick={handleConfirmDemo}
              disabled={confirmingDemo}
              className="w-full py-3.5 rounded-xl bg-[#26890c] hover:bg-[#1f720a] text-white font-display font-extrabold flex items-center justify-center gap-2 btn-3d cursor-pointer disabled:opacity-60"
            >
              <ShieldCheck className="w-5 h-5" />
              {confirmingDemo ? 'Mengaktifkan Paket...' : 'Bayar Sekarang (Simulasi)'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
