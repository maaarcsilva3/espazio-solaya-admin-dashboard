import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, Badge, Button, Textarea, TextInput, ToggleSwitch } from 'flowbite-react';
import { HiArrowDown, HiArrowLeft, HiArrowUp, HiPhotograph, HiStar, HiTrash } from 'react-icons/hi';
import { api, ApiError, errorMessage } from '../lib/api';
import { formatPrice, OFFERING_TYPE_LABELS } from '../lib/format';
import type { CmsImage, CmsOfferingDetail } from '../lib/types';
import { useToast } from '../context/ToastContext';
import PageHeader from '../components/PageHeader';
import FormField from '../components/FormField';
import ConfirmDialog from '../components/ConfirmDialog';
import Skeleton from '../components/ui/Skeleton';

interface FormValues {
  slug: string;
  eyebrow: string;
  headline: string;
  summary: string;
  body: string;
  highlights: string;
  included_features: string;
  sort_order: string;
  is_featured: boolean;
  is_published: boolean;
}

function toForm(detail: CmsOfferingDetail): FormValues {
  const cms = detail.cms;
  return {
    slug: cms?.slug ?? '',
    eyebrow: cms?.eyebrow ?? '',
    headline: cms?.headline ?? detail.offering.name,
    summary: cms?.summary ?? detail.offering.description ?? '',
    body: cms?.body ?? '',
    highlights: (cms?.highlights ?? []).join('\n'),
    included_features: (cms?.included_features ?? []).join('\n'),
    sort_order: cms?.sort_order?.toString() ?? '',
    is_featured: cms?.is_featured ?? false,
    is_published: cms?.is_published ?? false,
  };
}

export default function CmsEditorPage() {
  const { offeringId } = useParams();
  const id = Number(offeringId);
  const toast = useToast();
  const queryClient = useQueryClient();
  const fileInput = useRef<HTMLInputElement>(null);
  const [form, setForm] = useState<FormValues | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [deletingImage, setDeletingImage] = useState<number | null>(null);

  const { data, isLoading, error } = useQuery({
    queryKey: ['cms-offering', id],
    queryFn: () => api.get<CmsOfferingDetail>(`/cms/offerings/${id}`),
    enabled: Number.isInteger(id) && id > 0,
  });

  useEffect(() => {
    if (data) setForm(toForm(data));
  }, [data]);

  const save = useMutation({
    mutationFn: (values: FormValues) =>
      api.put<CmsOfferingDetail>(`/cms/offerings/${id}`, {
        slug: values.slug,
        eyebrow: values.eyebrow || null,
        headline: values.headline || null,
        summary: values.summary || null,
        body: values.body || null,
        highlights: values.highlights,
        included_features: values.included_features,
        sort_order: values.sort_order === '' ? undefined : Number(values.sort_order),
        is_featured: values.is_featured,
        is_published: values.is_published,
      }),
    onSuccess: (detail) => {
      queryClient.setQueryData(['cms-offering', id], detail);
      queryClient.invalidateQueries({ queryKey: ['cms-offerings'] });
      setFieldErrors({});
      toast(detail.cms?.is_published ? 'CMS page published' : 'CMS draft saved');
    },
    onError: (err) => {
      if (err instanceof ApiError && err.fieldErrors) {
        const next: Record<string, string> = {};
        for (const [field, msgs] of Object.entries(err.fieldErrors)) {
          if (msgs[0]) next[field] = msgs[0];
        }
        setFieldErrors(next);
      }
      toast(errorMessage(err), 'error');
    },
  });

  const upload = useMutation({
    mutationFn: (file: File) => {
      const body = new FormData();
      body.append('file', file);
      return api.upload<CmsOfferingDetail>(`/cms/offerings/${id}/images`, body);
    },
    onSuccess: (detail) => {
      queryClient.setQueryData(['cms-offering', id], detail);
      queryClient.invalidateQueries({ queryKey: ['cms-offerings'] });
      toast('Image uploaded');
    },
    onError: (err) => toast(errorMessage(err), 'error'),
  });

  const patchImage = useMutation({
    mutationFn: ({ imageId, body }: { imageId: number; body: Record<string, unknown> }) =>
      api.patch<CmsOfferingDetail>(`/cms/offerings/${id}/images/${imageId}`, body),
    onSuccess: (detail) => {
      queryClient.setQueryData(['cms-offering', id], detail);
      queryClient.invalidateQueries({ queryKey: ['cms-offerings'] });
    },
    onError: (err) => toast(errorMessage(err), 'error'),
  });

  const removeImage = useMutation({
    mutationFn: (imageId: number) => api.delete<CmsOfferingDetail>(`/cms/offerings/${id}/images/${imageId}`),
    onSuccess: (detail) => {
      queryClient.setQueryData(['cms-offering', id], detail);
      queryClient.invalidateQueries({ queryKey: ['cms-offerings'] });
      toast('Image removed');
      setDeletingImage(null);
    },
    onError: (err) => {
      toast(errorMessage(err), 'error');
      setDeletingImage(null);
    },
  });

  const images = data?.images ?? [];
  const statusLabel = useMemo(() => {
    if (!data?.cms) return 'No content';
    return data.cms.is_published ? 'Published' : 'Draft';
  }, [data]);

  const reorderImages = useMutation({
    mutationFn: async ({ current, swap }: { current: CmsImage; swap: CmsImage }) => {
      await api.patch(`/cms/offerings/${id}/images/${current.id}`, { sort_order: swap.sort_order });
      return api.patch<CmsOfferingDetail>(`/cms/offerings/${id}/images/${swap.id}`, { sort_order: current.sort_order });
    },
    onSuccess: (detail) => {
      queryClient.setQueryData(['cms-offering', id], detail);
      queryClient.invalidateQueries({ queryKey: ['cms-offerings'] });
    },
    onError: (err) => toast(errorMessage(err), 'error'),
  });

  const moveImage = (imageId: number, direction: -1 | 1) => {
    const index = images.findIndex((image) => image.id === imageId);
    const swap = images[index + direction];
    const current = images[index];
    if (!current || !swap) return;
    reorderImages.mutate({ current, swap });
  };

  if (!Number.isInteger(id) || id <= 0) {
    return <Alert color="failure">Invalid offering.</Alert>;
  }

  if (isLoading || !form) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-64 rounded-xl" />
      </div>
    );
  }

  if (error || !data) {
    return <Alert color="failure">{errorMessage(error)}</Alert>;
  }

  return (
    <>
      <PageHeader
        title={data.offering.name}
        description="Website content for this offering. Booking inventory stays on Setup → Offerings."
        actions={
          <Button as={Link} to="/cms" color="secondary">
            <HiArrowLeft className="mr-2 h-4 w-4" /> Back to CMS
          </Button>
        }
      />

      <div className="mb-6 flex flex-wrap items-center gap-2 text-sm text-gray-600 dark:text-gray-300">
        <Badge color={data.cms?.is_published ? 'success' : data.cms ? 'warning' : 'gray'}>{statusLabel}</Badge>
        <span>{OFFERING_TYPE_LABELS[data.offering.type]}</span>
        <span>{formatPrice(data.offering.price, data.offering.price_unit)}</span>
        {!data.offering.is_active && <Badge color="gray">Inactive on inquiry form</Badge>}
      </div>

      <form
        className="space-y-6"
        onSubmit={(event) => {
          event.preventDefault();
          save.mutate(form);
        }}
      >
        <div className="card space-y-4 p-5">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <FormField id="slug" label="Slug" hint="Used in public URLs. Leave blank to generate from the offering name." error={fieldErrors.slug}>
              <TextInput
                id="slug"
                value={form.slug}
                onChange={(e) => setForm({ ...form, slug: e.target.value })}
                placeholder="function-hall"
              />
            </FormField>
            <FormField id="eyebrow" label="Eyebrow" error={fieldErrors.eyebrow}>
              <TextInput
                id="eyebrow"
                value={form.eyebrow}
                onChange={(e) => setForm({ ...form, eyebrow: e.target.value })}
                placeholder="Celebrate"
              />
            </FormField>
          </div>
          <FormField id="headline" label="Headline" error={fieldErrors.headline}>
            <TextInput
              id="headline"
              value={form.headline}
              onChange={(e) => setForm({ ...form, headline: e.target.value })}
            />
          </FormField>
          <FormField id="summary" label="Summary" error={fieldErrors.summary}>
            <Textarea
              id="summary"
              rows={3}
              value={form.summary}
              onChange={(e) => setForm({ ...form, summary: e.target.value })}
            />
          </FormField>
          <FormField id="body" label="Body" error={fieldErrors.body}>
            <Textarea id="body" rows={8} value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} />
          </FormField>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <FormField id="highlights" label="Highlights" hint="One item per line" error={fieldErrors.highlights}>
              <Textarea
                id="highlights"
                rows={5}
                value={form.highlights}
                onChange={(e) => setForm({ ...form, highlights: e.target.value })}
              />
            </FormField>
            <FormField
              id="included_features"
              label="Included features"
              hint="One item per line"
              error={fieldErrors.included_features}
            >
              <Textarea
                id="included_features"
                rows={5}
                value={form.included_features}
                onChange={(e) => setForm({ ...form, included_features: e.target.value })}
              />
            </FormField>
          </div>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <FormField id="sort_order" label="Sort order" error={fieldErrors.sort_order}>
              <TextInput
                id="sort_order"
                type="number"
                min={0}
                value={form.sort_order}
                onChange={(e) => setForm({ ...form, sort_order: e.target.value })}
              />
            </FormField>
            <div className="rounded-lg bg-gray-50 p-3 dark:bg-gray-700/50">
              <ToggleSwitch
                checked={form.is_featured}
                color="primary"
                label="Featured"
                onChange={(value) => setForm({ ...form, is_featured: value })}
              />
            </div>
            <div className="rounded-lg bg-gray-50 p-3 dark:bg-gray-700/50">
              <ToggleSwitch
                checked={form.is_published}
                color="primary"
                label={form.is_published ? 'Published on the website' : 'Draft — hidden from the website'}
                onChange={(value) => setForm({ ...form, is_published: value })}
              />
            </div>
          </div>
          <div className="flex justify-end">
            <Button type="submit" color="primary" isProcessing={save.isPending} disabled={save.isPending}>
              Save CMS content
            </Button>
          </div>
        </div>
      </form>

      <div className="card mt-6 space-y-4 p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="text-base font-semibold text-gray-900 dark:text-white">Gallery</h3>
            <p className="text-sm text-gray-500 dark:text-gray-400">PNG, JPG, or WEBP. The first upload becomes the cover.</p>
          </div>
          <div>
            <input
              ref={fileInput}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="hidden"
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) upload.mutate(file);
                event.target.value = '';
              }}
            />
            <Button color="secondary" onClick={() => fileInput.current?.click()} isProcessing={upload.isPending}>
              <HiPhotograph className="mr-2 h-4 w-4" /> Upload image
            </Button>
          </div>
        </div>

        {images.length === 0 ? (
          <p className="text-sm text-gray-500 dark:text-gray-400">No gallery images yet.</p>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {images.map((image, index) => (
              <div key={image.id} className="overflow-hidden rounded-xl border border-gray-200 dark:border-gray-700">
                <img
                  src={api.downloadUrl(`/cms/offerings/${id}/images/${image.id}`)}
                  alt={image.alt_text || image.original_name}
                  className="h-48 w-full object-cover"
                />
                <div className="space-y-3 p-4">
                  <FormField id={`alt-${image.id}`} label="Alt text">
                    <TextInput
                      id={`alt-${image.id}`}
                      key={`${image.id}-${image.alt_text ?? ''}`}
                      defaultValue={image.alt_text ?? ''}
                      onBlur={(e) => {
                        const next = e.target.value.trim();
                        if (next !== (image.alt_text ?? '')) {
                          patchImage.mutate({ imageId: image.id, body: { alt_text: next || null } });
                        }
                      }}
                    />
                  </FormField>
                  <div className="flex flex-wrap items-center gap-2">
                    {image.is_cover ? (
                      <Badge color="info">Cover</Badge>
                    ) : (
                      <Button
                        size="xs"
                        color="light"
                        onClick={() => patchImage.mutate({ imageId: image.id, body: { is_cover: true } })}
                      >
                        <HiStar className="mr-1 h-3 w-3" /> Set cover
                      </Button>
                    )}
                    <Button size="xs" color="light" disabled={index === 0} onClick={() => moveImage(image.id, -1)}>
                      <HiArrowUp className="h-3 w-3" />
                    </Button>
                    <Button
                      size="xs"
                      color="light"
                      disabled={index === images.length - 1}
                      onClick={() => moveImage(image.id, 1)}
                    >
                      <HiArrowDown className="h-3 w-3" />
                    </Button>
                    <Button size="xs" color="light" onClick={() => setDeletingImage(image.id)}>
                      <HiTrash className="h-3 w-3 text-red-600" />
                    </Button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <ConfirmDialog
        open={deletingImage !== null}
        title="Delete image?"
        message="This image will be removed from the offering gallery."
        loading={removeImage.isPending}
        onConfirm={() => deletingImage && removeImage.mutate(deletingImage)}
        onClose={() => setDeletingImage(null)}
      />
    </>
  );
}
