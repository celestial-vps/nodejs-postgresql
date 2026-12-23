import { UserNotification, User } from '../config/models.js';
/**
 * Sequelize model code of support-ticket-service.js, moved here unchanged. Each method evaluates one model call or
 * query condition; its parameters are the service values it reads. Methods are named after the service function using them.
 */
export class SupportTicketDataRepository {
  notifyUsersUserNotificationCreate(userId, title, body, ticketId) {
    return UserNotification.create({ userId, category: 'support', title, body, data: { ticketId } });
  }
  createSupportTicketUserFindAll() {
    return User.findAll({ where: { role: 'admin', active: true }, attributes: ['id'] });
  }
  addSupportTicketMessageUserFindAll() {
    return User.findAll({ where: { role: 'admin', active: true }, attributes: ['id'] });
  }
  assignSupportTicketUserFindOne(assignedTo) {
    return User.findOne({ where: { id: assignedTo, active: true, role: ['admin', 'support'] } });
  }
  startContactConversationUserFindOne(contactId) {
    return User.findOne({ where: { id: contactId, active: true, role: ['customer', 'salesman'] }, attributes: ['id', 'name', 'phone', 'role'] });
  }
  processOverdueSupportTicketsUserFindAll() {
    return User.findAll({ where: { role: 'admin', active: true }, attributes: ['id'] });
  }
}
