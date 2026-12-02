import express from 'express';
import {
    addMeal, updateMeal, deleteMeal, getMeals, getMealsByMonth,
    createGuestMeal, listGuestMeals, previewBulkMeals, applyBulkMeals,
    previewAbsence, applyAbsence, getTomorrowHeadcount, getBazarForecast,
} from '../controllers/mealController.js';
import Meal from '../models/Meal.js';
import Membership from '../models/Membership.js';
import auth from '../middleware/auth.js';
import { requireGroupRole, allowSelfOrAdmin } from '../middleware/roles.js';
import { resolveHistoryWindow } from '../middleware/privacy.js';
import { idParamSchema, monthParamSchema, objectIdParamSchema, mealFilterQuerySchema, headcountQuerySchema, bazarForecastQuerySchema, cursorListQuery } from '../validation/schemas.js';
import { validate } from '../validation/validate.js';
import { deprecate } from '../middleware/deprecate.js';

const router = express.Router();
router.use(auth);

// Legacy /entry/:id routes carry no groupId in the URL. Resolve it from the
// meal record so group-scoped guards (requireGroupRole / allowSelfOrAdmin)
// can run. (Doc: "The group is resolved from the meal record, not the URL.")
const resolveMealGroup = async (req, res, next) => {
    try {
        const meal = await Meal.findById(req.params.id);
        if (!meal) return res.status(404).json({ msg: 'Meal entry not found' });
        req.params.groupId = String(meal.groupId);
        req.meal = meal;
        next();
    } catch (err) { next(err); }
};

// The legacy guard only knows about the embedded members list; the v2 role
// (owner/manager on Membership) lives elsewhere. Load the requester's active
// Membership so the controller can authorise "edit on behalf of" writes.
const resolveGroupContext = async (req, res, next) => {
    try {
        req.myMembership = await Membership.findOne({
            groupId: req.params.groupId,
            user: req.user.id,
            startDate: { $lte: new Date() },
            $or: [{ endDate: null }, { endDate: { $gt: new Date() } }],
        }).sort({ startDate: -1 }).lean();
        next();
    } catch (err) { next(err); }
};

// Daily meal slot entry uses explicit state and integer portion subunits.
// `userId` in the body is honoured only for group admins (see addMeal).
router.post('/:groupId', validate(objectIdParamSchema, 'params'), requireGroupRole('member'), resolveGroupContext, addMeal);
router.post('/:groupId/guests', validate(objectIdParamSchema, 'params'), requireGroupRole('member'), createGuestMeal);
router.get('/:groupId/guests', validate(objectIdParamSchema, 'params'), validate(cursorListQuery, 'query'), requireGroupRole('member'), listGuestMeals);
router.post('/:groupId/bulk/preview', validate(objectIdParamSchema, 'params'), requireGroupRole('admin'), previewBulkMeals);
router.post('/:groupId/bulk/apply', validate(objectIdParamSchema, 'params'), requireGroupRole('admin'), applyBulkMeals);
router.post('/:groupId/absence/preview', validate(objectIdParamSchema, 'params'), requireGroupRole('admin'), previewAbsence);
router.post('/:groupId/absence/apply', validate(objectIdParamSchema, 'params'), requireGroupRole('admin'), applyAbsence);

// PUT /api/meals/entry/:id — edit own entry
router.put('/entry/:id', deprecate({ successor: '/api/meals/:groupId', sunsetDate: process.env.LEGACY_SUNSET_DATE }), validate(idParamSchema, 'params'), updateMeal);

// GET /api/meals/:groupId?month=&from=&to=&userId= — filtered (ex-members clamped)
router.get('/:groupId', validate(mealFilterQuerySchema, 'query'), requireGroupRole('member'), resolveHistoryWindow, getMeals);

// GET /api/meals/:groupId/bazar-forecast?days=7&date=YYYY-MM-DD — bazar budget forecast (S5.1)
router.get('/:groupId/bazar-forecast', validate(bazarForecastQuerySchema, 'query'), requireGroupRole('member'), getBazarForecast);

// GET /api/meals/:groupId/headcount/tomorrow?date=YYYY-MM-DD&includeGuests=true
router.get('/:groupId/headcount/tomorrow', validate(headcountQuerySchema, 'query'), requireGroupRole('member'), getTomorrowHeadcount);

// GET /api/meals/:groupId/:month — group meals for a month
router.get('/:groupId/:month', validate(monthParamSchema, 'params'), requireGroupRole('member'), getMealsByMonth);

// DELETE /api/meals/entry/:id — own entry or group admin
router.delete('/entry/:id', deprecate({ successor: '/api/meals/:groupId', sunsetDate: process.env.LEGACY_SUNSET_DATE }), validate(idParamSchema, 'params'), resolveMealGroup, requireGroupRole('member'), allowSelfOrAdmin, deleteMeal);

export default router;
