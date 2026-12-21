import { Router } from 'express';
import { uploadMany } from '../../middleware/upload.middleware';
import { DELIVERY_PHOTO_MAX } from '../../constants/delivery.constants';
import { POD_MAX_FILE } from '../documents/pod-photo.service';
import { asyncHandler } from '../../utils/async-handler';
import { bodyOf } from '../../utils/request.utils';
import { Validator } from '../../validation/validator';
import { readDeliveryPhotos, readQuantities } from '../carrier/loads/load.validation';
import { confirmByLink, linkSummary } from './delivery.service';

/**
 * Public: the consignee's one-time delivery link from the SMS (no login). The token is the only key; it is stored
 * hashed, expires, and stops working once used, after a new code, or after a refusal. No prices are shown.
 */
export const deliveryLinkRouter = Router();

deliveryLinkRouter.get(
  '/:token',
  asyncHandler(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(await linkSummary(req.params.token));
  }),
);

deliveryLinkRouter.post(
  '/:token/confirm',
  uploadMany('photos', DELIVERY_PHOTO_MAX, POD_MAX_FILE, 'A photo is over 5 MB. Attach smaller photos.'),
  asyncHandler(async (req, res) => {
    const photos = readDeliveryPhotos(req.files);
    const body = bodyOf(req);
    const v = new Validator(body);
    const q = readQuantities(v, body);
    const remarks = v.text('remarks', 'your remarks', { max: 300 });
    v.done();
    await confirmByLink(req.params.token, { ...q, remarks, photos });
    res.json({ ok: true });
  }),
);
