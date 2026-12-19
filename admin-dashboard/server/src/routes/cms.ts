import { existsSync } from 'fs';
import { Router } from 'express';
import multer from 'multer';
import { config } from '../config';
import { asyncHandler, HttpError, parseId } from '../http';
import { cmsImageUpdateSchema, cmsOfferingOrderSchema, cmsOfferingSchema } from '../schemas';
import {
  addCmsImage,
  cmsImagePath,
  deleteCmsImage,
  ensureCmsSchema,
  getAdminCmsImage,
  getCmsOfferingDetail,
  listCmsOfferings,
  reorderCmsOfferings,
  updateCmsImage,
  upsertCmsOffering,
} from '../services/cms';

export const cmsRouter = Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: config.uploadMaxBytes, files: 1 },
});

cmsRouter.use(
  asyncHandler(async (_req, _res, next) => {
    await ensureCmsSchema();
    next();
  }),
);

cmsRouter.get(
  '/',
  asyncHandler(async (_req, res) => {
    res.json(await listCmsOfferings());
  }),
);

cmsRouter.put(
  '/order',
  asyncHandler(async (req, res) => {
    const input = cmsOfferingOrderSchema.parse(req.body);
    res.json(await reorderCmsOfferings(input.offering_ids));
  }),
);

cmsRouter.get(
  '/:offeringId',
  asyncHandler(async (req, res) => {
    res.json(await getCmsOfferingDetail(parseId(req.params.offeringId)));
  }),
);

cmsRouter.put(
  '/:offeringId',
  asyncHandler(async (req, res) => {
    const input = cmsOfferingSchema.parse(req.body);
    res.json(await upsertCmsOffering(parseId(req.params.offeringId), input));
  }),
);

cmsRouter.post(
  '/:offeringId/images',
  (req, res, next) => {
    upload.single('file')(req, res, (err) => {
      if (!err) return next();
      if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
        return next(new HttpError(400, `File must be at most ${Math.round(config.uploadMaxBytes / (1024 * 1024))} MB.`));
      }
      return next(err);
    });
  },
  asyncHandler(async (req, res) => {
    const file = req.file;
    if (!file) throw new HttpError(400, 'Choose an image to upload.');
    const alt = typeof req.body?.alt_text === 'string' ? req.body.alt_text.trim() || null : null;
    res.status(201).json(
      await addCmsImage(
        parseId(req.params.offeringId),
        {
          originalname: file.originalname,
          mimetype: file.mimetype,
          size: file.size,
          buffer: file.buffer,
        },
        alt,
      ),
    );
  }),
);

cmsRouter.get(
  '/:offeringId/images/:imageId',
  asyncHandler(async (req, res) => {
    const image = await getAdminCmsImage(parseId(req.params.offeringId), parseId(req.params.imageId));
    if (!image) throw new HttpError(404, 'Image not found.');
    const filePath = cmsImagePath(image.stored_name);
    if (!existsSync(filePath)) throw new HttpError(404, 'Image not found.');
    res.setHeader('Content-Type', image.mime_type);
    res.setHeader('Cache-Control', 'private, max-age=60');
    res.setHeader('Content-Disposition', 'inline');
    res.sendFile(filePath);
  }),
);

cmsRouter.patch(
  '/:offeringId/images/:imageId',
  asyncHandler(async (req, res) => {
    const input = cmsImageUpdateSchema.parse(req.body);
    res.json(await updateCmsImage(parseId(req.params.offeringId), parseId(req.params.imageId), input));
  }),
);

cmsRouter.delete(
  '/:offeringId/images/:imageId',
  asyncHandler(async (req, res) => {
    res.json(await deleteCmsImage(parseId(req.params.offeringId), parseId(req.params.imageId)));
  }),
);
