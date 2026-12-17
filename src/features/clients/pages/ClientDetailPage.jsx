import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  Badge,
  Button,
  DatePicker,
  Modal,
  PageHeader,
  PrintButton,
  Spinner,
  StatCard,
  Table,
  Tabs,
} from '../../../components/ui';
import { useDateRangeFilter } from '../../../hooks/useDateRangeFilter';
import { useToast } from '../../../hooks/useToast';
import { formatCurrency, formatDate, formatPercent, formatYards } from '../../../utils/formatters';
import {
  alignRemainingToCurrent,
  withRunningClientRemaining,
} from '../../../utils/ledgerRemaining';
import { getClientById } from '../clientsService';
import { ClientForm } from '../components/ClientForm';
import { saveClient } from '../clientsSlice';
import { useDispatch } from 'react-redux';
import { getTransactions } from '../../transactions/transactionService';
import { getRecoveries } from '../../recoveries/recoveryService';
import { getReturns } from '../../returns/returnService';
import { SaleForm } from '../../transactions/components/SaleForm';
import { RecoveryForm } from '../../recoveries/components/RecoveryForm';
import { ReturnForm } from '../../returns/components/ReturnForm';

export function ClientDetailPage() {
  const { id } = useParams();
  const toast = useToast();
  const dispatch = useDispatch();
  const [client, setClient] = useState(null);
  const [tab, setTab] = useState('transactions');
  const [edit, setEdit] = useState(false);
  const [saleOpen, setSaleOpen] = useState(false);
  const [recOpen, setRecOpen] = useState(false);
  const [returnOpen, setReturnOpen] = useState(false);
  const [txns, setTxns] = useState([]);
  const [recs, setRecs] = useState([]);
  const [rets, setRets] = useState([]);
  const [ledgerKind, setLedgerKind] = useState('all');
  const {
    start,
    end,
    setStart,
    setEnd,
    inRange,
    fromStart,
    setFromStart,
    setThisMonth,
  } = useDateRangeFilter({ fromStart: true });

  async function reload() {
    const c = await getClientById(id);
    setClient(c);
    const [t, r, rt] = await Promise.all([
      getTransactions({ clientId: id }),
      getRecoveries({ clientId: id }),
      getReturns({ clientId: id }),
    ]);
    setTxns(t);
    setRecs(r);
    setRets(rt);
  }

  useEffect(() => {
    reload().catch((e) => toast(e.message, 'danger'));
  }, [id]);

  const filteredTx = useMemo(() => txns.filter((r) => inRange(r.date)), [txns, inRange]);
  const filteredRec = useMemo(() => recs.filter((r) => inRange(r.date)), [recs, inRange]);
  const filteredRet = useMemo(() => rets.filter((r) => inRange(r.date)), [rets, inRange]);

  const ledgerRows = useMemo(() => {
    const sales = filteredTx.map((r) => {
      let detail = r.itemName || 'Sale';
      if (Number(r.discountAmount) > 0) detail += ` · disc ${formatCurrency(r.discountAmount)}`;
      if (r.bankStatus === 'rejected') {
        detail += ` · rejected${r.rejectReason ? ` · ${r.rejectReason}` : ''}`;
      } else if (r.paymentType === 'cash' && r.cashMode === 'bank' && r.bankStatus === 'pending') {
        detail += ' · bank pending';
      }
      if (r.notes) detail += ` · ${r.notes}`;
      return {
        id: `sale-${r.id}`,
        kind: 'sale',
        date: r.date,
        detail,
        amount: Number(r.netAmount || 0),
        paymentType: r.paymentType,
        payLabel:
          r.paymentType === 'cash'
            ? r.cashMode === 'bank'
              ? 'cash·bank'
              : 'cash'
            : 'credit',
        status: r.bankStatus || r.status,
      };
    });
    const recoveries = filteredRec.map((r) => ({
      id: `rec-${r.id}`,
      kind: 'recovery',
      date: r.date,
      detail:
        r.bankStatus === 'rejected'
          ? `Rejected${r.rejectReason ? ` · ${r.rejectReason}` : ''}`
          : r.paymentMode === 'bank' && r.bankStatus === 'pending'
            ? `Bank · pending office${r.notes ? ` · ${r.notes}` : ''}`
            : `Recovery · ${r.paymentMode || 'cash'}${r.notes ? ` · ${r.notes}` : ''}`,
      amount: Number(r.amount || 0),
      paymentType: 'recovery',
      payLabel: r.paymentMode || 'cash',
      status: r.bankStatus || 'ok',
    }));
    const returnRows = filteredRet.map((r) => ({
      id: `ret-${r.id}`,
      kind: 'return',
      date: r.date,
      detail: `${r.itemName} · ${formatYards(r.yardsReturned)} · ${r.status}`,
      amount: Number(r.refundAmount || 0),
      paymentType: 'return',
      payLabel: 'return',
      status: r.status,
    }));
    let rows =
      ledgerKind === 'sale'
        ? sales
        : ledgerKind === 'recovery'
          ? recoveries
          : ledgerKind === 'return'
            ? returnRows
            : [...sales, ...recoveries, ...returnRows];
    rows = [...rows].sort((a, b) => {
      const byDate = String(b.date || '').localeCompare(String(a.date || ''));
      if (byDate) return byDate;
      return String(b.id).localeCompare(String(a.id));
    });
    const withRun = withRunningClientRemaining(rows);
    return alignRemainingToCurrent(withRun, client?.balance);
  }, [filteredTx, filteredRec, filteredRet, ledgerKind, client?.balance]);

  if (!client) return <Spinner />;

  const mapsUrl =
    client.gps?.lat != null && client.gps?.lng != null
      ? `https://www.google.com/maps?q=${client.gps.lat},${client.gps.lng}`
      : null;

  return (
    <div>
      <PageHeader
        title={client.shopName}
        subtitle={`Serial ${client.serialNumber} · ${client.ownerName || 'No owner'} · ${client.city || '—'}`}
        actions={
          <>
            <PrintButton
              title={`Client — ${client.shopName}`}
              subtitle={`Serial ${client.serialNumber} · balance ${formatCurrency(client.balance)}`}
              stats={[
                { label: 'Purchase', value: formatCurrency(client.totalPurchase) },
                { label: 'Credit', value: formatCurrency(client.totalCredit) },
                { label: 'Recovery', value: formatCurrency(client.totalRecovery) },
                { label: 'Balance', value: formatCurrency(client.balance) },
              ]}
              columns={[
                { header: 'Date', value: (r) => formatDate(r.date) },
                { header: 'Item', value: (r) => r.itemName },
                { header: 'Pay', value: (r) => r.paymentType },
                { header: 'Net', value: (r) => formatCurrency(r.netAmount) },
              ]}
              rows={filteredTx}
            />
            <Button variant="secondary" onClick={() => setEdit(true)}>
              Edit
            </Button>
            <Button variant="secondary" onClick={() => setReturnOpen(true)}>
              Return
            </Button>
            <Button variant="secondary" onClick={() => setRecOpen(true)}>
              Recovery
            </Button>
            <Button onClick={() => setSaleOpen(true)}>New sale</Button>
          </>
        }
      />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Link
          to={`/salesmen/${client.salesmanId}`}
          className="border-l-[3px] border-brand-500 bg-brand-50 px-2 py-1 text-sm text-brand-700"
        >
          {client.salesmanName}
        </Link>
        <Badge tone={client.active ? 'active' : 'inactive'}>{client.active ? 'Active' : 'Inactive'}</Badge>
        {mapsUrl && (
          <a className="text-sm text-brand-700 hover:underline" href={mapsUrl} target="_blank" rel="noreferrer">
            View on map
          </a>
        )}
        <span className="text-sm text-ink-500">
          Credit limit {client.creditLimitEnabled ? formatCurrency(client.creditLimit) : 'off'} · Default
          discount {formatPercent(client.defaultDiscountPercent)}
        </span>
      </div>
      <div className="mb-5 grid gap-3 md:grid-cols-4">
        <StatCard label="Total purchase" value={formatCurrency(client.totalPurchase)} accent="teal" />
        <StatCard label="Total credit" value={formatCurrency(client.totalCredit)} accent="warn" />
        <StatCard label="Total recovery" value={formatCurrency(client.totalRecovery)} accent="gold" />
        <StatCard
          label="Balance"
          value={formatCurrency(client.balance)}
          accent={Number(client.balance) > 0 ? 'danger' : 'success'}
          hint={Number(client.balance) > 0 ? 'Shop owes this' : 'Settled / advance'}
        />
      </div>
      <div className="mb-4 max-w-md">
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
      </div>
      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { id: 'transactions', label: 'Ledger (time-wise)' },
          { id: 'recoveries', label: 'Recoveries' },
          { id: 'returns', label: 'Returns' },
        ]}
      />
      <div className="mt-4">
        {tab === 'transactions' && (
          <>
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <div className="flex flex-wrap gap-1 rounded-md border border-ink-100 bg-white p-1">
                {[
                  { id: 'all', label: 'All' },
                  { id: 'sale', label: 'Sales' },
                  { id: 'recovery', label: 'Recoveries' },
                  { id: 'return', label: 'Returns' },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setLedgerKind(opt.id)}
                    className={`rounded px-2.5 py-1 text-sm ${
                      ledgerKind === opt.id
                        ? 'bg-brand-500 text-white'
                        : 'text-ink-700 hover:bg-brand-50'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              <p className="text-xs text-ink-500">
                Remaining balance (top): {formatCurrency(client.balance)}
              </p>
            </div>
            <Table
              rows={ledgerRows}
              empty="No sales or recoveries in this range."
              columns={[
                { key: 'date', header: 'Date', render: (r) => formatDate(r.date) },
                {
                  key: 'kind',
                  header: 'Type',
                  render: (r) => (
                    <Badge tone={r.kind === 'sale' ? 'credit' : 'cash'}>
                      {r.kind === 'sale' ? 'Sale' : 'Recovery'}
                    </Badge>
                  ),
                },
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
                            ? 'font-medium text-success'
                            : r.kind === 'return'
                              ? 'text-danger'
                              : undefined
                      }
                    >
                      {r.kind === 'recovery' || r.kind === 'return' ? '− ' : ''}
                      {formatCurrency(r.amount)}
                    </span>
                  ),
                },
                {
                  key: 'remaining',
                  header: 'Remaining',
                  render: (r) =>
                    r.remaining == null ? '—' : (
                      <span className={Number(r.remaining) > 0 ? 'text-danger' : 'text-success'}>
                        {formatCurrency(r.remaining)}
                      </span>
                    ),
                },
                {
                  key: 'payLabel',
                  header: 'Pay',
                  render: (r) => (
                    <Badge tone={r.payLabel === 'cash' || r.kind === 'recovery' ? 'cash' : 'credit'}>
                      {r.payLabel}
                    </Badge>
                  ),
                },
                {
                  key: 'status',
                  header: 'Status',
                  render: (r) => r.status || '—',
                },
              ]}
            />
          </>
        )}
        {tab === 'recoveries' && (
          <Table
            rows={filteredRec}
            empty="No recoveries in this range."
            columns={[
              { key: 'date', header: 'Date', render: (r) => formatDate(r.date) },
              { key: 'amount', header: 'Amount', render: (r) => formatCurrency(r.amount) },
              { key: 'paymentMode', header: 'Mode' },
              { key: 'notes', header: 'Notes', render: (r) => r.notes || r.rejectReason || '—' },
              { key: 'bankStatus', header: 'Status', render: (r) => r.bankStatus || '—' },
            ]}
          />
        )}
        {tab === 'returns' && (
          <Table
            rows={rets}
            empty="No returns."
            columns={[
              { key: 'date', header: 'Date', render: (r) => formatDate(r.date) },
              { key: 'itemName', header: 'Item' },
              { key: 'yardsReturned', header: 'Yards', render: (r) => formatYards(r.yardsReturned) },
              { key: 'status', header: 'Status' },
            ]}
          />
        )}
      </div>
      <Modal open={edit} onClose={() => setEdit(false)} title="Edit client" size="lg">
        <ClientForm
          initial={client}
          onCancel={() => setEdit(false)}
          onSubmit={async (data) => {
            const res = await dispatch(saveClient({ id, data }));
            if (res.error) return toast(res.error.message, 'danger');
            toast('Client updated', 'success');
            setEdit(false);
            reload();
          }}
        />
      </Modal>
      <Modal open={saleOpen} onClose={() => setSaleOpen(false)} title="New sale" size="lg">
        <SaleForm
          initial={{ clientId: id, salesmanId: client.salesmanId }}
          onCreated={() => {
            toast('Sale recorded', 'success');
            setSaleOpen(false);
            reload();
          }}
        />
      </Modal>
      <Modal open={recOpen} onClose={() => setRecOpen(false)} title="New recovery">
        <RecoveryForm
          initial={{ clientId: id, salesmanId: client.salesmanId }}
          onCreated={() => {
            toast('Recovery recorded', 'success');
            setRecOpen(false);
            reload();
          }}
        />
      </Modal>
      <Modal open={returnOpen} onClose={() => setReturnOpen(false)} title="Report a return" size="lg">
        <ReturnForm
          initial={{ clientId: id }}
          onCancel={() => setReturnOpen(false)}
          onCreated={() => {
            toast('Return submitted as pending', 'success');
            setReturnOpen(false);
            reload();
          }}
        />
      </Modal>
    </div>
  );
}
