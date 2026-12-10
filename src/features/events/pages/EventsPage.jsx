import { useEffect, useMemo, useState } from 'react';
import { useSelector } from 'react-redux';
import {
  Badge,
  Button,
  Input,
  Modal,
  PageHeader,
  Spinner,
  Table,
  Textarea,
} from '../../../components/ui';
import { useToast } from '../../../hooks/useToast';
import { formatDate, todayKey } from '../../../utils/formatters';
import {
  addEvent,
  deleteEvent,
  getEvents,
  markEventDone,
  sortUpcoming,
} from '../eventsService';

export function EventsPage() {
  const profile = useSelector((s) => s.auth.profile);
  const toast = useToast();
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [showDone, setShowDone] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    title: '',
    date: todayKey(),
    time: '',
    notes: '',
  });

  async function reload() {
    setLoading(true);
    setRows(await getEvents());
    setLoading(false);
  }

  useEffect(() => {
    reload().catch((e) => toast(e.message, 'danger'));
  }, []);

  const list = useMemo(
    () => sortUpcoming(rows, { includeDone: showDone }),
    [rows, showDone],
  );

  const upcomingCount = useMemo(
    () => sortUpcoming(rows).filter((e) => !e.overdue).length,
    [rows],
  );
  const overdueCount = useMemo(
    () => sortUpcoming(rows).filter((e) => e.overdue).length,
    [rows],
  );

  return (
    <div>
      <PageHeader
        title="Upcoming events"
        subtitle="Reminders for payments, visits, renewals — mark done when finished."
        actions={<Button onClick={() => setOpen(true)}>Add event</Button>}
      />

      <div className="mb-4 flex flex-wrap items-center gap-3 text-sm">
        <Badge tone="pending">{overdueCount} overdue</Badge>
        <Badge tone="teal">{upcomingCount} upcoming</Badge>
        <label className="flex items-center gap-2 text-ink-600">
          <input
            type="checkbox"
            checked={showDone}
            onChange={(e) => setShowDone(e.target.checked)}
          />
          Show completed
        </label>
      </div>

      {loading ? (
        <Spinner />
      ) : (
        <Table
          rows={list}
          empty="No events yet. Add a reminder."
          columns={[
            {
              key: 'date',
              header: 'When',
              render: (r) => (
                <span>
                  {formatDate(r.date)}
                  {r.time ? ` · ${r.time}` : ''}
                </span>
              ),
            },
            {
              key: 'title',
              header: 'Event',
              render: (r) => (
                <span className={r.done ? 'text-ink-500 line-through' : undefined}>{r.title}</span>
              ),
            },
            {
              key: 'status',
              header: 'Status',
              render: (r) =>
                r.done ? (
                  <Badge tone="confirmed">Done</Badge>
                ) : r.overdue ? (
                  <Badge tone="rejected">Overdue</Badge>
                ) : r.isToday ? (
                  <Badge tone="pending">Today</Badge>
                ) : (
                  <Badge tone="teal">Upcoming</Badge>
                ),
            },
            { key: 'notes', header: 'Notes', render: (r) => r.notes || '—' },
            {
              key: 'actions',
              header: '',
              render: (r) => (
                <div className="flex flex-wrap gap-1">
                  {!r.done && (
                    <Button
                      size="sm"
                      onClick={async () => {
                        try {
                          await markEventDone(r.id, true);
                          toast('Marked done', 'success');
                          reload();
                        } catch (err) {
                          toast(err.message, 'danger');
                        }
                      }}
                    >
                      Done
                    </Button>
                  )}
                  {r.done && (
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={async () => {
                        try {
                          await markEventDone(r.id, false);
                          reload();
                        } catch (err) {
                          toast(err.message, 'danger');
                        }
                      }}
                    >
                      Reopen
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={async () => {
                      if (!window.confirm('Delete this event?')) return;
                      try {
                        await deleteEvent(r.id);
                        toast('Deleted', 'success');
                        reload();
                      } catch (err) {
                        toast(err.message, 'danger');
                      }
                    }}
                  >
                    Delete
                  </Button>
                </div>
              ),
            },
          ]}
        />
      )}

      <Modal open={open} onClose={() => setOpen(false)} title="Add event / reminder">
        <div className="space-y-3">
          <Input
            label="Title"
            required
            value={form.title}
            onChange={(e) => setForm({ ...form, title: e.target.value })}
            placeholder="e.g. Vendor payment due, shop visit…"
          />
          <div className="grid gap-3 md:grid-cols-2">
            <Input
              label="Date"
              type="date"
              value={form.date}
              onChange={(e) => setForm({ ...form, date: e.target.value })}
            />
            <Input
              label="Time (optional)"
              type="time"
              value={form.time}
              onChange={(e) => setForm({ ...form, time: e.target.value })}
            />
          </div>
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
                  await addEvent(form, profile?.email);
                  toast('Event added', 'success');
                  setOpen(false);
                  setForm({ title: '', date: todayKey(), time: '', notes: '' });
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
