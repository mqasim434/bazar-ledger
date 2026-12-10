import { useEffect, useMemo, useState } from 'react';
import { useSelector } from 'react-redux';
import {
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
  Textarea,
} from '../../../components/ui';
import { useDateRangeFilter } from '../../../hooks/useDateRangeFilter';
import { useToast } from '../../../hooks/useToast';
import { formatCurrency, formatDate, todayKey } from '../../../utils/formatters';
import { addSalary, getSalaries } from '../salaryService';

export function SalariesPage() {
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
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    personName: '',
    role: '',
    amount: '',
    source: 'cash',
    periodLabel: '',
    date: todayKey(),
    notes: '',
  });

  async function reload() {
    setLoading(true);
    const list = await getSalaries();
    setRows(list.sort((a, b) => String(b.date).localeCompare(String(a.date))));
    setLoading(false);
  }

  useEffect(() => {
    reload().catch((e) => toast(e.message, 'danger'));
  }, []);

  const filtered = useMemo(
    () => rows.filter((r) => inRange(r.date)),
    [rows, inRange],
  );
  const total = useMemo(
    () => filtered.reduce((s, r) => s + Number(r.amount || 0), 0),
    [filtered],
  );

  return (
    <div>
      <PageHeader
        title="Salaries"
        subtitle="Record salary payments (from office money). Print for filing; stays in the system."
        actions={
          <>
            <PrintButton
              title="Salary register"
              subtitle={`${fromStart ? 'From start' : formatDate(start)} → ${formatDate(end)} · Total ${formatCurrency(total)}`}
              rows={filtered}
              columns={[
                { header: 'Date', value: (r) => formatDate(r.date) },
                { header: 'Name', value: (r) => r.personName },
                { header: 'Role', value: (r) => r.role || '—' },
                { header: 'Period', value: (r) => r.periodLabel || '—' },
                { header: 'Amount', value: (r) => formatCurrency(r.amount) },
                { header: 'From', value: (r) => r.source },
                { header: 'Notes', value: (r) => r.notes || '—' },
              ]}
            />
            <Button onClick={() => setOpen(true)}>Pay salary</Button>
          </>
        }
      />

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
      <div className="mb-4 max-w-xs">
        <StatCard label="Total salaries (period)" value={formatCurrency(total)} accent="teal" />
      </div>

      {loading ? (
        <Spinner />
      ) : (
        <Table
          rows={filtered}
          empty="No salaries in this period."
          columns={[
            { key: 'date', header: 'Date', render: (r) => formatDate(r.date) },
            { key: 'personName', header: 'Name' },
            { key: 'role', header: 'Role', render: (r) => r.role || '—' },
            { key: 'periodLabel', header: 'Period', render: (r) => r.periodLabel || '—' },
            { key: 'amount', header: 'Amount', render: (r) => formatCurrency(r.amount) },
            { key: 'source', header: 'From' },
            { key: 'notes', header: 'Notes', render: (r) => r.notes || '—' },
            {
              key: 'print',
              header: '',
              render: (r) => (
                <PrintButton
                  size="sm"
                  label="Print"
                  title={`Salary — ${r.personName}`}
                  subtitle={`${formatDate(r.date)} · ${r.periodLabel || ''}`}
                  rows={[r]}
                  columns={[
                    { header: 'Name', value: (x) => x.personName },
                    { header: 'Role', value: (x) => x.role || '—' },
                    { header: 'Period', value: (x) => x.periodLabel || '—' },
                    { header: 'Amount', value: (x) => formatCurrency(x.amount) },
                    { header: 'Paid from', value: (x) => x.source },
                    { header: 'Notes', value: (x) => x.notes || '—' },
                  ]}
                />
              ),
            },
          ]}
        />
      )}

      <Modal open={open} onClose={() => setOpen(false)} title="Pay salary">
        <div className="space-y-3">
          <Input
            label="Person name"
            required
            value={form.personName}
            onChange={(e) => setForm({ ...form, personName: e.target.value })}
          />
          <Input
            label="Role / designation"
            value={form.role}
            onChange={(e) => setForm({ ...form, role: e.target.value })}
          />
          <Input
            label="Period (e.g. Nov 2026)"
            value={form.periodLabel}
            onChange={(e) => setForm({ ...form, periodLabel: e.target.value })}
          />
          <Input
            label="Amount"
            type="number"
            min="0"
            step="0.01"
            value={form.amount}
            onChange={(e) => setForm({ ...form, amount: e.target.value })}
          />
          <Select
            label="Pay from office"
            value={form.source}
            onChange={(e) => setForm({ ...form, source: e.target.value })}
          >
            <option value="cash">Cash</option>
            <option value="bank">Bank</option>
          </Select>
          <Input
            label="Date"
            type="date"
            value={form.date}
            onChange={(e) => setForm({ ...form, date: e.target.value })}
          />
          <Textarea
            label="Notes"
            value={form.notes}
            onChange={(e) => setForm({ ...form, notes: e.target.value })}
          />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button
              loading={saving}
              onClick={async () => {
                setSaving(true);
                try {
                  await addSalary(form, profile?.email);
                  toast('Salary recorded', 'success');
                  setOpen(false);
                  setForm({
                    personName: '',
                    role: '',
                    amount: '',
                    source: 'cash',
                    periodLabel: '',
                    date: todayKey(),
                    notes: '',
                  });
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
    </div>
  );
}
