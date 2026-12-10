import { useEffect, useMemo, useState } from 'react';
import { useSelector } from 'react-redux';
import {
  Button,
  DatePicker,
  Input,
  Modal,
  PageHeader,
  PrintButton,
  SearchableSelect,
  Select,
  Spinner,
  StatCard,
  Table,
  Tabs,
  Textarea,
} from '../../../components/ui';
import { useDateRangeFilter } from '../../../hooks/useDateRangeFilter';
import { useToast } from '../../../hooks/useToast';
import { formatCurrency, formatDate, todayKey } from '../../../utils/formatters';
import { getSalesmen } from '../../salesmen/salesmenService';
import {
  addExpenseCategory,
  getExpenseCategories,
  saveExpenseCategories,
} from '../expenseCategoryService';
import { addOfficeExpense, addSalesmanExpense, getOfficeExpenses, getSalesmanExpenses } from '../expenseService';

export function ExpensesListPage() {
  const profile = useSelector((s) => s.auth.profile);
  const toast = useToast();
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
  const [tab, setTab] = useState('office');
  const [office, setOffice] = useState([]);
  const [salesmanRows, setSalesmanRows] = useState([]);
  const [salesmen, setSalesmen] = useState([]);
  const [categories, setCategories] = useState([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [catsOpen, setCatsOpen] = useState(false);
  const [category, setCategory] = useState('');
  const [newCat, setNewCat] = useState('');
  const [editCats, setEditCats] = useState([]);
  const [amount, setAmount] = useState('');
  const [source, setSource] = useState('cash');
  const [notes, setNotes] = useState('');
  const [date, setDate] = useState(todayKey());
  const [salesmanId, setSalesmanId] = useState('');
  const [filterCategory, setFilterCategory] = useState('');
  const [filterSource, setFilterSource] = useState('');
  const [filterSalesman, setFilterSalesman] = useState('');
  const [saving, setSaving] = useState(false);

  const selectedSalesman = salesmen.find((s) => s.id === salesmanId);

  async function reload() {
    setLoading(true);
    const [o, s, men, cats] = await Promise.all([
      getOfficeExpenses(),
      getSalesmanExpenses(),
      getSalesmen({ activeOnly: true }),
      getExpenseCategories(),
    ]);
    setOffice(o);
    setSalesmanRows(s);
    setSalesmen(men);
    setCategories(cats);
    setLoading(false);
  }

  useEffect(() => {
    reload().catch((e) => toast(e.message, 'danger'));
  }, []);

  const officeFiltered = useMemo(
    () =>
      office.filter(
        (r) =>
          inRange(r.date) &&
          (!filterCategory || r.category === filterCategory) &&
          (!filterSource || r.source === filterSource),
      ),
    [office, inRange, filterCategory, filterSource],
  );
  const salesmanFiltered = useMemo(
    () =>
      salesmanRows.filter(
        (r) =>
          inRange(r.date) &&
          (!filterCategory || r.category === filterCategory) &&
          (!filterSalesman || r.salesmanId === filterSalesman),
      ),
    [salesmanRows, inRange, filterCategory, filterSalesman],
  );

  const allInRange = useMemo(() => {
    const officeRows = office
      .filter((r) => inRange(r.date))
      .map((r) => ({ ...r, scope: 'office' }));
    const salesman = salesmanRows
      .filter((r) => inRange(r.date))
      .map((r) => ({ ...r, scope: 'salesman' }));
    return [...officeRows, ...salesman];
  }, [office, salesmanRows, inRange]);

  const byCategory = useMemo(() => {
    const map = {};
    for (const r of allInRange) {
      if (filterCategory && r.category !== filterCategory) continue;
      const key = r.category || 'Uncategorized';
      if (!map[key]) map[key] = { category: key, amount: 0, count: 0, office: 0, salesman: 0 };
      map[key].amount += Number(r.amount || 0);
      map[key].count += 1;
      if (r.scope === 'office') map[key].office += Number(r.amount || 0);
      else map[key].salesman += Number(r.amount || 0);
    }
    return Object.values(map).sort((a, b) => b.amount - a.amount);
  }, [allInRange, filterCategory]);

  const totalInView = useMemo(() => {
    if (tab === 'byCategory') return byCategory.reduce((s, r) => s + r.amount, 0);
    const rows = tab === 'office' ? officeFiltered : salesmanFiltered;
    return rows.reduce((s, r) => s + Number(r.amount || 0), 0);
  }, [tab, byCategory, officeFiltered, salesmanFiltered]);

  const filterOptions = useMemo(() => {
    const used = [...office, ...salesmanRows].map((r) => r.category).filter(Boolean);
    return [...new Set([...categories, ...used])].sort((a, b) => a.localeCompare(b));
  }, [categories, office, salesmanRows]);

  return (
    <div>
      <PageHeader
        title="Expenses"
        subtitle="Office / salesman money, editable categories, and category-wise totals for any period."
        actions={
          <>
            <PrintButton
              title="Expenses"
              subtitle={`${fromStart ? 'From start' : formatDate(start)} → ${formatDate(end)} · Total ${formatCurrency(totalInView)}`}
              rows={
                tab === 'byCategory'
                  ? byCategory
                  : tab === 'office'
                    ? officeFiltered
                    : salesmanFiltered
              }
              columns={
                tab === 'byCategory'
                  ? [
                      { header: 'Category', value: (r) => r.category },
                      { header: 'Count', value: (r) => r.count },
                      { header: 'Office', value: (r) => formatCurrency(r.office) },
                      { header: 'Salesman', value: (r) => formatCurrency(r.salesman) },
                      { header: 'Total', value: (r) => formatCurrency(r.amount) },
                    ]
                  : [
                      { header: 'Date', value: (r) => formatDate(r.date) },
                      { header: 'Category', value: (r) => r.category },
                      ...(tab === 'salesman'
                        ? [{ header: 'Salesman', value: (r) => r.salesmanName }]
                        : [{ header: 'Source', value: (r) => r.source }]),
                      { header: 'Amount', value: (r) => formatCurrency(r.amount) },
                      { header: 'Notes', value: (r) => r.notes || '—' },
                    ]
              }
            />
            <Button variant="secondary" onClick={() => { setEditCats([...categories]); setCatsOpen(true); }}>
              Edit categories
            </Button>
            <Button onClick={() => setOpen(true)}>Add expense</Button>
          </>
        }
      />
      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { id: 'office', label: 'Office' },
          { id: 'salesman', label: 'Salesman' },
          { id: 'byCategory', label: 'By category' },
        ]}
      />
      <div className="my-4 grid gap-3 md:grid-cols-4">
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
        <Select
          value={filterCategory}
          onChange={(e) => setFilterCategory(e.target.value)}
          placeholder="All categories"
        >
          {filterOptions.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </Select>
        {tab === 'office' && (
          <Select value={filterSource} onChange={(e) => setFilterSource(e.target.value)} placeholder="All sources">
            <option value="cash">Cash</option>
            <option value="bank">Bank</option>
          </Select>
        )}
        {tab === 'salesman' && (
          <Select value={filterSalesman} onChange={(e) => setFilterSalesman(e.target.value)} placeholder="All salesmen">
            {salesmen.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
        )}
      </div>

      <div className="mb-4 max-w-xs">
        <StatCard
          label={filterCategory ? `${filterCategory} (period)` : 'Total in period'}
          value={formatCurrency(totalInView)}
          accent="warn"
        />
      </div>

      {loading ? (
        <Spinner />
      ) : tab === 'byCategory' ? (
        <Table
          rows={byCategory}
          empty="No expenses in this period."
          columns={[
            { key: 'category', header: 'Category' },
            { key: 'count', header: 'Entries' },
            { key: 'office', header: 'Office', render: (r) => formatCurrency(r.office) },
            { key: 'salesman', header: 'Salesman', render: (r) => formatCurrency(r.salesman) },
            {
              key: 'amount',
              header: 'Total',
              render: (r) => <span className="font-medium">{formatCurrency(r.amount)}</span>,
            },
          ]}
        />
      ) : tab === 'office' ? (
        <Table
          rows={officeFiltered}
          empty="No office expenses."
          columns={[
            { key: 'date', header: 'Date', render: (r) => formatDate(r.date) },
            { key: 'category', header: 'Category' },
            { key: 'amount', header: 'Amount', render: (r) => formatCurrency(r.amount) },
            { key: 'source', header: 'Source' },
            { key: 'notes', header: 'Notes', render: (r) => r.notes || '—' },
          ]}
        />
      ) : (
        <Table
          rows={salesmanFiltered}
          empty="No salesman expenses."
          columns={[
            { key: 'date', header: 'Date', render: (r) => formatDate(r.date) },
            { key: 'salesmanName', header: 'Salesman' },
            { key: 'category', header: 'Category' },
            { key: 'amount', header: 'Amount', render: (r) => formatCurrency(r.amount) },
            { key: 'paidFrom', header: 'From', render: (r) => r.paidFrom || '—' },
            { key: 'notes', header: 'Notes', render: (r) => r.notes || '—' },
          ]}
        />
      )}

      <Modal open={open} onClose={() => setOpen(false)} title={`Add ${tab === 'salesman' ? 'salesman' : 'office'} expense`}>
        <div className="space-y-3">
          <Select
            label="Category"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            hint="Manage list via Edit categories"
          >
            <option value="">Select…</option>
            {categories.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </Select>
          <div className="flex gap-2">
            <Input
              label="Or type new category"
              value={newCat}
              onChange={(e) => setNewCat(e.target.value)}
            />
            <Button
              variant="secondary"
              className="mt-6"
              onClick={async () => {
                try {
                  const next = await addExpenseCategory(newCat, profile?.email);
                  setCategories(next);
                  setCategory(newCat.trim());
                  setNewCat('');
                  toast('Category added', 'success');
                } catch (err) {
                  toast(err.message, 'danger');
                }
              }}
            >
              Add
            </Button>
          </div>
          {tab === 'salesman' && (
            <>
              <SearchableSelect
                label="Salesman"
                required
                value={salesmanId}
                onChange={setSalesmanId}
                options={salesmen.map((s) => ({
                  value: s.id,
                  label: `${s.name} · cash ${formatCurrency(s.cashInHand)} · bank ${formatCurrency(s.bankInHand)}`,
                }))}
              />
              {selectedSalesman && (
                <p className="text-xs text-ink-500">
                  Available — cash {formatCurrency(selectedSalesman.cashInHand)} · bank{' '}
                  {formatCurrency(selectedSalesman.bankInHand)}
                </p>
              )}
            </>
          )}
          <Input
            label="Amount"
            type="number"
            min="0"
            step="0.01"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
          <Select
            label={tab === 'salesman' ? 'From salesman' : 'From office'}
            value={source}
            onChange={(e) => setSource(e.target.value)}
          >
            <option value="cash">Cash</option>
            <option value="bank">Bank</option>
          </Select>
          <Input label="Date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          <Textarea label="Notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button
              loading={saving}
              onClick={async () => {
                const cat = (category || newCat).trim();
                if (!cat || !amount) return toast('Category and amount required', 'danger');
                if (tab === 'salesman' && !salesmanId) return toast('Select a salesman', 'danger');
                setSaving(true);
                try {
                  if (newCat.trim() && !categories.includes(newCat.trim())) {
                    await addExpenseCategory(newCat, profile?.email);
                  }
                  if (tab === 'salesman') {
                    await addSalesmanExpense(
                      { salesmanId, category: cat, amount, date, notes, paidFrom: source },
                      profile?.email,
                    );
                  } else {
                    await addOfficeExpense(
                      { category: cat, amount, source, date, notes },
                      profile?.email,
                    );
                  }
                  toast('Expense added', 'success');
                  setOpen(false);
                  setCategory('');
                  setNewCat('');
                  setAmount('');
                  setNotes('');
                  reload();
                } catch (err) {
                  toast(err.message, 'danger');
                } finally {
                  setSaving(false);
                }
              }}
            >
              Save
            </Button>
          </div>
        </div>
      </Modal>

      <Modal open={catsOpen} onClose={() => setCatsOpen(false)} title="Edit expense categories">
        <div className="space-y-3">
          <p className="text-sm text-ink-500">Add, rename, or remove. Used when recording expenses.</p>
          {editCats.map((c, i) => (
            <div key={i} className="flex gap-2">
              <Input
                value={c}
                onChange={(e) => {
                  const next = [...editCats];
                  next[i] = e.target.value;
                  setEditCats(next);
                }}
              />
              <Button
                variant="ghost"
                onClick={() => setEditCats(editCats.filter((_, idx) => idx !== i))}
              >
                Remove
              </Button>
            </div>
          ))}
          <Button variant="secondary" onClick={() => setEditCats([...editCats, ''])}>
            + Add row
          </Button>
          <Button
            className="w-full"
            onClick={async () => {
              try {
                const next = await saveExpenseCategories(editCats, profile?.email);
                setCategories(next);
                setCatsOpen(false);
                toast('Categories saved', 'success');
              } catch (err) {
                toast(err.message, 'danger');
              }
            }}
          >
            Save categories
          </Button>
        </div>
      </Modal>
    </div>
  );
}
