const BusinessEvent = require('../models/BusinessEvent');
const Employee = require('../models/Employee');

async function getUniqueBusinessContentViews({ companyId, ownerId, eventType, entityIds }) {
  if (!entityIds.length) return new Map();
  const field = eventType === 'PRODUCT_VIEWED' ? 'productId' : eventType === 'SERVICE_VIEWED' ? 'serviceId' : '';
  if (!field) throw new Error('Unsupported content view type');
  const employees = await Employee.find({ companyId, status: 'active' }).select('userId').lean();
  const excludedUsers = [ownerId, ...employees.map((employee) => employee.userId)].filter(Boolean);
  const counts = await BusinessEvent.aggregate([
    { $match: { businessId: companyId, eventType, [`metadata.${field}`]: { $in: entityIds.map(String) }, userId: { $ne: null, $nin: excludedUsers } } },
    { $group: { _id: { entityId: `$metadata.${field}`, userId: '$userId' } } },
    { $group: { _id: '$_id.entityId', count: { $sum: 1 } } },
  ]);
  return new Map(counts.map((row) => [String(row._id), Number(row.count) || 0]));
}

module.exports = { getUniqueBusinessContentViews };