import { Router } from 'express';
import {
  createArticle,
  deleteArticle,
  getArticle,
  listArticles,
  listCategories,
  updateArticle
} from '../controllers/support-knowledge-controller.js';
import { authenticate, authorize } from '../middleware/auth.js';
import { validate, validateQuery, validateUuidParam } from '../middleware/validate.js';
import { supportKnowledgeSchemas as schemas } from '../dto/support-knowledge-schemas.js';

const router = Router();
router.use(authenticate, authorize('admin', 'customer'));
router.get('/categories', listCategories);
router.get('/articles', validateQuery(schemas.list), listArticles);
router.get('/articles/:id', validateUuidParam, getArticle);
router.post('/articles', authorize('admin'), validate(schemas.create), createArticle);
router.patch('/articles/:id', authorize('admin'), validateUuidParam, validate(schemas.update), updateArticle);
router.delete('/articles/:id', authorize('admin'), validateUuidParam, deleteArticle);
export default router;
