import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, Button, Modal, TextInput } from 'flowbite-react';
import { HiPlus, HiTrendingDown, HiTrendingUp } from 'react-icons/hi';
import { api, errorMessage } from '../lib/api';
import { formatPercent, formatPhp } from '../lib/format';
import type { BillingContract, BillingContractDetail, BillingSide } from '../lib/types';
import { useToast } from '../context/ToastContext';
import PageHeader from '../components/PageHeader';
import FormField from '../components/FormField';
import Card from '../components/ui/Card';
import EmptyState from '../components/ui/EmptyState';
import { SkeletonRows } from '../components/ui/Skeleton';

interface NewContractForm {
  party_name: string;
  title: string;
  contract_total: string;
}

export default function BillingListPage({ side }: { side: BillingSide }) {
  const isPayable = side === 'payable';
  const toast = useToast();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [addOpen, setAddOpen] = useState(false);
  const form = useForm<NewContractForm>({
    defaultValues: {
      party_name: '',
      title: isPayable ? 'Progress Billing Monitor' : 'Client Progress Billing',
      contract_total: '',
    },
  });

  const { data: contracts = [], isLoading } = useQuery({
    queryKey: ['billing', 'contracts', side],
    queryFn: () => api.get<BillingContract[]>('/billing/contracts', { side }),
  });

  const create = useMutation({
    mutationFn: (values: NewContractForm) =>
      api.post<BillingContractDetail>('/billing/contracts', {
        side,
        party_name: values.party_name.trim(),
        title: values.title.trim() || `${values.party_name.trim()} — Progress Billing Monitor`,
        contract_total: Number(values.contract_total),
      }),
    onSuccess: (detail) => {
      queryClient.invalidateQueries({ queryKey: ['billing'] });
      toast('Contract created');
      setAddOpen(false);
      form.reset({
        party_name: '',
        title: isPayable ? 'Progress Billing Monitor' : 'Client Progress Billing',
        contract_total: '',
      });
      navigate(`/billing/contracts/${detail.id}`);
    },
    onError: (err) => toast(errorMessage(err), 'error'),
  });

  const Icon = isPayable ? HiTrendingDown : HiTrendingUp;
  const title = isPayable ? 'Payables' : 'Receivables';
  const description = isPayable
    ? 'Vendor and contractor progress billing contracts.'
    : 'Client progress billing contracts (accounts receivable).';

  return (
    <>
      <PageHeader
        title={title}
        description={description}
        actions={
          <Button color="primary" onClick={() => setAddOpen(true)}>
            <HiPlus className="mr-2 h-5 w-5" /> Add contract
          </Button>
        }
      />

      <Card bodyClassName="px-0 sm:px-0">
        {isLoading ? (
          <div className="px-5">
            <SkeletonRows count={5} />
          </div>
        ) : contracts.length === 0 ? (
          <EmptyState
            icon={Icon}
            title={isPayable ? 'No payable contracts' : 'No receivable contracts'}
            description="Add a contract to track milestone tranches, payments, and remaining balance."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full text-left text-sm">
              <thead className="border-b border-gray-100 text-xs uppercase text-gray-500 dark:border-gray-700 dark:text-gray-400">
                <tr>
                  <th className="px-5 py-3 font-medium">Party</th>
                  <th className="px-5 py-3 font-medium text-right">Contract total</th>
                  <th className="px-5 py-3 font-medium text-right">Paid</th>
                  <th className="px-5 py-3 font-medium text-right">Remaining</th>
                  <th className="px-5 py-3 font-medium text-right">Progress</th>
                  <th className="px-5 py-3 font-medium">Tranches</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 dark:divide-gray-700">
                {contracts.map((c) => (
                  <tr key={c.id} className="hover:bg-gray-50 dark:hover:bg-gray-800/60">
                    <td className="px-5 py-3">
                      <Link
                        to={`/billing/contracts/${c.id}`}
                        className="font-medium text-gray-900 hover:text-primary-600 dark:text-white dark:hover:text-primary-400"
                      >
                        {c.party_name}
                      </Link>
                      <p className="truncate text-xs text-gray-500 dark:text-gray-400">{c.title}</p>
                    </td>
                    <td className="px-5 py-3 text-right tabular-nums text-gray-900 dark:text-white">
                      {formatPhp(c.contract_total)}
                    </td>
                    <td className="px-5 py-3 text-right tabular-nums text-gray-700 dark:text-gray-300">
                      {formatPhp(c.total_paid)}
                    </td>
                    <td className="px-5 py-3 text-right tabular-nums text-gray-700 dark:text-gray-300">
                      {formatPhp(c.remaining)}
                    </td>
                    <td className="px-5 py-3 text-right">
                      <div className="inline-flex flex-col items-end gap-1">
                        <span className="tabular-nums text-gray-900 dark:text-white">{formatPercent(c.progress)}</span>
                        <span className="h-1.5 w-20 overflow-hidden rounded-full bg-gray-100 dark:bg-gray-700">
                          <span
                            className={`block h-full rounded-full ${isPayable ? 'bg-rose-500' : 'bg-emerald-500'}`}
                            style={{ width: `${Math.round(c.progress * 100)}%` }}
                          />
                        </span>
                      </div>
                    </td>
                    <td className="px-5 py-3 text-gray-600 dark:text-gray-400">
                      {c.paid_tranche_count}/{c.tranche_count} paid
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Modal show={addOpen} onClose={() => setAddOpen(false)}>
        <Modal.Header>Add {isPayable ? 'payable' : 'receivable'} contract</Modal.Header>
        <Modal.Body>
          <form
            id="new-billing-contract"
            className="space-y-4"
            onSubmit={form.handleSubmit((values) => create.mutate(values))}
          >
            {create.isError && <Alert color="failure">{errorMessage(create.error)}</Alert>}
            <FormField id="party_name" label={isPayable ? 'Vendor / contractor' : 'Client'} error={form.formState.errors.party_name?.message}>
              <TextInput
                id="party_name"
                {...form.register('party_name', { required: 'Name is required' })}
                placeholder={isPayable ? 'e.g. ArcherTech' : 'e.g. Acme Corp'}
              />
            </FormField>
            <FormField id="title" label="Title" hint="Shown on the contract monitor header.">
              <TextInput id="title" {...form.register('title')} />
            </FormField>
            <FormField
              id="contract_total"
              label="Contract total (₱)"
              error={form.formState.errors.contract_total?.message}
            >
              <TextInput
                id="contract_total"
                type="number"
                step="0.01"
                min="0"
                {...form.register('contract_total', {
                  required: 'Contract total is required',
                  validate: (v) => Number(v) >= 0 || 'Must be zero or more',
                })}
              />
            </FormField>
            <p className="text-xs text-gray-500 dark:text-gray-400">
              Three default tranches (50% / 40% / 10%) are created automatically. You can edit them on the next screen.
            </p>
          </form>
        </Modal.Body>
        <Modal.Footer>
          <Button color="primary" type="submit" form="new-billing-contract" disabled={create.isPending}>
            {create.isPending ? 'Creating…' : 'Create contract'}
          </Button>
          <Button color="gray" onClick={() => setAddOpen(false)}>
            Cancel
          </Button>
        </Modal.Footer>
      </Modal>
    </>
  );
}
