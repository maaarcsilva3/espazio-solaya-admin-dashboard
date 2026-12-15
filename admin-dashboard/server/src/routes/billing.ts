import { Router } from 'express';
import { asyncHandler, HttpError, parseId } from '../http';
import {
  billingContractCreateSchema,
  billingContractUpdateSchema,
  billingTrancheInputSchema,
  billingTrancheUpdateSchema,
  BILLING_SIDES,
} from '../schemas';
import {
  addTranche,
  createContract,
  deleteContract,
  deleteTranche,
  ensureBillingSchema,
  getBillingSummary,
  getContractDetail,
  listContracts,
  updateContract,
  updateTranche,
  type BillingSide,
} from '../services/billing';

export const billingRouter = Router();

billingRouter.use(
  asyncHandler(async (_req, _res, next) => {
    await ensureBillingSchema();
    next();
  }),
);

billingRouter.get(
  '/summary',
  asyncHandler(async (_req, res) => {
    res.json(await getBillingSummary());
  }),
);

billingRouter.get(
  '/contracts',
  asyncHandler(async (req, res) => {
    const sideParam = typeof req.query.side === 'string' ? req.query.side : undefined;
    let side: BillingSide | undefined;
    if (sideParam) {
      if (!(BILLING_SIDES as readonly string[]).includes(sideParam)) {
        throw new HttpError(400, 'side must be payable or receivable');
      }
      side = sideParam as BillingSide;
    }
    res.json(await listContracts(side));
  }),
);

billingRouter.post(
  '/contracts',
  asyncHandler(async (req, res) => {
    const input = billingContractCreateSchema.parse(req.body);
    const detail = await createContract({
      side: input.side,
      party_name: input.party_name,
      title: input.title,
      contract_total: input.contract_total,
      inquiry_id: input.inquiry_id ?? null,
      tranches: input.tranches,
    });
    res.status(201).json(detail);
  }),
);

billingRouter.get(
  '/contracts/:id',
  asyncHandler(async (req, res) => {
    res.json(await getContractDetail(parseId(req.params.id)));
  }),
);

billingRouter.patch(
  '/contracts/:id',
  asyncHandler(async (req, res) => {
    const input = billingContractUpdateSchema.parse(req.body);
    res.json(await updateContract(parseId(req.params.id), input));
  }),
);

billingRouter.delete(
  '/contracts/:id',
  asyncHandler(async (req, res) => {
    await deleteContract(parseId(req.params.id));
    res.json({ ok: true });
  }),
);

billingRouter.post(
  '/contracts/:id/tranches',
  asyncHandler(async (req, res) => {
    const input = billingTrancheInputSchema.parse(req.body);
    res.status(201).json(await addTranche(parseId(req.params.id), input));
  }),
);

billingRouter.patch(
  '/tranches/:id',
  asyncHandler(async (req, res) => {
    const input = billingTrancheUpdateSchema.parse(req.body);
    res.json(await updateTranche(parseId(req.params.id), input));
  }),
);

billingRouter.delete(
  '/tranches/:id',
  asyncHandler(async (req, res) => {
    res.json(await deleteTranche(parseId(req.params.id)));
  }),
);
