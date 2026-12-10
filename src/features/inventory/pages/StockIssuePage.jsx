import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useSelector } from 'react-redux';
import {
  Button,
  Card,
  Input,
  PageHeader,
  SearchableSelect,
  Select,
  Spinner,
  Table,
  Tabs,
  Textarea,
} from '../../../components/ui';
import { formatCurrency, formatDate, formatYards } from '../../../utils/formatters';
import { useToast } from '../../../hooks/useToast';
import { getInventory } from '../inventoryService';
import { getSalesmanInventory, getStockIssues, issueStock } from '../stockIssueService';
import { takeStockFromSalesmanToOffice } from '../../returns/returnService';
import { getSalesmen } from '../../salesmen/salesmenService';
import { collection, getDocs } from 'firebase/firestore';
import { requireDb } from '../../../config/firebase';
import { docsToEntities } from '../../../utils/firestore';

export function StockIssuePage() {
  const [searchParams] = useSearchParams();
  const profile = useSelector((s) => s.auth.profile);
  const toast = useToast();
  const [tab, setTab] = useState('issue');
  const [salesmen, setSalesmen] = useState([]);
  const [items, setItems] = useState([]);
  const [issues, setIssues] = useState([]);
  const [takebacks, setTakebacks] = useState([]);
  const [bag, setBag] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    salesmanId: searchParams.get('salesmanId') || '',
    itemId: '',
    yards: '',
    notes: '',
  });
  const [takeForm, setTakeForm] = useState({
    salesmanId: searchParams.get('salesmanId') || '',
    itemId: '',
    yards: '',
    notes: '',
  });
  const [filterSalesman, setFilterSalesman] = useState('');
  const [filterItem, setFilterItem] = useState('');

  async function reload() {
    setLoading(true);
    let tb = [];
    try {
      tb = docsToEntities(await getDocs(collection(requireDb(), 'stockTakebacks')));
    } catch {
      tb = [];
    }
    const [s, i, h] = await Promise.all([
      getSalesmen({ activeOnly: true }),
      getInventory(),
      getStockIssues(),
    ]);
    setSalesmen(s);
    setItems(i);
    setIssues(h.sort((a, b) => String(b.date?.seconds || b.date).localeCompare(String(a.date?.seconds || a.date))));
    setTakebacks(tb.sort((a, b) => String(b.date || '').localeCompare(String(a.date || ''))));
    setLoading(false);
  }

  useEffect(() => {
    reload().catch((err) => toast(err.message, 'danger'));
  }, []);

  useEffect(() => {
    if (!takeForm.salesmanId) {
      setBag([]);
      return;
    }
    getSalesmanInventory(takeForm.salesmanId)
      .then(setBag)
      .catch(() => setBag([]));
  }, [takeForm.salesmanId]);

  const selectedItem = items.find((i) => i.id === form.itemId);
  const available = Number(selectedItem?.stockYards || 0);
  const over = Number(form.yards) > available;

  const bagRow = bag.find((b) => b.itemId === takeForm.itemId);
  const bagAvail = Number(bagRow?.yards || 0);
  const takeOver = Number(takeForm.yards) > bagAvail;

  const filteredIssues = useMemo(
    () =>
      issues.filter((row) => {
        if (filterSalesman && row.salesmanId !== filterSalesman) return false;
        if (filterItem && row.itemId !== filterItem) return false;
        return true;
      }),
    [issues, filterSalesman, filterItem],
  );

  const filteredTakebacks = useMemo(
    () =>
      takebacks.filter((row) => {
        if (filterSalesman && row.salesmanId !== filterSalesman) return false;
        if (filterItem && row.itemId !== filterItem) return false;
        return true;
      }),
    [takebacks, filterSalesman, filterItem],
  );

  return (
    <div>
      <PageHeader
        title="Stock move"
        subtitle="Office → salesman (issue), or salesman → office (take back after client returns)."
      />
      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { id: 'issue', label: 'Issue to salesman' },
          { id: 'takeback', label: 'Take from salesman → office' },
        ]}
      />
      <div className="mt-4 grid gap-5 lg:grid-cols-5">
        <Card className="lg:col-span-2" title={tab === 'issue' ? 'New issue' : 'Take back to office'}>
          {tab === 'issue' ? (
            <div className="space-y-3">
              <SearchableSelect
                label="Salesman"
                required
                value={form.salesmanId}
                onChange={(id) => setForm({ ...form, salesmanId: id })}
                options={salesmen.map((s) => ({ value: s.id, label: s.name }))}
              />
              <SearchableSelect
                label="Item"
                required
                value={form.itemId}
                onChange={(id) => setForm({ ...form, itemId: id })}
                options={items.map((i) => ({
                  value: i.id,
                  label: `${i.itemName} · ${formatYards(i.stockYards)}`,
                }))}
              />
              <Input
                label="Yards"
                type="number"
                min="0"
                step="0.01"
                value={form.yards}
                error={over ? `Only ${formatYards(available)} available` : ''}
                hint={selectedItem ? `Office available: ${formatYards(available)}` : ''}
                onChange={(e) => setForm({ ...form, yards: e.target.value })}
              />
              <Textarea
                label="Notes"
                value={form.notes}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
              />
              <Button
                className="w-full"
                disabled={over || !form.salesmanId || !form.itemId || !form.yards}
                loading={saving}
                onClick={async () => {
                  setSaving(true);
                  try {
                    await issueStock({ ...form, issuedBy: profile?.email });
                    toast('Stock issued to salesman', 'success');
                    setForm({ ...form, yards: '', notes: '' });
                    await reload();
                  } catch (err) {
                    toast(err.message, 'danger');
                  } finally {
                    setSaving(false);
                  }
                }}
              >
                Issue stock
              </Button>
            </div>
          ) : (
            <div className="space-y-3">
              <SearchableSelect
                label="Salesman"
                required
                value={takeForm.salesmanId}
                onChange={(id) => setTakeForm({ ...takeForm, salesmanId: id, itemId: '' })}
                options={salesmen.map((s) => ({ value: s.id, label: s.name }))}
              />
              <SearchableSelect
                label="Item (from salesman bag)"
                required
                value={takeForm.itemId}
                onChange={(id) => setTakeForm({ ...takeForm, itemId: id })}
                options={bag
                  .filter((b) => Number(b.yards) > 0)
                  .map((b) => ({
                    value: b.itemId,
                    label: `${b.itemName} · ${formatYards(b.yards)}`,
                  }))}
                placeholder={takeForm.salesmanId ? 'Select stock' : 'Pick salesman first'}
              />
              <Input
                label="Yards"
                type="number"
                min="0"
                step="0.01"
                value={takeForm.yards}
                error={takeOver ? `Only ${formatYards(bagAvail)} on salesman` : ''}
                hint={bagRow ? `Salesman has ${formatYards(bagAvail)}` : ''}
                onChange={(e) => setTakeForm({ ...takeForm, yards: e.target.value })}
              />
              <Textarea
                label="Notes"
                value={takeForm.notes}
                onChange={(e) => setTakeForm({ ...takeForm, notes: e.target.value })}
              />
              <Button
                className="w-full"
                disabled={takeOver || !takeForm.salesmanId || !takeForm.itemId || !takeForm.yards}
                loading={saving}
                onClick={async () => {
                  setSaving(true);
                  try {
                    await takeStockFromSalesmanToOffice({
                      ...takeForm,
                      takenBy: profile?.email,
                    });
                    toast('Stock taken back to office inventory', 'success');
                    setTakeForm({ ...takeForm, yards: '', notes: '' });
                    await reload();
                    if (takeForm.salesmanId) {
                      setBag(await getSalesmanInventory(takeForm.salesmanId));
                    }
                  } catch (err) {
                    toast(err.message, 'danger');
                  } finally {
                    setSaving(false);
                  }
                }}
              >
                Take to office
              </Button>
            </div>
          )}
        </Card>
        <div className="lg:col-span-3">
          <div className="mb-3 grid gap-3 md:grid-cols-2">
            <Select
              value={filterSalesman}
              onChange={(e) => setFilterSalesman(e.target.value)}
              placeholder="All salesmen"
            >
              {salesmen.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </Select>
            <Select value={filterItem} onChange={(e) => setFilterItem(e.target.value)} placeholder="All items">
              {items.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.itemName}
                </option>
              ))}
            </Select>
          </div>
          {loading ? (
            <Spinner />
          ) : tab === 'issue' ? (
            <Table
              rows={filteredIssues}
              empty="No stock issues yet."
              columns={[
                { key: 'date', header: 'Date', render: (r) => formatDate(r.date) },
                { key: 'salesmanName', header: 'Salesman' },
                { key: 'itemName', header: 'Item' },
                { key: 'yards', header: 'Yards', render: (r) => formatYards(r.yards) },
                { key: 'valueAtCost', header: 'Value', render: (r) => formatCurrency(r.valueAtCost) },
              ]}
            />
          ) : (
            <Table
              rows={filteredTakebacks}
              empty="No take-backs yet."
              columns={[
                { key: 'date', header: 'Date', render: (r) => formatDate(r.date) },
                { key: 'salesmanName', header: 'Salesman' },
                { key: 'itemName', header: 'Item' },
                { key: 'yards', header: 'Yards', render: (r) => formatYards(r.yards) },
                { key: 'valueAtCost', header: 'Value', render: (r) => formatCurrency(r.valueAtCost) },
                { key: 'notes', header: 'Notes', render: (r) => r.notes || '—' },
              ]}
            />
          )}
        </div>
      </div>
    </div>
  );
}
