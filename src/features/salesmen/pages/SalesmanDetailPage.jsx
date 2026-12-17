import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useSelector } from 'react-redux';
import {
  Badge,
  Button,
  DatePicker,
  Input,
  Modal,
  PageHeader,
  PrintButton,
  Select,
  Spinner,
  StatCard,
  Table,
  Tabs,
  Textarea,
} from '../../../components/ui';
import { useDateRangeFilter } from '../../../hooks/useDateRangeFilter';
import { useToast } from '../../../hooks/useToast';
import { formatCurrency, formatDate, formatYards, todayKey } from '../../../utils/formatters';
import {
  alignRemainingToCurrent,
  withRunningClientRemaining,
} from '../../../utils/ledgerRemaining';
import { getClientsBySalesman } from '../../clients/clientsService';
import { getCommissions } from '../../commissions/commissionService';
import { getSalesmanExpenses } from '../../expenses/expenseService';
import { getSalesmanInventory } from '../../inventory/stockIssueService';
import { getRecoveries } from '../../recoveries/recoveryService';
import { getReturns } from '../../returns/returnService';
import { getTransactions } from '../../transactions/transactionService';
import {
  clearSalesmanAdvance,
  getAdvancesBySalesman,
  recordSalesmanAdvance,
  reduceSalesmanAdvance,
} from '../advanceService';
import { getDepositsBySalesman, recordDeposit } from '../depositService';
import { getSalesmanById, updateSalesman, deactivateSalesman } from '../salesmenService';
import { SalesmanForm, SalesmanFormActions } from '../components/SalesmanForm';
import { SaleForm } from '../../transactions/components/SaleForm';
import { RecoveryForm } from '../../recoveries/components/RecoveryForm';
import { ReturnForm } from '../../returns/components/ReturnForm';

export function SalesmanDetailPage() {
  const { id } = useParams();
  const profile = useSelector((s) => s.auth.profile);
  const toast = useToast();
  const [man, setMan] = useState(null);
  const [tab, setTab] = useState('overview');
  const [edit, setEdit] = useState(false);
  const [depositOpen, setDepositOpen] = useState(false);
  const [advanceOpen, setAdvanceOpen] = useState(false);
  const [saleOpen, setSaleOpen] = useState(false);
  const [recOpen, setRecOpen] = useState(false);
  const [returnOpen, setReturnOpen] = useState(false);
  const [amount, setAmount] = useState('');
  const [advanceAmount, setAdvanceAmount] = useState('');
  const [advanceNotes, setAdvanceNotes] = useState('');
  const [mode, setMode] = useState('cash');
  const [date, setDate] = useState(todayKey());
  const [clients, setClients] = useState([]);
  const [bag, setBag] = useState([]);
  const [txns, setTxns] = useState([]);
  const [recs, setRecs] = useState([]);
  const [deps, setDeps] = useState([]);
  const [exps, setExps] = useState([]);
  const [comms, setComms] = useState([]);
  const [advances, setAdvances] = useState([]);
  const [rets, setRets] = useState([]);
  const [ledgerKind, setLedgerKind] = useState('all'); // all | sale | recovery | return
  const [advanceDir, setAdvanceDir] = useState('plus'); // plus | minus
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

  const balanceByClientId = useMemo(() => {
    const map = {};
    for (const c of clients) map[c.id] = Number(c.balance || 0);
    return map;
  }, [clients]);

  /** Sales + recoveries + returns — time-wise account match. */
  const ledgerRows = useMemo(() => {
    const sales = txns
      .filter((r) => inRange(r.date))
      .map((r) => {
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
          clientId: r.clientId,
          clientName: r.clientName,
          detail,
          amount: Number(r.netAmount || 0),
          paymentType: r.paymentType,
          payLabel: r.paymentType,
          status: r.bankStatus || r.status,
          raw: r,
        };
      });
    const recoveries = recs
      .filter((r) => inRange(r.date))
      .map((r) => ({
        id: `rec-${r.id}`,
        kind: 'recovery',
        date: r.date,
        clientId: r.clientId,
        clientName: r.clientName,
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
        raw: r,
      }));
    const returnRows = rets
      .filter((r) => inRange(r.date))
      .map((r) => ({
        id: `ret-${r.id}`,
        kind: 'return',
        date: r.date,
        clientId: r.clientId,
        clientName: r.clientName,
        detail: `${r.itemName} · ${formatYards(r.yardsReturned)} · ${r.status}`,
        amount: Number(r.refundAmount || 0),
        paymentType: 'return',
        payLabel: 'return',
        status: r.status,
        raw: r,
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

    const byClient = new Map();
    for (const r of rows) {
      const key = r.clientId || '_';
      if (!byClient.has(key)) byClient.set(key, []);
      byClient.get(key).push(r);
    }
    const remainingById = new Map();
    for (const [cid, list] of byClient) {
      const withRun = withRunningClientRemaining(list);
      const aligned = alignRemainingToCurrent(withRun, balanceByClientId[cid] ?? 0);
      for (const r of aligned) remainingById.set(r.id, r.remaining);
    }
    return rows.map((r) => ({ ...r, remaining: remainingById.get(r.id) ?? null }));
  }, [txns, recs, rets, inRange, ledgerKind, balanceByClientId]);

  async function reload() {
    const s = await getSalesmanById(id);
    setMan(s);
    const [c, b, t, r, d, e, cm, adv, rt] = await Promise.all([
      getClientsBySalesman(id),
      getSalesmanInventory(id),
      getTransactions({ salesmanId: id }),
      getRecoveries({ salesmanId: id }),
      getDepositsBySalesman(id),
      getSalesmanExpenses(id),
      getCommissions(id),
      getAdvancesBySalesman(id),
      getReturns({ salesmanId: id }),
    ]);
    setClients(c);
    setBag(b);
    setTxns(t);
    setRecs(r);
    setDeps(d);
    setExps(e);
    setComms(cm);
    setAdvances(adv);
    setRets(rt);
  }

  useEffect(() => {
    reload().catch((err) => toast(err.message, 'danger'));
  }, [id]);

  const bagTotal = useMemo(
    () => bag.reduce((sum, r) => sum + Number(r.valueAtCost || 0), 0),
    [bag],
  );

  if (!man) return <Spinner />;

  return (
    <div>
      <PageHeader
        title={man.name}
        subtitle={`${man.area || 'No area'} · ${man.route || 'No route'} · ${man.contact}`}
        actions={
          <>
            <PrintButton
              title={`Salesman — ${man.name}`}
              subtitle={`${man.area || ''} · cash ${formatCurrency(man.cashInHand)} · bank ${formatCurrency(man.bankInHand)}`}
              stats={[
                { label: 'Cash in hand', value: formatCurrency(man.cashInHand) },
                { label: 'Bank in hand', value: formatCurrency(man.bankInHand) },
                { label: 'Advance', value: formatCurrency(man.advanceBalance) },
                { label: 'Total sales', value: formatCurrency(man.totalSales) },
              ]}
              columns={[
                { header: 'Shop', value: (r) => r.shopName },
                { header: 'Serial', value: (r) => r.serialNumber },
                { header: 'Balance', value: (r) => formatCurrency(r.balance) },
              ]}
              rows={clients}
            />
            <Button variant="secondary" onClick={() => setEdit(true)}>
              Edit
            </Button>
            <Button variant="secondary" onClick={() => setAdvanceOpen(true)}>
              Advance
            </Button>
            <Button variant="secondary" onClick={() => setDepositOpen(true)}>
              Deposit
            </Button>
            <Link to={`/stock-issues?salesmanId=${id}`}>
              <Button variant="secondary">Issue stock</Button>
            </Link>
            <Button variant="secondary" onClick={() => setReturnOpen(true)}>
              Return
            </Button>
            <Button onClick={() => setSaleOpen(true)}>New sale</Button>
          </>
        }
      />
      <div className="mb-4">
        <Badge tone={man.active ? 'active' : 'inactive'}>{man.active ? 'Active' : 'Inactive'}</Badge>
        <Button
          size="sm"
          variant="ghost"
          className="ml-2"
          onClick={async () => {
            await deactivateSalesman(id, !man.active);
            toast(man.active ? 'Deactivated' : 'Reactivated', 'success');
            reload();
          }}
        >
          {man.active ? 'Deactivate' : 'Reactivate'}
        </Button>
      </div>
      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { id: 'overview', label: 'Overview' },
          { id: 'clients', label: 'Clients' },
          { id: 'inventory', label: 'Inventory' },
          { id: 'transactions', label: 'Transactions' },
          { id: 'recoveries', label: 'Recoveries' },
          { id: 'returns', label: 'Returns' },
          { id: 'deposits', label: 'Deposits' },
          { id: 'advances', label: 'Advances' },
          { id: 'expenses', label: 'Expenses' },
          { id: 'commission', label: 'Commission' },
        ]}
      />
      <div className="mt-4">
        {tab === 'overview' && (
          <div className="grid gap-3 md:grid-cols-3">
            <StatCard label="Cash in hand" value={formatCurrency(man.cashInHand)} accent="gold" />
            <StatCard label="Bank in hand" value={formatCurrency(man.bankInHand)} accent="teal" hint="Pending office confirm" />
            <StatCard label="Advance balance" value={formatCurrency(man.advanceBalance)} accent="warn" />
            <StatCard label="Total sales" value={formatCurrency(man.totalSales)} accent="brand" />
            <StatCard label="Total recovery" value={formatCurrency(man.totalRecovery)} accent="success" />
            <StatCard label="Inventory value" value={formatCurrency(man.inventoryValue)} accent="default" />
            <StatCard
              label="Commission earned"
              value={formatCurrency(man.totalCommissionEarned)}
              accent="success"
            />
            <StatCard
              label="Commission paid"
              value={formatCurrency(man.totalCommissionPaid)}
              accent="default"
            />
          </div>
        )}
        {tab === 'clients' && (
          <Table
            rows={clients}
            empty="No shops linked."
            columns={[
              {
                key: 'shopName',
                header: 'Shop',
                render: (r) => (
                  <Link className="text-brand-700 hover:underline" to={`/clients/${r.id}`}>
                    {r.shopName}
                  </Link>
                ),
              },
              { key: 'serialNumber', header: 'Serial' },
              { key: 'city', header: 'City' },
              {
                key: 'balance',
                header: 'Balance',
                render: (r) => (
                  <span className={Number(r.balance) > 0 ? 'text-danger' : 'text-success'}>
                    {formatCurrency(r.balance)}
                  </span>
                ),
              },
            ]}
          />
        )}
        {tab === 'inventory' && (
          <>
            <p className="mb-2 text-sm text-ink-500">
              Running total {formatCurrency(bagTotal)} (profile says {formatCurrency(man.inventoryValue)})
            </p>
            <Table
              rows={bag}
              empty="No stock issued yet."
              columns={[
                { key: 'itemName', header: 'Item' },
                { key: 'yards', header: 'Yards', render: (r) => formatYards(r.yards) },
                { key: 'valueAtCost', header: 'Value at cost', render: (r) => formatCurrency(r.valueAtCost) },
              ]}
            />
          </>
        )}
        {(tab === 'transactions' || tab === 'recoveries') && (
          <div className="mb-3 max-w-md">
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
        )}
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
              <Button size="sm" variant="secondary" onClick={() => setRecOpen(true)}>
                New recovery
              </Button>
              <p className="w-full text-xs text-ink-500 sm:w-auto sm:ml-auto">
                Remaining = shop udhar after that row (running)
              </p>
            </div>
            <Table
              rows={ledgerRows}
              empty="No sales or recoveries in range."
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
                { key: 'detail', header: 'Detail' },
                {
                  key: 'amount',
                  header: 'Amount',
                  render: (r) => (
                    <span className={r.kind === 'recovery' ? 'font-medium text-success' : undefined}>
                      {r.kind === 'recovery' ? '− ' : ''}
                      {formatCurrency(r.amount)}
                    </span>
                  ),
                },
                {
                  key: 'payLabel',
                  header: 'Pay',
                  render: (r) =>
                    r.kind === 'sale' ? (
                      <Badge tone={r.payLabel === 'cash' ? 'cash' : 'credit'}>{r.payLabel}</Badge>
                    ) : (
                      <Badge tone="cash">{r.payLabel}</Badge>
                    ),
                },
                {
                  key: 'remaining',
                  header: 'Remaining',
                  render: (r) =>
                    r.remaining == null ? (
                      '—'
                    ) : (
                      <span className={Number(r.remaining) > 0 ? 'font-medium text-danger' : 'text-success'}>
                        {formatCurrency(r.remaining)}
                      </span>
                    ),
                },
              ]}
            />
          </>
        )}
        {tab === 'recoveries' && (
          <>
            <Button className="mb-3" size="sm" onClick={() => setRecOpen(true)}>
              New recovery
            </Button>
            <Table
              rows={recs.filter((r) => inRange(r.date))}
              empty="No recoveries in range."
              columns={[
                { key: 'date', header: 'Date', render: (r) => formatDate(r.date) },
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
                { key: 'amount', header: 'Amount', render: (r) => formatCurrency(r.amount) },
                { key: 'paymentMode', header: 'Mode' },
                {
                  key: 'bankStatus',
                  header: 'Bank status',
                  render: (r) => r.bankStatus || '—',
                },
                {
                  key: 'remaining',
                  header: 'Remaining',
                  render: (r) => {
                    const bal = balanceByClientId[r.clientId];
                    if (bal == null) return '—';
                    return (
                      <span className={bal > 0 ? 'font-medium text-danger' : 'text-success'}>
                        {formatCurrency(bal)}
                      </span>
                    );
                  },
                },
              ]}
            />
          </>
        )}
        {tab === 'returns' && (
          <>
            <Button className="mb-3" size="sm" onClick={() => setReturnOpen(true)}>
              Report return
            </Button>
            <Table
              rows={rets}
              empty="No returns."
              columns={[
                { key: 'date', header: 'Date', render: (r) => formatDate(r.date) },
                { key: 'clientName', header: 'Client' },
                { key: 'itemName', header: 'Item' },
                { key: 'yardsReturned', header: 'Yards', render: (r) => formatYards(r.yardsReturned) },
                { key: 'status', header: 'Status' },
              ]}
            />
          </>
        )}
        {tab === 'deposits' && (
          <Table
            rows={deps}
            empty="No deposits yet."
            columns={[
              { key: 'date', header: 'Date', render: (r) => formatDate(r.date) },
              { key: 'amount', header: 'Amount', render: (r) => formatCurrency(r.amount) },
              { key: 'mode', header: 'Mode' },
            ]}
          />
        )}
        {tab === 'advances' && (
          <>
            <div className="mb-3 flex flex-wrap gap-2">
              <Button
                size="sm"
                onClick={() => {
                  setAdvanceDir('plus');
                  setAdvanceOpen(true);
                }}
              >
                Advance +
              </Button>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  setAdvanceDir('minus');
                  setAdvanceOpen(true);
                }}
              >
                Advance −
              </Button>
              {Number(man.advanceBalance) > 0 && (
                <Button
                  size="sm"
                  variant="danger"
                  onClick={async () => {
                    try {
                      await clearSalesmanAdvance(id, 'Cleared from salesman detail', profile?.email);
                      toast('Advance cleared to zero', 'success');
                      reload();
                    } catch (err) {
                      toast(err.message, 'danger');
                    }
                  }}
                >
                  Clear advance (set 0)
                </Button>
              )}
            </div>
            <p className="mb-2 text-sm text-ink-500">
              Net advance: {formatCurrency(man.advanceBalance)} (plus/minus entries below; auto-adjusts on commission)
            </p>
            <Table
              rows={advances}
              empty="No advances yet."
              columns={[
                { key: 'date', header: 'Date', render: (r) => formatDate(r.date) },
                { key: 'type', header: 'Type' },
                { key: 'amount', header: 'Amount', render: (r) => formatCurrency(r.amount) },
                { key: 'notes', header: 'Notes', render: (r) => r.notes || '—' },
              ]}
            />
          </>
        )}
        {tab === 'expenses' && (
          <Table
            rows={exps}
            empty="No salesman expenses."
            columns={[
              { key: 'date', header: 'Date', render: (r) => formatDate(r.date) },
              { key: 'category', header: 'Category' },
              { key: 'amount', header: 'Amount', render: (r) => formatCurrency(r.amount) },
            ]}
          />
        )}
        {tab === 'commission' && (
          <Table
            rows={comms}
            empty="No commission runs yet."
            columns={[
              {
                key: 'period',
                header: 'Period',
                render: (r) => `${formatDate(r.periodStart)} – ${formatDate(r.periodEnd)}`,
              },
              { key: 'earnedAmount', header: 'Earned', render: (r) => formatCurrency(r.earnedAmount) },
              { key: 'paidAmount', header: 'Paid', render: (r) => formatCurrency(r.paidAmount) },
              {
                key: 'remainingBalance',
                header: 'Remaining',
                render: (r) => formatCurrency(r.remainingBalance),
              },
            ]}
          />
        )}
      </div>

      <Modal
        open={edit}
        onClose={() => setEdit(false)}
        title="Edit salesman"
        footer={
          <SalesmanFormActions
            formId="edit-salesman-form"
            onCancel={() => setEdit(false)}
          />
        }
      >
        <SalesmanForm
          formId="edit-salesman-form"
          hideActions
          initial={man}
          onCancel={() => setEdit(false)}
          onSubmit={async (data) => {
            await updateSalesman(id, data);
            toast('Saved', 'success');
            setEdit(false);
            reload();
          }}
        />
      </Modal>
      <Modal open={depositOpen} onClose={() => setDepositOpen(false)} title="Deposit to office">
        <div className="space-y-3">
          <p className="text-sm text-ink-500">
            Cash in hand {formatCurrency(man.cashInHand)} · Bank in hand {formatCurrency(man.bankInHand)}
          </p>
          <Select label="From / mode" value={mode} onChange={(e) => setMode(e.target.value)}>
            <option value="cash">Cash in hand → office cash</option>
            <option value="bank">Bank in hand → office bank (confirm)</option>
          </Select>
          <Input
            label="Amount"
            type="number"
            hint={`Max ${formatCurrency(mode === 'bank' ? man.bankInHand : man.cashInHand)}`}
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
          <Input label="Date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          <Button
            className="w-full"
            onClick={async () => {
              try {
                await recordDeposit({ salesmanId: id, amount, mode, date }, profile?.email);
                toast('Deposit recorded', 'success');
                setDepositOpen(false);
                setAmount('');
                reload();
              } catch (err) {
                toast(err.message, 'danger');
              }
            }}
          >
            Record deposit
          </Button>
        </div>
      </Modal>
      <Modal
        open={advanceOpen}
        onClose={() => setAdvanceOpen(false)}
        title={advanceDir === 'minus' ? 'Reduce advance (−)' : 'Give advance (+)'}
      >
        <div className="space-y-3">
          <p className="text-sm text-ink-500">
            Current net advance {formatCurrency(man.advanceBalance)}
            {advanceDir === 'minus' ? ' — enter amount to subtract.' : ' — enter amount given to salesman.'}
          </p>
          <Input
            label="Amount"
            type="number"
            value={advanceAmount}
            onChange={(e) => setAdvanceAmount(e.target.value)}
          />
          <Textarea
            label="Notes"
            value={advanceNotes}
            onChange={(e) => setAdvanceNotes(e.target.value)}
          />
          <Input label="Date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          <Button
            className="w-full"
            onClick={async () => {
              try {
                if (advanceDir === 'minus') {
                  await reduceSalesmanAdvance(
                    { salesmanId: id, amount: advanceAmount, date, notes: advanceNotes },
                    profile?.email,
                  );
                  toast('Advance reduced', 'success');
                } else {
                  await recordSalesmanAdvance(
                    { salesmanId: id, amount: advanceAmount, date, notes: advanceNotes },
                    profile?.email,
                  );
                  toast('Advance recorded', 'success');
                }
                setAdvanceOpen(false);
                setAdvanceAmount('');
                setAdvanceNotes('');
                reload();
              } catch (err) {
                toast(err.message, 'danger');
              }
            }}
          >
            {advanceDir === 'minus' ? 'Save reduction' : 'Save advance'}
          </Button>
        </div>
      </Modal>
      <Modal open={saleOpen} onClose={() => setSaleOpen(false)} title="New sale" size="lg">
        <SaleForm
          initial={{ salesmanId: id }}
          onCreated={() => {
            toast('Sale recorded', 'success');
            setSaleOpen(false);
            reload();
          }}
        />
      </Modal>
      <Modal open={recOpen} onClose={() => setRecOpen(false)} title="New recovery">
        <RecoveryForm
          initial={{ salesmanId: id }}
          onCreated={() => {
            toast('Recovery recorded', 'success');
            setRecOpen(false);
            reload();
          }}
        />
      </Modal>
      <Modal open={returnOpen} onClose={() => setReturnOpen(false)} title="Report a return" size="lg">
        <ReturnForm
          initial={{ salesmanId: id }}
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
