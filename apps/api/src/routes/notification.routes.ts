import { Router, type RequestHandler } from 'express';
import type { NotificationController } from '../controllers/notification.controller.js';
import { validate } from '../middleware/validate.js';
import { uuidParamSchema } from '../validators/common.schemas.js';
import { listNotificationsQuerySchema } from '../validators/notification.schemas.js';

export function createNotificationRouter(deps: {
  notificationController: NotificationController;
  authenticate: RequestHandler;
}): Router {
  const router = Router();

  router.use(deps.authenticate);

  router.get(
    '/',
    validate({ query: listNotificationsQuerySchema }),
    deps.notificationController.listMine,
  );
  router.get('/unread-count', deps.notificationController.unreadCount);
  router.patch('/read-all', deps.notificationController.markAllRead);
  router.patch(
    '/:id/read',
    validate({ params: uuidParamSchema }),
    deps.notificationController.markRead,
  );
  router.delete(
    '/:id',
    validate({ params: uuidParamSchema }),
    deps.notificationController.deleteMine,
  );

  return router;
}
