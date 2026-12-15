import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, Button, Modal, Select, Textarea, TextInput } from 'flowbite-react';
import { HiArrowLeft, HiCheck, HiPencil, HiPlus, HiTrash } from 'react-icons/hi';
import { api, ApiError, errorMessage } from '../lib/api';
import { formatDate, formatPercent, formatPhp, todayIso } from '../lib/format';
import type { BillingContractDetail, BillingTranche, BillingTrancheStatus } from '../lib/types';
import { useToast } from '../context/ToastContext';
import PageHeader from '../components/PageHeader';
import FormField from '../components/FormField';
import ConfirmDialog from '../components/ConfirmDialog';
import Card from '../components/ui/Card';
import Skeleton from '../components/ui/Skeleton';

interface ContractEditForm {
  party_name: string;
  title: string;
  contract_total: string;
}

interface TrancheForm {
  label: string;
  description: string;
  allocation_pct: string;
  amount: string;
  status: BillingTrancheStatus;
  date_paid: string;
  notes: string;
}

function StatusBadge({ status }: { status: BillingTrancheStatus }) {
  const paid = status === 'paid';
  return (
    <span
      className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ${
        paid
          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300'
          : 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300'
      }`}
    >
      {paid ? 'Paid' : 'Scheduled'}
    </span>
  );
}

function RollupCard({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-lg border border-gray-100 bg-gray-50 p-4 dark:border-gray-700 dark:bg-gray-800/50">
      <p className="text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-gray-400">{label}</p>
      <p className="mt-1 text-xl font-semibold tabular-nums tracking-tight text-gray-900 dark:text-white">{value}</p>
      {hint && <p className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">{hint}</p>}
    </div>
  );
}

function emptyTrancheForm(defaults?: Partial<TrancheForm>): TrancheForm {
  return {
    label: '',
    description: '',
    allocation_pct: '10',
    amount: '',
    status: 'scheduled',
    date_paid: '',
    notes: '',
    ...defaults,
  };
}

function trancheToForm(t: BillingTranche): TrancheForm {
  return {
    label: t.label,
    description: t.description,
    allocation_pct: String(Math.round(t.allocation_pct * 10000) / 100),
    amount: String(t.amount),
    status: t.status,
    date_paid: t.date_paid ?? '',
    notes: t.notes ?? '',
  };
}

export default function BillingContractPage() {
  const { id } = useParams();
  const contractId = Number(id);
  const navigate = useNavigate();
  const toast = useToast();
  const queryClient = useQueryClient();

  const [editOpen, setEditOpen] = useState(false);
  const [trancheModal, setTrancheModal] = useState<'add' | BillingTranche | null>(null);
  const [deletingContract, setDeletingContract] = useState(false);
  const [deletingTranche, setDeletingTranche] = useState<BillingTranche | null>(null);

  const contractForm = useForm<ContractEditForm>();
  const trancheForm = useForm<TrancheForm>({ defaultValues: emptyTrancheForm() });

  const { data, isLoading, error } = useQuery({
    queryKey: ['billing', 'contract', contractId],
    queryFn: () => api.get<BillingContractDetail>(`/billing/contracts/${contractId}`),
    enabled: Number.isInteger(contractId) && contractId > 0,
  });

  useEffect(() => {
    if (!data) return;
    contractForm.reset({
      party_name: data.party_name,
      title: data.title,
      contract_total: String(data.contract_total),
    });
  }, [data, contractForm]);

  useEffect(() => {
    if (!trancheModal || trancheModal === 'add') {
      trancheForm.reset(emptyTrancheForm({ label: `Tranche ${(data?.tranches.length ?? 0) + 1}` }));
      return;
    }
    trancheForm.reset(trancheToForm(trancheModal));
  }, [trancheModal, data?.tranches.length, trancheForm]);

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['billing'] });
  };

  const updateContract = useMutation({
    mutationFn: (values: ContractEditForm) =>
      api.patch<BillingContractDetail>(`/billing/contracts/${contractId}`, {
        party_name: values.party_name.trim(),
        title: values.title.trim(),
        contract_total: Number(values.contract_total),
      }),
    onSuccess: () => {
      invalidate();
      toast('Contract updated');
      setEditOpen(false);
    },
    onError: (err) => toast(errorMessage(err), 'error'),
  });

  const removeContract = useMutation({
    mutationFn: () => api.delete(`/billing/contracts/${contractId}`),
    onSuccess: () => {
      invalidate();
      toast('Contract deleted');
      navigate(data?.side === 'receivable' ? '/billing/receivables' : '/billing/payables');
    },
    onError: (err) => {
      toast(errorMessage(err), 'error');
      setDeletingContract(false);
    },
  });

  const saveTranche = useMutation({
    mutationFn: (values: TrancheForm) => {
      const body = {
        label: values.label.trim(),
        description: values.description.trim(),
        allocation_pct: Number(values.allocation_pct),
        amount: Number(values.amount),
        status: values.status,
        date_paid: values.status === 'paid' ? values.date_paid || todayIso() : null,
        notes: values.notes.trim() || null,
      };
      if (trancheModal === 'add') {
        return api.post<BillingContractDetail>(`/billing/contracts/${contractId}/tranches`, body);
      }
      return api.patch<BillingContractDetail>(`/billing/tranches/${(trancheModal as BillingTranche).id}`, body);
    },
    onSuccess: () => {
      invalidate();
      toast(trancheModal === 'add' ? 'Tranche added' : 'Tranche updated');
      setTrancheModal(null);
    },
    onError: (err) => toast(errorMessage(err), 'error'),
  });

  const markPaid = useMutation({
    mutationFn: (tranche: BillingTranche) =>
      api.patch<BillingContractDetail>(`/billing/tranches/${tranche.id}`, {
        status: 'paid',
        date_paid: todayIso(),
      }),
    onSuccess: () => {
      invalidate();
      toast('Marked as paid');
    },
    onError: (err) => toast(errorMessage(err), 'error'),
  });

  const removeTranche = useMutation({
    mutationFn: (trancheId: number) => api.delete<BillingContractDetail>(`/billing/tranches/${trancheId}`),
    onSuccess: () => {
      invalidate();
      toast('Tranche removed');
      setDeletingTranche(null);
    },
    onError: (err) => {
      toast(errorMessage(err), 'error');
      setDeletingTranche(null);
    },
  });

  if (!Number.isInteger(contractId) || contractId <= 0) {
    return <Alert color="failure">Invalid contract id.</Alert>;
  }

  if (error) {
    const message = error instanceof ApiError && error.status === 404 ? 'Contract not found.' : errorMessage(error);
    return (
      <div className="space-y-4">
        <Link to="/billing" className="inline-flex items-center gap-1 text-sm text-primary-600 hover:underline dark:text-primary-400">
          <HiArrowLeft className="h-4 w-4" /> Back to billing
        </Link>
        <Alert color="failure">{message}</Alert>
      </div>
    );
  }

  const listPath = data?.side === 'receivable' ? '/billing/receivables' : '/billing/payables';
  const sideLabel = data?.side === 'receivable' ? 'Receivable' : 'Payable';

  return (
    <>
      <div className="mb-4">
        <Link to={listPath} className="inline-flex items-center gap-1 text-sm text-primary-600 hover:underline dark:text-primary-400">
          <HiArrowLeft className="h-4 w-4" /> Back to {data?.side === 'receivable' ? 'receivables' : 'payables'}
        </Link>
      </div>

      <PageHeader
        title={data?.party_name ?? 'Contract'}
        description={data ? `${sideLabel} · ${data.title}` : 'Loading…'}
        actions={
          data && (
            <>
              <Button color="light" onClick={() => setEditOpen(true)}>
                <HiPencil className="mr-2 h-4 w-4" /> Edit
              </Button>
              <Button color="failure" outline onClick={() => setDeletingContract(true)}>
                <HiTrash className="mr-2 h-4 w-4" /> Delete
              </Button>
            </>
          )
        }
      />

      {isLoading || !data ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
        </div>
      ) : (
        <>
          <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <RollupCard label="Contract total" value={formatPhp(data.contract_total)} hint="Finalized deal total" />
            <RollupCard
              label="Total paid to date"
              value={formatPhp(data.total_paid)}
              hint={`${data.paid_tranche_count} of ${data.tranche_count} tranches paid`}
            />
            <RollupCard
              label="Remaining balance"
              value={formatPhp(data.remaining)}
              hint={`${formatPercent(1 - data.progress)} remaining`}
            />
            <RollupCard label="Payment progress" value={formatPercent(data.progress)} />
          </div>

          <Card
            title="Tranches"
            description={
              data.allocation_ok
                ? 'Allocation OK (100%)'
                : `Allocation ${formatPercent(data.allocation_pct_sum)} — adjust percentages to total 100%`
            }
            actions={
              <Button color="primary" size="sm" onClick={() => setTrancheModal('add')}>
                <HiPlus className="mr-1 h-4 w-4" /> Add tranche
              </Button>
            }
            bodyClassName="px-0"
          >
            {Math.abs(data.amount_diff) >= 0.01 && (
              <div className="border-b border-amber-100 bg-amber-50 px-5 py-2 text-xs text-amber-800 dark:border-amber-500/20 dark:bg-amber-500/10 dark:text-amber-200">
                Tranche amounts sum to {formatPhp(data.amount_sum)} ({data.amount_diff > 0 ? '+' : ''}
                {formatPhp(data.amount_diff)} vs contract total).
              </div>
            )}
            <div className="overflow-x-auto">
              <table className="min-w-full text-left text-sm">
                <thead className="border-b border-gray-100 text-xs uppercase text-gray-500 dark:border-gray-700 dark:text-gray-400">
                  <tr>
                    <th className="px-5 py-3 font-medium">Tranche</th>
                    <th className="px-5 py-3 font-medium">Milestone</th>
                    <th className="px-5 py-3 font-medium text-right">Alloc %</th>
                    <th className="px-5 py-3 font-medium text-right">Amount</th>
                    <th className="px-5 py-3 font-medium text-right">Cumulative</th>
                    <th className="px-5 py-3 font-medium">Status</th>
                    <th className="px-5 py-3 font-medium">Date paid</th>
                    <th className="px-5 py-3 font-medium">Notes</th>
                    <th className="px-5 py-3 font-medium" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 dark:divide-gray-700">
                  {data.tranches.map((t, index) => {
                    const cumulative = data.tranches
                      .slice(0, index + 1)
                      .reduce((sum, row) => sum + row.amount, 0);
                    return (
                      <tr key={t.id} className="hover:bg-gray-50 dark:hover:bg-gray-800/60">
                        <td className="px-5 py-3 font-medium text-gray-900 dark:text-white">{t.label}</td>
                        <td className="px-5 py-3 text-gray-700 dark:text-gray-300">{t.description || '—'}</td>
                        <td className="px-5 py-3 text-right tabular-nums">{formatPercent(t.allocation_pct)}</td>
                        <td className="px-5 py-3 text-right tabular-nums text-gray-900 dark:text-white">
                          {formatPhp(t.amount)}
                        </td>
                        <td className="px-5 py-3 text-right tabular-nums text-gray-600 dark:text-gray-400">
                          {formatPhp(cumulative)}
                        </td>
                        <td className="px-5 py-3">
                          <StatusBadge status={t.status} />
                        </td>
                        <td className="px-5 py-3 text-gray-600 dark:text-gray-400">{formatDate(t.date_paid)}</td>
                        <td className="max-w-[12rem] truncate px-5 py-3 text-gray-500 dark:text-gray-400" title={t.notes ?? ''}>
                          {t.notes || '—'}
                        </td>
                        <td className="px-5 py-3">
                          <div className="flex justify-end gap-1">
                            {t.status !== 'paid' && (
                              <button
                                type="button"
                                title="Mark paid"
                                aria-label={`Mark ${t.label} paid`}
                                className="flex h-9 w-9 items-center justify-center rounded-lg text-emerald-600 hover:bg-emerald-50 dark:text-emerald-400 dark:hover:bg-emerald-500/10"
                                onClick={() => markPaid.mutate(t)}
                                disabled={markPaid.isPending}
                              >
                                <HiCheck className="h-4 w-4" />
                              </button>
                            )}
                            <button
                              type="button"
                              title="Edit"
                              aria-label={`Edit ${t.label}`}
                              className="flex h-9 w-9 items-center justify-center rounded-lg text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-700"
                              onClick={() => setTrancheModal(t)}
                            >
                              <HiPencil className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              title="Delete"
                              aria-label={`Delete ${t.label}`}
                              className="flex h-9 w-9 items-center justify-center rounded-lg text-gray-500 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-500/10 dark:hover:text-red-400"
                              onClick={() => setDeletingTranche(t)}
                            >
                              <HiTrash className="h-4 w-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      )}

      <Modal show={editOpen} onClose={() => setEditOpen(false)}>
        <Modal.Header>Edit contract</Modal.Header>
        <Modal.Body>
          <form
            id="edit-billing-contract"
            className="space-y-4"
            onSubmit={contractForm.handleSubmit((values) => updateContract.mutate(values))}
          >
            {updateContract.isError && <Alert color="failure">{errorMessage(updateContract.error)}</Alert>}
            <FormField id="party_name" label="Party name" error={contractForm.formState.errors.party_name?.message}>
              <TextInput id="party_name" {...contractForm.register('party_name', { required: 'Required' })} />
            </FormField>
            <FormField id="title" label="Title" error={contractForm.formState.errors.title?.message}>
              <TextInput id="title" {...contractForm.register('title', { required: 'Required' })} />
            </FormField>
            <FormField id="contract_total" label="Contract total (₱)" error={contractForm.formState.errors.contract_total?.message}>
              <TextInput
                id="contract_total"
                type="number"
                step="0.01"
                min="0"
                {...contractForm.register('contract_total', { required: 'Required' })}
              />
            </FormField>
          </form>
        </Modal.Body>
        <Modal.Footer>
          <Button color="primary" type="submit" form="edit-billing-contract" disabled={updateContract.isPending}>
            Save
          </Button>
          <Button color="gray" onClick={() => setEditOpen(false)}>
            Cancel
          </Button>
        </Modal.Footer>
      </Modal>

      <Modal show={trancheModal !== null} onClose={() => setTrancheModal(null)} size="lg">
        <Modal.Header>{trancheModal === 'add' ? 'Add tranche' : 'Edit tranche'}</Modal.Header>
        <Modal.Body>
          <form
            id="billing-tranche-form"
            className="grid gap-4 sm:grid-cols-2"
            onSubmit={trancheForm.handleSubmit((values) => saveTranche.mutate(values))}
          >
            {saveTranche.isError && (
              <div className="sm:col-span-2">
                <Alert color="failure">{errorMessage(saveTranche.error)}</Alert>
              </div>
            )}
            <FormField id="label" label="Label" error={trancheForm.formState.errors.label?.message}>
              <TextInput id="label" {...trancheForm.register('label', { required: 'Required' })} />
            </FormField>
            <FormField id="description" label="Milestone / description">
              <TextInput id="description" {...trancheForm.register('description')} />
            </FormField>
            <FormField id="allocation_pct" label="Allocation %" error={trancheForm.formState.errors.allocation_pct?.message}>
              <TextInput
                id="allocation_pct"
                type="number"
                step="0.01"
                min="0"
                {...trancheForm.register('allocation_pct', { required: 'Required' })}
              />
            </FormField>
            <FormField id="amount" label="Amount (₱)" error={trancheForm.formState.errors.amount?.message}>
              <TextInput
                id="amount"
                type="number"
                step="0.01"
                min="0"
                {...trancheForm.register('amount', { required: 'Required' })}
              />
            </FormField>
            <FormField id="status" label="Status">
              <Select id="status" {...trancheForm.register('status')}>
                <option value="scheduled">Scheduled</option>
                <option value="paid">Paid</option>
              </Select>
            </FormField>
            <FormField id="date_paid" label="Date paid" hint="Used when status is Paid.">
              <TextInput id="date_paid" type="date" {...trancheForm.register('date_paid')} />
            </FormField>
            <div className="sm:col-span-2">
              <FormField id="notes" label="Reference / notes">
                <Textarea id="notes" rows={3} {...trancheForm.register('notes')} />
              </FormField>
            </div>
          </form>
        </Modal.Body>
        <Modal.Footer>
          <Button color="primary" type="submit" form="billing-tranche-form" disabled={saveTranche.isPending}>
            {saveTranche.isPending ? 'Saving…' : 'Save tranche'}
          </Button>
          <Button color="gray" onClick={() => setTrancheModal(null)}>
            Cancel
          </Button>
        </Modal.Footer>
      </Modal>

      <ConfirmDialog
        open={deletingContract}
        title="Delete contract?"
        message="This removes the contract and all of its tranches. This cannot be undone."
        confirmLabel="Delete"
        loading={removeContract.isPending}
        onConfirm={() => removeContract.mutate()}
        onClose={() => setDeletingContract(false)}
      />

      <ConfirmDialog
        open={deletingTranche !== null}
        title="Delete tranche?"
        message={deletingTranche ? `Remove ${deletingTranche.label}?` : ''}
        confirmLabel="Delete"
        loading={removeTranche.isPending}
        onConfirm={() => deletingTranche && removeTranche.mutate(deletingTranche.id)}
        onClose={() => setDeletingTranche(null)}
      />
    </>
  );
}
