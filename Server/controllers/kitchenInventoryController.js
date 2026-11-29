import KitchenItem from '../models/KitchenItem.js';
import Membership from '../models/Membership.js';
import { audit } from '../models/AuditEvent.js';
import { emitGroup } from './routinesController.js';
import { kitchenItemCreateSchema as itemCreateSchema, kitchenItemUpdateSchema as itemUpdateSchema, kitchenRefillSchema as refillSchema } from '../validation/featureSchemas.js';

// GET /api/kitchen-inventory/groups/:groupId — list items
export const listKitchenItems = async (req, res, next) => {
    try {
        const { groupId } = req.params;
        const items = await KitchenItem.find({ groupId, isActive: true }).sort({ name: 1 }).lean();
        const now = new Date();
        const result = items.map(it => {
            const daysRemaining = it.averageConsumptionPerDay > 0
                ? Math.max(0, Math.floor(it.currentStock / it.averageConsumptionPerDay))
                : null;
            return {
                ...it,
                daysRemaining,
                needsRefill: it.currentStock <= it.reorderThreshold,
            };
        });
        res.json({ items: result });
    } catch (err) { next(err); }
};

// POST /api/kitchen-inventory/groups/:groupId — create item
export const createKitchenItem = async (req, res, next) => {
    try {
        const { groupId } = req.params;
        const data = itemCreateSchema.parse(req.body);
        const existing = await KitchenItem.findOne({ groupId, name: data.name, isActive: true });
        if (existing) return res.status(409).json({ msg: 'Item already exists' });

        const item = await KitchenItem.create({ ...data, groupId, createdBy: req.user.id });
        await audit({ groupId, actorId: req.user.id, action: 'kitchenItem.created', targetType: 'kitchenItem', targetId: item._id });
        /* TODO / PR review table (kept for reference):
           Priority  Task                                                Reason
           P0        Fix support - updated broadcast                     Prevent exposing ticket IDs to all users
           P0        Keep API and Socket.IO together                     Prevent events silently disappearing
           P0        Verify cookie authentication                        Ensure the browser authenticates with the socket host
           P1        Fix reconnect room joining                          Users must rejoin their group after reconnecting
           P1        Fix group departure disconnect                      Don't disconnect other group members
           P1        Fix emergency broadcast event                       Update the board immediately
           P1        Fix kitchen inventory events                        Currently the event is never emitted
           P1        Review missing meal / expense listeners             Avoid unnecessary or incomplete events
           P2        Add connection error handling                       Make socket failures visible
           P2        Document socket environment variables               Prevent deployment configuration mistakes
        */
        emitGroup(req, 'kitchenInventory-updated', { groupId });
        res.status(201).json({ item });
    } catch (err) { next(err); }
};

// PATCH /api/kitchen-inventory/groups/:groupId/:itemId — update item
export const updateKitchenItem = async (req, res, next) => {
    try {
        const { groupId, itemId } = req.params;
        const data = itemUpdateSchema.parse(req.body);
        const item = await KitchenItem.findOneAndUpdate(
            { _id: itemId, groupId },
            { $set: data },
            { new: true }
        );
        if (!item) return res.status(404).json({ msg: 'Item not found' });
        await audit({ groupId, actorId: req.user.id, action: 'kitchenItem.updated', targetType: 'kitchenItem', targetId: item._id, after: data });
        emitGroup(req, 'kitchenInventory-updated', { groupId });
        res.json({ item });
    } catch (err) { next(err); }
};

// POST /api/kitchen-inventory/groups/:groupId/:itemId/refill — record a refill
export const recordRefill = async (req, res, next) => {
    try {
        const { groupId, itemId } = req.params;
        const { quantity, unit, costPoisha, note } = refillSchema.parse(req.body);
        const current = await KitchenItem.findOne({ _id: itemId, groupId }).select('unit').lean();
        if (!current) return res.status(404).json({ msg: 'Item not found' });
        const refilledAt = new Date();
        const item = await KitchenItem.findOneAndUpdate(
            { _id: itemId, groupId },
            {
                $inc: { currentStock: quantity },
                $set: { lastRefill: refilledAt },
                $push: { refills: { refilledAt, quantity, unit: unit || current.unit, costPoisha, refilledBy: req.user.id, note } },
            },
            { new: true, runValidators: true }
        );
        if (!item) return res.status(404).json({ msg: 'Item not found' });

        await audit({ groupId, actorId: req.user.id, action: 'kitchenItem.refilled', targetType: 'kitchenItem', targetId: item._id, after: { quantity, unit, costPoisha } });
        emitGroup(req, 'kitchenInventory-updated', { groupId });
        res.json({ item });
    } catch (err) { next(err); }
};

// DELETE /api/kitchen-inventory/groups/:groupId/:itemId — archive item
export const deleteKitchenItem = async (req, res, next) => {
    try {
        const { groupId, itemId } = req.params;
        const item = await KitchenItem.findOneAndUpdate(
            { _id: itemId, groupId },
            { $set: { isActive: false } },
            { new: true }
        );
        if (!item) return res.status(404).json({ msg: 'Item not found' });
        await audit({ groupId, actorId: req.user.id, action: 'kitchenItem.archived', targetType: 'kitchenItem', targetId: item._id });
        emitGroup(req, 'kitchenInventory-updated', { groupId });
        res.json({ msg: 'Item archived' });
    } catch (err) { next(err); }
};

// All realtime emits go through the shared `emitGroup` helper (imported above).
// Every mutation emits `kitchenInventory-updated` to `group:<groupId>`; the panel
// only needs the group id and re-fetches the list.