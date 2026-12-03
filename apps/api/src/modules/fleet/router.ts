import { Router } from 'express';
import multer from 'multer';
import { utf8Filter } from '../../lib/http';
import { z } from 'zod';
import {
  assignmentInputSchema,
  assignmentQuerySchema,
  driverInputSchema,
  driverPaymentInputSchema,
  FLEET_DOC_TYPES,
  optDate,
  vehicleInputSchema,
} from '@gs/shared';
import { requireAuth, requirePermission } from '../../middleware/auth';
import { parse } from '../../lib/validate';
import { badRequest, notFound } from '../../lib/errors';
import { fileExists, putFile, readFile } from '../../lib/storage';
import { contentMatchesExtension } from '../documents/router';
import * as svc from './service';

const idParam = z.object({ id: z.string().uuid() });
const MAX_BYTES = 10 * 1024 * 1024;
const ALLOWED = /\.(pdf|png|jpe?g|webp|docx|doc)$/i;
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_BYTES, files: 1 },
  fileFilter: utf8Filter((_req, file, cb) =>
    ALLOWED.test(file.originalname)
      ? cb(null, true)
      : cb(badRequest('Allowed files: PDF, images (PNG/JPG/WEBP) or Word')),
  ),
}).single('file');
const docMetaSchema = z
  .object({
    driverId: z.string().uuid().optional(),
    vehicleId: z.string().uuid().optional(),
    docType: z.enum(FLEET_DOC_TYPES).default('OTHER'),
    title: z.string().trim().max(200).optional(),
    expiryDate: optDate,
  })
  .refine((v) => !!v.driverId !== !!v.vehicleId, { message: 'Give the driver or the vehicle' });

/**
 * Drivers & trucks: the customs broker's list of drivers and vehicles with their documents,
 * the containers they are assigned to (with trip costs) and the payments made to them.
 */
export const fleetRouter = Router();
fleetRouter.use(requireAuth);
const read = requirePermission('drivers:read');
const write = requirePermission('drivers:write');

fleetRouter.get('/drivers', read, async (_req, res) => {
  res.json(await svc.listDrivers());
});
fleetRouter.post('/drivers', write, async (req, res) => {
  res.status(201).json(await svc.saveDriver(null, parse(driverInputSchema, req.body), req));
});
fleetRouter.put('/drivers/:id', write, async (req, res) => {
  const { id } = parse(idParam, req.params);
  res.json(await svc.saveDriver(id, parse(driverInputSchema, req.body), req));
});
fleetRouter.delete('/drivers/:id', write, async (req, res) => {
  await svc.deleteDriver(parse(idParam, req.params).id, req);
  res.status(204).end();
});

fleetRouter.get('/vehicles', read, async (_req, res) => {
  res.json(await svc.listVehicles());
});
fleetRouter.post('/vehicles', write, async (req, res) => {
  res.status(201).json(await svc.saveVehicle(null, parse(vehicleInputSchema, req.body), req));
});
fleetRouter.put('/vehicles/:id', write, async (req, res) => {
  const { id } = parse(idParam, req.params);
  res.json(await svc.saveVehicle(id, parse(vehicleInputSchema, req.body), req));
});
fleetRouter.delete('/vehicles/:id', write, async (req, res) => {
  await svc.deleteVehicle(parse(idParam, req.params).id, req);
  res.status(204).end();
});

fleetRouter.get('/documents', read, async (req, res) => {
  const q = parse(
    z.object({ driverId: z.string().uuid().optional(), vehicleId: z.string().uuid().optional() }),
    req.query,
  );
  res.json(await svc.listDocuments(q));
});
fleetRouter.post('/documents', write, upload, async (req, res) => {
  if (!req.file) throw badRequest('Attach the file in a form field named "file"');
  if (!contentMatchesExtension(req.file.originalname, req.file.buffer))
    throw badRequest(
      `The file's content doesn't match its .${req.file.originalname.split('.').pop()} extension`,
    );
  const meta = parse(docMetaSchema, req.body);
  const stored = await putFile(req.file.buffer, req.file.originalname);
  res.status(201).json(
    await svc.addDocument(
      {
        driverId: meta.driverId ?? null,
        vehicleId: meta.vehicleId ?? null,
        docType: meta.docType,
        title: meta.title || req.file.originalname,
        expiryDate: meta.expiryDate,
      },
      {
        originalName: req.file.originalname,
        mimeType: req.file.mimetype || 'application/octet-stream',
        sizeBytes: req.file.size,
        ...stored,
      },
      req,
    ),
  );
});
fleetRouter.get('/documents/:id/download', read, async (req, res) => {
  const d = await svc.documentFile(parse(idParam, req.params).id);
  if (!(await fileExists(d.storageKey))) throw notFound('File');
  const inline =
    req.query.inline === '1' && /^(application\/pdf|image\/(png|jpeg|webp))$/.test(d.mimeType);
  res.setHeader('Content-Type', inline ? d.mimeType : 'application/octet-stream');
  res.setHeader('Content-Length', String(d.sizeBytes));
  res.setHeader(
    'Content-Disposition',
    `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(d.originalName)}`,
  );
  res.setHeader('Cache-Control', 'private, no-store');
  readFile(d.storageKey)
    .on('error', () => res.destroy())
    .pipe(res);
});
fleetRouter.delete('/documents/:id', write, async (req, res) => {
  await svc.deleteDocument(parse(idParam, req.params).id, req);
  res.status(204).end();
});

fleetRouter.get('/assignments', read, async (req, res) => {
  const q = parse(assignmentQuerySchema, req.query);
  res.json(await svc.listAssignments(q.from, q.to, req));
});
fleetRouter.put('/assignments', write, async (req, res) => {
  await svc.assign(parse(assignmentInputSchema, req.body), req);
  res.status(204).end();
});

fleetRouter.get('/payments', read, async (req, res) => {
  const q = parse(z.object({ driverId: z.string().uuid().optional() }), req.query);
  res.json(await svc.listPayments(q.driverId));
});
fleetRouter.post('/payments', write, async (req, res) => {
  await svc.addPayment(parse(driverPaymentInputSchema, req.body), req);
  res.status(201).end();
});
fleetRouter.delete('/payments/:id', write, async (req, res) => {
  await svc.deletePayment(parse(idParam, req.params).id, req);
  res.status(204).end();
});
