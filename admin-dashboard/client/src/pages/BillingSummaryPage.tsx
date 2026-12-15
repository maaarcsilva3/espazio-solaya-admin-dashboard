import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import type { IconType } from 'react-icons';
import { HiArrowRight, HiCash, HiTrendingDown, HiTrendingUp } from 'react-icons/hi';
import { api } from '../lib/api';
import { formatPercent, formatPhp } from '../lib/format';
import type { BillingSideSummary, BillingSummary } from '../lib/types';
import PageHeader from '../components/PageHeader';
import Card from '../components/ui/Card';
import Skeleton from '../components/ui/Skeleton';

function SidePanel({
  title,
  hint,
  to,
  icon: Icon,
  data,
  tone,
}: {
  title: string;
  hint: string;
  to: string;
  icon: IconType;
  data: BillingSideSummary | undefined;
  tone: string;
}) {
  return (
    <Card
      title={
        <span className="flex items-center gap-2">
          <span className={`flex h-8 w-8 items-center justify-center rounded-lg ${tone}`}>
            <Icon className="h-4 w-4" />
          </span>
          {title}
        </span>
      }
      actions={
        <Link to={to} className="inline-flex items-center gap-1 text-sm font-medium text-primary-600 hover:underline dark:text-primary-400">
          View all <HiArrowRight className="h-4 w-4" />
        </Link>
      }
    >
      {!data ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <Skeleton className="h-16" />
          <Skeleton className="h-16" />
          <Skeleton className="h-16" />
          <Skeleton className="h-16" />
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          <Metric label="Contracted" value={formatPhp(data.contracted)} sub={`${data.contract_count} contract${data.contract_count === 1 ? '' : 's'}`} />
          <Metric label="Paid to date" value={formatPhp(data.paid)} />
          <Metric label="Remaining" value={formatPhp(data.remaining)} />
          <Metric label="Progress" value={formatPercent(data.progress)} />
        </div>
      )}
      <p className="mt-4 text-xs text-gray-500 dark:text-gray-400">{hint}</p>
    </Card>
  );
}

function Metric({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div>
      <p className="text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-gray-400">{label}</p>
      <p className="mt-1 text-xl font-semibold tracking-tight text-gray-900 dark:text-white">{value}</p>
      {sub && <p className="text-xs text-gray-500 dark:text-gray-400">{sub}</p>}
    </div>
  );
}

export default function BillingSummaryPage() {
  const { data } = useQuery({
    queryKey: ['billing', 'summary'],
    queryFn: () => api.get<BillingSummary>('/billing/summary'),
  });

  return (
    <>
      <PageHeader
        title="Billing"
        description="Progress billing for accounts payable (vendors) and receivable (clients)."
      />

      <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Link
          to="/billing/payables"
          className="card flex items-center gap-3 p-4 transition hover:border-gray-300 hover:shadow-md dark:hover:border-gray-600"
        >
          <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-rose-50 text-rose-600 dark:bg-rose-500/15 dark:text-rose-300">
            <HiTrendingDown className="h-5 w-5" />
          </span>
          <div>
            <p className="text-sm font-medium text-gray-900 dark:text-white">Payables</p>
            <p className="text-xs text-gray-500 dark:text-gray-400">Vendor contracts</p>
          </div>
        </Link>
        <Link
          to="/billing/receivables"
          className="card flex items-center gap-3 p-4 transition hover:border-gray-300 hover:shadow-md dark:hover:border-gray-600"
        >
          <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-300">
            <HiTrendingUp className="h-5 w-5" />
          </span>
          <div>
            <p className="text-sm font-medium text-gray-900 dark:text-white">Receivables</p>
            <p className="text-xs text-gray-500 dark:text-gray-400">Client contracts</p>
          </div>
        </Link>
        <div className="card flex items-center gap-3 p-4 sm:col-span-2">
          <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary-50 text-primary-600 dark:bg-primary-500/15 dark:text-primary-300">
            <HiCash className="h-5 w-5" />
          </span>
          <div>
            <p className="text-sm font-medium text-gray-900 dark:text-white">Progress billing</p>
            <p className="text-xs text-gray-500 dark:text-gray-400">
              Milestone tranches with paid / scheduled status — same model as the Excel monitor.
            </p>
          </div>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <SidePanel
          title="Accounts payable"
          hint="Money owed to vendors and contractors."
          to="/billing/payables"
          icon={HiTrendingDown}
          data={data?.payable}
          tone="bg-rose-50 text-rose-600 dark:bg-rose-500/15 dark:text-rose-300"
        />
        <SidePanel
          title="Accounts receivable"
          hint="Money owed by clients under progress billing."
          to="/billing/receivables"
          icon={HiTrendingUp}
          data={data?.receivable}
          tone="bg-emerald-50 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-300"
        />
      </div>
    </>
  );
}
