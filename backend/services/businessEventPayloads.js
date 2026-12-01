function buildOrderBusinessEvent(eventType, order, actorId = null) {
  if (!['ORDER_CREATED', 'ORDER_COMPLETED', 'ORDER_CANCELLED'].includes(eventType)) throw new Error('Unsupported sales order event type');
  if (!order?._id || !order?.companyId) throw new Error('Sales order event requires order and business identifiers');

  const event = {
    eventId: eventType === 'ORDER_CREATED'
      ? `order:${order._id}:created`
      : eventType === 'ORDER_COMPLETED'
        ? `order:${order._id}:completed`
        : `order:${order._id}:cancelled`,
    eventType,
    businessId: String(order.companyId),
    userId: actorId || order.createdBy || null,
    priority: 'high',
    source: 'sales-orders',
    metadata: {
      orderId: String(order._id),
      orderNumber: String(order.orderNumber || '').slice(0, 40),
      channel: String(order.channel || '').slice(0, 40),
      ...(eventType === 'ORDER_CANCELLED' && order.createdBy ? { subjectUserId: String(order.createdBy) } : {}),
    },
  };
  if (eventType === 'ORDER_CREATED') {
    Object.assign(event.metadata, {
      fulfillmentType: String(order.fulfillmentType || '').slice(0, 32),
      totalMinor: Number.isSafeInteger(order.totalMinor) ? order.totalMinor : 0,
      currency: String(order.currency || '').slice(0, 3),
      lineCount: Array.isArray(order.lines) ? order.lines.length : 0,
    });
  }
  if (eventType === 'ORDER_COMPLETED') {
    Object.assign(event.metadata, {
      products: (Array.isArray(order.lines) ? order.lines : []).slice(0, 100)
        .map((line) => ({
          productId: String(line.productId || ''),
          quantity: Number.isSafeInteger(line.quantity) && line.quantity > 0 ? line.quantity : 0,
        }))
        .filter((line) => line.productId && line.quantity > 0),
    });
  }
  return event;
}

function buildAppointmentCreatedEvent(appointment) {
  if (!appointment?._id || !appointment?.companyId) throw new Error('Appointment event requires appointment and business identifiers');
  return {
    eventId: `appointment:${appointment._id}:created`,
    eventType: 'APPOINTMENT_CREATED',
    businessId: String(appointment.companyId),
    userId: appointment.senderId ? String(appointment.senderId) : null,
    priority: 'high',
    source: 'appointments.create',
    metadata: {
      appointmentId: String(appointment._id),
      recipientUserId: appointment.receiverId ? String(appointment.receiverId) : '',
      serviceCount: Array.isArray(appointment.serviceSelections) ? appointment.serviceSelections.length : appointment.serviceSelection ? 1 : 0,
    },
  };
}

function buildAppointmentCancelledEvent(appointment, actorId = null) {
  if (!appointment?._id || !appointment?.companyId) throw new Error('Appointment event requires appointment and business identifiers');
  return {
    eventId: `appointment:${appointment._id}:cancelled`,
    eventType: 'APPOINTMENT_CANCELLED',
    businessId: String(appointment.companyId),
    userId: actorId ? String(actorId) : null,
    priority: 'normal',
    source: 'appointments.update',
    metadata: {
      appointmentId: String(appointment._id),
      subjectUserId: appointment.senderId ? String(appointment.senderId) : '',
    },
  };
}

function buildMessageReceivedEvent(message, recipientUserId) {
  if (!message?._id || !message?.companyId || !message?.senderId || !recipientUserId) {
    throw new Error('Message event requires message, business and participant identifiers');
  }
  return {
    eventId: `message:${message._id}:received`,
    eventType: 'MESSAGE_RECEIVED',
    businessId: String(message.companyId),
    userId: String(message.senderId),
    priority: 'high',
    source: 'messages.create',
    metadata: {
      messageId: String(message._id),
      recipientUserId: String(recipientUserId),
      hasAttachment: Boolean(message.attachmentUrl),
    },
  };
}

function buildReviewCreatedEvent(review) {
  if (!review?._id || !review?.companyId || !review?.reviewerId) {
    throw new Error('Review event requires review, business and reviewer identifiers');
  }
  return {
    eventId: `review:${review._id}:created`,
    eventType: 'REVIEW_CREATED',
    businessId: String(review.companyId),
    userId: String(review.reviewerId),
    priority: 'normal',
    source: 'appointments.appreciations',
    metadata: {
      reviewId: String(review._id),
      appointmentId: String(review.appointmentId),
      reviewedUserId: String(review.reviewedUserId),
      liked: Boolean(review.liked),
      rating: Number.isInteger(review.rating) ? review.rating : null,
    },
  };
}

module.exports = {
  buildAppointmentCancelledEvent,
  buildAppointmentCreatedEvent,
  buildMessageReceivedEvent,
  buildOrderBusinessEvent,
  buildReviewCreatedEvent,
};
