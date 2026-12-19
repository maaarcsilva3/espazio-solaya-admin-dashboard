import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Badge, Button } from 'flowbite-react';
import { HiArrowDown, HiArrowUp, HiPencil, HiPhotograph } from 'react-icons/hi';
import { api, errorMessage } from '../lib/api';
import { OFFERING_TYPE_LABELS, OFFERING_TYPES } from '../lib/format';
import type { CmsListItem, CmsStatus, OfferingType } from '../lib/types';
import { useToast } from '../context/ToastContext';
import PageHeader from '../components/PageHeader';
import EmptyState from '../components/ui/EmptyState';
import Skeleton from '../components/ui/Skeleton';

const STATUS_LABELS: Record<CmsStatus, string> = {
  none: 'No content',
  draft: 'Draft',
  published: 'Published',
};

export default function CmsPage() {
  const toast = useToast();
  const queryClient = useQueryClient();
  const [typeFilter, setTypeFilter] = useState<OfferingType | ''>('');
  const [statusFilter, setStatusFilter] = useState<CmsStatus | ''>('');

  const { data: items = [], isLoading } = useQuery({
    queryKey: ['cms-offerings'],
    queryFn: () => api.get<CmsListItem[]>('/cms/offerings'),
  });

  const filtered = useMemo(() => {
    return items.filter((item) => {
      if (typeFilter && item.offering_type !== typeFilter) return false;
      if (statusFilter && item.status !== statusFilter) return false;
      return true;
    });
  }, [items, typeFilter, statusFilter]);

  const reorder = useMutation({
    mutationFn: (offeringIds: number[]) => api.put<CmsListItem[]>('/cms/offerings/order', { offering_ids: offeringIds }),
    onSuccess: (rows) => {
      queryClient.setQueryData(['cms-offerings'], rows);
    },
    onError: (err) => toast(errorMessage(err), 'error'),
  });

  const move = (offeringId: number, direction: -1 | 1) => {
    const ids = items.map((item) => item.offering_id);
    const index = ids.indexOf(offeringId);
    const next = index + direction;
    if (index < 0 || next < 0 || next >= ids.length) return;
    const swapped = [...ids];
    [swapped[index], swapped[next]] = [swapped[next]!, swapped[index]!];
    reorder.mutate(swapped);
  };

  return (
    <>
      <PageHeader
        title="CMS"
        description="Attach website copy, gallery images, and publish settings to an existing offering."
      />

      <div className="-mx-4 mb-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] sm:mx-0 sm:px-0">
        {(['', ...OFFERING_TYPES] as (OfferingType | '')[]).map((t) => (
          <button
            key={t || 'all'}
            onClick={() => setTypeFilter(t)}
            className={`min-h-[40px] shrink-0 rounded-full px-4 text-sm font-medium transition ${
              typeFilter === t
                ? 'bg-gray-900 text-white dark:bg-white dark:text-gray-900'
                : 'bg-white text-gray-700 ring-1 ring-inset ring-gray-200 hover:bg-gray-50 dark:bg-gray-800 dark:text-gray-300 dark:ring-gray-700 dark:hover:bg-gray-700'
            }`}
          >
            {t ? OFFERING_TYPE_LABELS[t] : 'All types'}
          </button>
        ))}
      </div>

      <div className="-mx-4 mb-6 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] sm:mx-0 sm:px-0">
        {(['', 'none', 'draft', 'published'] as (CmsStatus | '')[]).map((status) => (
          <button
            key={status || 'all-status'}
            onClick={() => setStatusFilter(status)}
            className={`min-h-[40px] shrink-0 rounded-full px-4 text-sm font-medium transition ${
              statusFilter === status
                ? 'bg-gray-900 text-white dark:bg-white dark:text-gray-900'
                : 'bg-white text-gray-700 ring-1 ring-inset ring-gray-200 hover:bg-gray-50 dark:bg-gray-800 dark:text-gray-300 dark:ring-gray-700 dark:hover:bg-gray-700'
            }`}
          >
            {status ? STATUS_LABELS[status] : 'All statuses'}
          </button>
        ))}
      </div>

      {isLoading ? (
        <div className="space-y-3">
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className="h-24 rounded-xl" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="card">
          <EmptyState
            icon={HiPhotograph}
            title={items.length ? 'No offerings match these filters' : 'No offerings yet'}
            description="Create an offering first, then add website content here."
          />
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((item) => {
            const listIndex = items.findIndex((row) => row.offering_id === item.offering_id);
            return (
              <div
                key={item.offering_id}
                className="flex flex-col gap-4 rounded-xl border border-gray-200 bg-white p-4 shadow-sm dark:border-gray-700 dark:bg-gray-800 sm:flex-row sm:items-center"
              >
                <div className="h-20 w-full overflow-hidden rounded-lg bg-gray-100 dark:bg-gray-700 sm:w-28">
                  {item.cover_image_id ? (
                    <img
                      src={api.downloadUrl(`/cms/offerings/${item.offering_id}/images/${item.cover_image_id}`)}
                      alt=""
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="flex h-full items-center justify-center text-gray-400">
                      <HiPhotograph className="h-6 w-6" />
                    </div>
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="mb-1 flex flex-wrap items-center gap-2">
                    <h3 className="truncate text-base font-semibold text-gray-900 dark:text-white">{item.offering_name}</h3>
                    <Badge color={item.status === 'published' ? 'success' : item.status === 'draft' ? 'warning' : 'gray'}>
                      {STATUS_LABELS[item.status]}
                    </Badge>
                    {item.is_featured && <Badge color="info">Featured</Badge>}
                    {!item.offering_active && <Badge color="gray">Inactive offering</Badge>}
                  </div>
                  <p className="text-sm text-gray-500 dark:text-gray-400">
                    {OFFERING_TYPE_LABELS[item.offering_type]}
                    {item.slug ? ` · /${item.slug}` : ''}
                    {item.image_count ? ` · ${item.image_count} image${item.image_count === 1 ? '' : 's'}` : ''}
                  </p>
                  {item.headline && (
                    <p className="mt-1 line-clamp-1 text-sm text-gray-700 dark:text-gray-300">{item.headline}</p>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    color="light"
                    disabled={reorder.isPending || listIndex <= 0}
                    onClick={() => move(item.offering_id, -1)}
                    title="Move up"
                  >
                    <HiArrowUp className="h-4 w-4" />
                  </Button>
                  <Button
                    size="sm"
                    color="light"
                    disabled={reorder.isPending || listIndex === items.length - 1}
                    onClick={() => move(item.offering_id, 1)}
                    title="Move down"
                  >
                    <HiArrowDown className="h-4 w-4" />
                  </Button>
                  <Button as={Link} to={`/cms/${item.offering_id}`} size="sm" color="secondary">
                    <HiPencil className="mr-1 h-4 w-4" /> Edit
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}
