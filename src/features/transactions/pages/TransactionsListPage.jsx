import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useSelector } from 'react-redux';
import {
  Badge,
  Button,
  DatePicker,
  Modal,
  PageHeader,
  PrintButton,
  ReceiptPreview,
  Select,
  Spinner,
  Table,
} from '../../../components/ui';
import { useDateRangeFilter } from '../../../hooks/useDateRangeFilter';
import { useRole } from '../../../hooks/useRole';
import { useToast } from '../../../hooks/useToast';
import { formatCurrency, formatDate, formatYards } from '../../../utils/formatters';
import { getClients } from '../../clients/clientsService';
import { getRecoveries } from '../../recoveries/recoveryService';
import { getReturns } from '../../returns/returnService';
import { getSalesmen } from '../../salesmen/salesmenService';
import { SaleForm } from '../components/SaleForm';
import {
  confirmCashSaleBank,
  getTransactions,
  markReceiptSent,
  rejectCashSaleBank,
} from '../transactionService';
import { ReturnForm } from '../../returns/components/ReturnForm';

const KIND_TABS = [
  { id: 'all', label: 'All transactions' },
  { id: 'cash', label: 'Cash sale' },
  { id: 'credit', label: 'Sale (credit)' },
  { id: 'recovery', label: 'Recovery' },
  { id: 'discount', label: 'Discounts' },
  { id: 'return', label: 'Returns' },
];

export function TransactionsListPage() {
  const [searchParams] = useSearchParams();
  const profile = useSelector((s) => s.auth.profile);
  const { isAdmin } = useRole();
  const {
    start,
    end,
    setStart,
    setEnd,
    inRange,
    fromStart,
    setFromStart,
    setThisMonth,
  } = useDateRangeFilter();
  const [sales, setSales] = useState([]);
  const [recoveries, setRecoveries] = useState([]);
  const [returns, setReturns] = useState([]);
  const [clients, setClients] = useState([]);
  const [salesmen, setSalesmen] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saleOpen, setSaleOpen] = useState(false);
  const [receipt, setReceipt] = useState(null);
  const [retFor, setRetFor] = useState(null);
  const [clientId, setClientId] = useState(searchParams.get('clientId') || '');
  const [salesmanId, setSalesmanId] = useState(searchParams.get('salesmanId') || '');
  const [kind, setKind] = useState('all');
  const toast = useToast();

  async function reload() {
    setLoading(true);
    const [t, r, rt, c, s] = await Promise.all([
      getTransactions(),
      getRecoveries(),
      getReturns(),
      getClients(),
      getSalesmen(),
    ]);
    setSales(t);
    setRecoveries(r);
    setReturns(rt);
    setClients(c);
    setSalesmen(s);
    setLoading(false);
  }

  useEffect(() => {
    reload().catch((e) => toast(e.message, 'danger'));
  }, []);

  const ledger = useMemo(() => {
    const matchParty = (row) =>
      (!clientId || row.clientId === clientId) && (!salesmanId || row.salesmanId === salesmanId);

    const saleRows = sales.filter((r) => inRange(r.date) && matchParty(r)).map((r) => {
      const rejected = r.bankStatus === 'rejected';
      const pendingBank = r.paymentType === 'cash' && r.cashMode === 'bank' && r.bankStatus === 'pending';
      let detail = `${r.itemName} · ${formatYards(r.yards)}`;
      if (Number(r.discountAmount) > 0) detail += ` · disc ${formatCurrency(r.discountAmount)}`;
      if (rejected) detail += ` · rejected${r.rejectReason ? ` · ${r.rejectReason}` : ''}`;
      else if (pendingBank) detail += ' · bank pending';
      if (r.notes) detail += ` · ${r.notes}`;
      return {
        id: `sale-${r.id}`,
        rawId: r.id,
        kind: r.paymentType === 'cash' ? 'cash' : 'credit',
        date: r.date,
        clientId: r.clientId,
        clientName: r.clientName,
        salesmanName: r.salesmanName,
        detail,
        amount: Number(r.netAmount || 0),
        discountAmount: Number(r.discountAmount || 0),
        payLabel: r.paymentType === 'cash' ? (r.cashMode === 'bank' ? 'cash·bank' : 'cash') : 'credit',
        status: r.bankStatus || r.status || 'active',
        raw: r,
      };
    });

    const recoveryRows = recoveries.filter((r) => inRange(r.date) && matchParty(r)).map((r) => ({
      id: `rec-${r.id}`,
      rawId: r.id,
      kind: 'recovery',
      date: r.date,
      clientId: r.clientId,
      clientName: r.clientName,
      salesmanName: r.salesmanName,
      detail:
        r.bankStatus === 'rejected'
          ? `Recovery rejected${r.rejectReason ? ` · ${r.rejectReason}` : ''}`
          : `Recovery · ${r.paymentMode}${r.notes ? ` · ${r.notes}` : ''}`,
      amount: Number(r.amount || 0),
      discountAmount: 0,
      payLabel: r.paymentMode,
      status: r.bankStatus || 'ok',
      raw: r,
    }));

    const returnRows = returns.filter((r) => inRange(r.date) && matchParty(r)).map((r) => ({
      id: `ret-${r.id}`,
      rawId: r.id,
      kind: 'return',
      date: r.date,
      clientId: r.clientId,
      clientName: r.clientName,
      salesmanName: r.salesmanName,
      detail: `Return · ${r.itemName} · ${formatYards(r.yardsReturned)} · ${r.status}`,
      amount: Number(r.refundAmount || 0),
      discountAmount: 0,
      payLabel: 'return',
      status: r.status,
      raw: r,
    }));

    let rows = [...saleRows, ...recoveryRows, ...returnRows];
    if (kind === 'cash') rows = saleRows.filter((r) => r.kind === 'cash');
    else if (kind === 'credit') rows = saleRows.filter((r) => r.kind === 'credit');
    else if (kind === 'recovery') rows = recoveryRows;
    else if (kind === 'return') rows = returnRows;
    else if (kind === 'discount') rows = saleRows.filter((r) => r.discountAmount > 0);

    return [...rows].sort((a, b) => {
      const byDate = String(b.date || '').localeCompare(String(a.date || ''));
      if (byDate) return byDate;
      return String(b.id).localeCompare(String(a.id));
    });
  }, [sales, recoveries, returns, inRange, clientId, salesmanId, kind]);

  const totals = useMemo(() => {
    const salesAmt = ledger
      .filter((r) => r.kind === 'cash' || r.kind === 'credit')
      .reduce((s, r) => s + r.amount, 0);
    const recoveryAmt = ledger
      .filter((r) => r.kind === 'recovery' && r.status !== 'rejected')
      .reduce((s, r) => s + r.amount, 0);
    const discountAmt = ledger.reduce((s, r) => s + Number(r.discountAmount || 0), 0);
    return { salesAmt, recoveryAmt, discountAmt, count: ledger.length };
  }, [ledger]);

  return (
    <div>
      <PageHeader
        title="Transactions"
        subtitle="Cash sale stays with salesman until deposit/confirm. Timeline of sales, recoveries, discounts, returns."
        actions={
          <>
            <PrintButton
              title="Transactions"
              subtitle={`${fromStart ? 'From start' : formatDate(start)} → ${formatDate(end)} · ${kind}`}
              columns={[
                { header: 'Date', value: (r) => formatDate(r.date) },
                { header: 'Type', value: (r) => r.kind },
                { header: 'Client', value: (r) => r.clientName },
                { header: 'Detail', value: (r) => r.detail },
                { header: 'Amount', value: (r) => formatCurrency(r.amount) },
                { header: 'Pay', value: (r) => r.payLabel },
                { header: 'Status', value: (r) => r.status },
              ]}
              rows={ledger}
            />
            <Button onClick={() => setSaleOpen(true)}>+ New Sale</Button>
          </>
        }
      />

      <div className="mb-3 flex flex-wrap gap-1 rounded-md border border-ink-100 bg-white p-1">
        {KIND_TABS.map((opt) => (
          <button
            key={opt.id}
            type="button"
            onClick={() => setKind(opt.id)}
            className={`rounded px-2.5 py-1 text-sm ${
              kind === opt.id ? 'bg-brand-500 text-white' : 'text-ink-700 hover:bg-brand-50'
            }`}
          >
            {opt.label}
          </button>
        ))}
      </div>

      <div className="mb-4 grid gap-3 md:grid-cols-2 xl:grid-cols-4">
        <DatePicker
          mode="range"
          start={start}
          end={end}
          fromStart={fromStart}
          onStartChange={setStart}
          onEndChange={setEnd}
          onFromStart={setFromStart}
          onThisMonth={setThisMonth}
        />
        <Select value={clientId} onChange={(e) => setClientId(e.target.value)} placeholder="All shops">
          {clients.map((c) => (
            <option key={c.id} value={c.id}>
              {c.shopName}
            </option>
          ))}
        </Select>
        <Select value={salesmanId} onChange={(e) => setSalesmanId(e.target.value)} placeholder="All salesmen">
          {salesmen.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </Select>
      </div>

      <p className="mb-3 text-sm text-ink-500">
        {totals.count} rows · Sales {formatCurrency(totals.salesAmt)} · Recovery{' '}
        {formatCurrency(totals.recoveryAmt)} · Discount {formatCurrency(totals.discountAmt)}
      </p>

      {loading ? (
        <Spinner />
      ) : (
        <Table
          rows={ledger}
          empty="No transactions in this range."
          columns={[
            { key: 'date', header: 'Date', render: (r) => formatDate(r.date) },
            {
              key: 'kind',
              header: 'Type',
              render: (r) => (
                <Badge
                  tone={
                    r.kind === 'recovery'
                      ? 'gold'
                      : r.kind === 'return'
                        ? 'returned'
                        : r.kind === 'cash'
                          ? 'cash'
                          : 'credit'
                  }
                >
                  {r.kind === 'credit' ? 'sale' : r.kind}
                </Badge>
              ),
            },
            {
              key: 'clientName',
              header: 'Client',
              render: (r) =>
                r.clientId ? (
                  <Link className="text-brand-700 hover:underline" to={`/clients/${r.clientId}`}>
                    {r.clientName}
                  </Link>
                ) : (
                  r.clientName
                ),
            },
            { key: 'salesmanName', header: 'Salesman' },
            { key: 'detail', header: 'Detail' },
            {
              key: 'amount',
              header: 'Amount',
              render: (r) => (
                <span
                  className={
                    r.status === 'rejected'
                      ? 'text-danger line-through'
                      : r.kind === 'recovery'
                        ? 'text-success'
                        : r.kind === 'return'
                          ? 'text-danger'
                          : undefined
                  }
                >
                  {r.kind === 'recovery' ? '− ' : r.kind === 'return' && r.amount ? '− ' : ''}
                  {formatCurrency(r.amount)}
                </span>
              ),
            },
            { key: 'payLabel', header: 'Pay' },
            {
              key: 'status',
              header: 'Status',
              render: (r) => <Badge tone={r.status === 'rejected' ? 'rejected' : 'default'}>{r.status}</Badge>,
            },
            {
              key: 'actions',
              header: '',
              render: (r) => (
                <div className="flex flex-wrap gap-1">
                  {(r.kind === 'cash' || r.kind === 'credit') && (
                    <>
                      <Button size="sm" variant="ghost" onClick={() => setReceipt(r.raw)}>
                        Print
                      </Button>
                      {r.raw.status !== 'returned' && (
                        <Button size="sm" variant="ghost" onClick={() => setRetFor(r.raw)}>
                          Return
                        </Button>
                      )}
                      {isAdmin &&
                        r.kind === 'cash' &&
                        r.raw.cashMode === 'bank' &&
                        r.raw.bankStatus === 'pending' && (
                          <>
                            <Button
                              size="sm"
                              onClick={async () => {
                                try {
                                  await confirmCashSaleBank(r.rawId, profile?.email);
                                  toast('Cash sale bank confirmed → office bank', 'success');
                                  reload();
                                } catch (err) {
                                  toast(err.message, 'danger');
                                }
                              }}
                            >
                              Confirm bank
                            </Button>
                            <Button
                              size="sm"
                              variant="danger"
                              onClick={async () => {
                                const reason = window.prompt('Reject reason (optional)');
                                if (reason === null) return;
                                try {
                                  await rejectCashSaleBank(r.rawId, reason, profile?.email);
                                  toast('Rejected — salesman bank reversed', 'success');
                                  reload();
                                } catch (err) {
                                  toast(err.message, 'danger');
                                }
                              }}
                            >
                              Reject
                            </Button>
                          </>
                        )}
                    </>
                  )}
                  {r.kind === 'recovery' && (
                    <Button size="sm" variant="ghost" onClick={() => setReceipt({ ...r.raw, _type: 'recovery' })}>
                      Print
                    </Button>
                  )}
                </div>
              ),
            },
          ]}
        />
      )}

      <Modal open={saleOpen} onClose={() => setSaleOpen(false)} title="New sale" size="lg">
        <SaleForm
          initial={{ clientId, salesmanId }}
          onCreated={(txn) => {
            toast('Sale recorded — money stays with salesman until deposit/confirm', 'success');
            setSaleOpen(false);
            setReceipt(txn);
            reload();
          }}
        />
      </Modal>
      <Modal open={Boolean(receipt)} onClose={() => setReceipt(null)} title="Receipt / print">
        {receipt && (
          <ReceiptPreview
            type={receipt._type === 'recovery' ? 'recovery' : 'sale'}
            data={receipt}
            phone={clients.find((c) => c.id === receipt.clientId)?.contact}
            onSent={() =>
              receipt._type === 'recovery' ? undefined : markReceiptSent(receipt.id)
            }
          />
        )}
      </Modal>
      <Modal open={Boolean(retFor)} onClose={() => setRetFor(null)} title="Report a return" size="lg">
        {retFor && (
          <ReturnForm
            initial={{
              originalTransactionId: retFor.id,
              clientId: retFor.clientId,
              yardsReturned: '',
            }}
            onCancel={() => setRetFor(null)}
            onCreated={() => {
              toast('Return submitted — stock will go to salesman inventory on confirm', 'success');
              setRetFor(null);
              reload();
            }}
          />
        )}
      </Modal>
    </div>
  );
}
