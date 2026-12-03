import type { RequestHandler } from 'express';
import { gsmAuth } from '../../config/env';
import { businessRule } from '../../lib/errors';

/**
 * For routes that change what GSManagement owns once sign-in goes through it (passwords,
 * role permissions): refused here, so they're only ever changed in GSManagement.
 */
export const gsmOwned: RequestHandler = (_req, _res, next) => {
  if (gsmAuth)
    return next(
      businessRule(
        'Passwords, roles and permissions are managed in GSManagement. Change them there.',
      ),
    );
  next();
};
