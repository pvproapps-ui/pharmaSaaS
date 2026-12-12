import { Router } from 'express';
import {
  getMovements, reconcile, getValuation,
  listCounts, getCount, createCount, saveCountItems, postCount, cancelCount,
  transferTargets, listTransfers, createTransfer, receiveTransfer, cancelTransfer,
} from '../controllers/inventory.controller';
import { authorize, MANAGER_ROLES } from '../middleware/auth.middleware';
import { idempotent } from '../middleware/idempotency.middleware';
import { requireFeature } from '../utils/entitlements';

/** Mounted at /inventory */
export const inventoryRouter = Router();
inventoryRouter.get('/movements', getMovements);
inventoryRouter.get('/reconcile', authorize(...MANAGER_ROLES), reconcile);
inventoryRouter.get('/valuation', authorize(...MANAGER_ROLES), getValuation);

/** Mounted at /stock-counts — counting can be delegated to any staff; posting needs a manager */
export const stockCountRouter = Router();
stockCountRouter.get('/', listCounts);
stockCountRouter.get('/:id', getCount);
stockCountRouter.post('/', authorize(...MANAGER_ROLES), createCount);
stockCountRouter.put('/:id/items', saveCountItems);
stockCountRouter.post('/:id/post', authorize(...MANAGER_ROLES), postCount);
stockCountRouter.post('/:id/cancel', authorize(...MANAGER_ROLES), cancelCount);

/** Mounted at /transfers */
export const transferRouter = Router();
transferRouter.get('/targets', transferTargets);
transferRouter.get('/', listTransfers);
transferRouter.post('/', authorize(...MANAGER_ROLES), requireFeature('multi_branch'), idempotent('transfer'), createTransfer);
transferRouter.post('/:id/receive', authorize(...MANAGER_ROLES), receiveTransfer);
transferRouter.post('/:id/cancel', authorize(...MANAGER_ROLES), cancelTransfer);
