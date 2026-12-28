import { Op } from 'sequelize';
import * as defaultModels from '../config/models.js';
/**
 * Sequelize model code of hris-service.js, moved here unchanged. Each method evaluates one model call or
 * query condition; its parameters are the service values it reads. Methods are named after the service function using them.
 */
export class HrisDataRepository {
  static defaultModels = defaultModels;
  dateRangeCondition(from, to) {
    return from || to
  ? { attendanceDate: { ...(from ? { [Op.gte]: from } : {}), ...(to ? { [Op.lte]: to } : {}) } }
  : {};
  }
  validateAttendanceLocationStoreBranchFindOne(StoreBranch, employee, transaction) {
    return StoreBranch.findOne({ where: { code: employee.branchCode, active: true }, transaction });
  }
  getEmployeeForUserHREmployeeFindOne(HREmployee, userId, transaction) {
    return HREmployee.findOne({
      where: { userId, status: 'active' },
      transaction,
      ...(transaction ? { lock: transaction.LOCK.UPDATE } : {})
    });
  }
  getEffectivePayrollRulesHRPayrollRuleFindOne(HRPayrollRule, payrollMonth, transaction) {
    return HRPayrollRule.findOne({
      where: {
        effectiveFrom: { [Op.lte]: payrollMonth },
        [Op.or]: [{ effectiveTo: null }, { effectiveTo: { [Op.gte]: payrollMonth } }]
      },
      order: [['effectiveFrom', 'DESC']],
      transaction,
      ...(transaction ? { lock: transaction.LOCK.UPDATE } : {})
    });
  }
  listEmployeesCondition(status, search) {
    return {
        ...(status === 'all' ? {} : { status }),
        ...(search ? {
          [Op.or]: [
            { employeeCode: { [Op.iLike]: `%${search}%` } },
            { fullName: { [Op.iLike]: `%${search}%` } },
            { department: { [Op.iLike]: `%${search}%` } },
            { jobTitle: { [Op.iLike]: `%${search}%` } },
            { email: { [Op.iLike]: `%${search}%` } }
          ]
        } : {})
      };
  }
  listEmployeesHREmployeeFindAndCountAll(HREmployee, where, User, pageOptions, page, limit) {
    return HREmployee.findAndCountAll({
        where,
        include: [{ model: User, as: 'account', attributes: ['id', 'email', 'role'], required: false }],
        order: [['fullName', 'ASC']],
        ...pageOptions({ page, limit })
      });
  }
  createEmployeeHREmployeeFindOne(HREmployee, input) {
    return HREmployee.findOne({ where: { userId: input.userId } });
  }
  createEmployeeUserFindByPk(User, input) {
    return User.findByPk(input.userId);
  }
  createEmployeeHREmployeeCreate(HREmployee, idGenerator, input) {
    return HREmployee.create({ id: idGenerator(), ...input });
  }
  updateEmployeeHREmployeeFindByPk(HREmployee, id, transaction) {
    return HREmployee.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
  }
  updateEmployeeHREmployeeFindOne(HREmployee, input, transaction) {
    return HREmployee.findOne({ where: { userId: input.userId }, transaction });
  }
  updateEmployeeUserFindByPk(User, input, transaction) {
    return User.findByPk(input.userId, { transaction });
  }
  listShiftsHRShiftTemplateFindAll(HRShiftTemplate) {
    return HRShiftTemplate.findAll({ order: [['startTime', 'ASC'], ['name', 'ASC']] });
  }
  createShiftHRShiftTemplateCreate(HRShiftTemplate, idGenerator, input) {
    return HRShiftTemplate.create({ id: idGenerator(), ...input });
  }
  assignShiftHREmployeeFindByPk2(HREmployee, input, transaction) {
    return HREmployee.findByPk(input.employeeId, { transaction, lock: transaction.LOCK.UPDATE });
  }
  assignShiftHRShiftTemplateFindByPk(HRShiftTemplate, input, transaction) {
    return HRShiftTemplate.findByPk(input.shiftId, { transaction, lock: transaction.LOCK.UPDATE });
  }
  assignShiftHRShiftAssignmentFindOrCreate(HRShiftAssignment, employee, input, idGenerator, actorId, transaction) {
    return HRShiftAssignment.findOrCreate({
          where: { employeeId: employee.id, workDate: input.workDate },
          defaults: { id: idGenerator(), ...input, assignedBy: actorId },
          transaction,
          lock: transaction.LOCK.UPDATE
        });
  }
  listAttendanceHRAttendanceRecordFindAndCountAll(HRAttendanceRecord, dateRange, from, to, status, HREmployee, HRShiftAssignment, HRShiftTemplate, pageOptions, page, limit) {
    return HRAttendanceRecord.findAndCountAll({
        where: {
          ...dateRange({ from, to }),
          ...(status && status !== 'all' ? { status } : {})
        },
        include: [
          { model: HREmployee, as: 'employee', attributes: ['id', 'employeeCode', 'fullName', 'department'] },
          {
            model: HRShiftAssignment,
            as: 'shiftAssignment',
            include: [{ model: HRShiftTemplate, as: 'shift', attributes: ['name', 'startTime', 'endTime'] }],
            required: false
          }
        ],
        order: [['attendanceDate', 'DESC'], ['createdAt', 'DESC']],
        ...pageOptions({ page, limit }),
        distinct: true
      });
  }
  listMyAttendanceHRAttendanceRecordFindAndCountAll(HRAttendanceRecord, employee, dateRange, from, to, pageOptions, page, limit) {
    return HRAttendanceRecord.findAndCountAll({
        where: {
          employeeId: employee.id,
          ...dateRange({ from, to })
        },
        order: [['attendanceDate', 'DESC']],
        ...pageOptions({ page, limit })
      });
  }
  checkInHRShiftAssignmentFindOne(HRShiftAssignment, employee, workDate, HRShiftTemplate, transaction) {
    return HRShiftAssignment.findOne({
          where: { employeeId: employee.id, workDate },
          include: [{ model: HRShiftTemplate, as: 'shift' }],
          transaction,
          // Lock only the assignment row: PostgreSQL rejects a plain FOR UPDATE on the nullable side of the
          // LEFT JOIN to the shift template, which made every self-service check-in fail.
          lock: { level: transaction.LOCK.UPDATE, of: HRShiftAssignment }
        });
  }
  checkInHRAttendanceRecordFindOne(HRAttendanceRecord, employee, workDate, transaction) {
    return HRAttendanceRecord.findOne({
          where: { employeeId: employee.id, attendanceDate: workDate },
          transaction,
          lock: transaction.LOCK.UPDATE
        });
  }
  checkInHRAttendanceRecordCreate(HRAttendanceRecord, idGenerator, employee, workDate, values, transaction) {
    return HRAttendanceRecord.create({
          id: idGenerator(), employeeId: employee.id, attendanceDate: workDate, ...values
        }, { transaction });
  }
  checkOutHRAttendanceRecordFindOne2(HRAttendanceRecord, employee, previousDate, workDate, transaction) {
    return HRAttendanceRecord.findOne({
          where: {
            employeeId: employee.id,
            attendanceDate: { [Op.in]: [previousDate(workDate), workDate] },
            checkInAt: { [Op.ne]: null },
            checkOutAt: null
          },
          order: [['attendanceDate', 'DESC']],
          transaction,
          lock: transaction.LOCK.UPDATE
        });
  }
  adjustAttendanceHREmployeeFindByPk3(HREmployee, input, transaction) {
    return HREmployee.findByPk(input.employeeId, { transaction, lock: transaction.LOCK.UPDATE });
  }
  adjustAttendanceHRAttendanceRecordFindOrCreate(HRAttendanceRecord, employee, input, idGenerator, actorId, transaction) {
    return HRAttendanceRecord.findOrCreate({
          where: { employeeId: employee.id, attendanceDate: input.attendanceDate },
          defaults: {
            id: idGenerator(), ...input, source: 'admin', approvedBy: actorId
          },
          transaction,
          lock: transaction.LOCK.UPDATE
        });
  }
  listLeavePoliciesHRLeavePolicyFindAll(HRLeavePolicy, activeOnly) {
    return HRLeavePolicy.findAll({
        where: activeOnly ? { active: true } : {},
        order: [['name', 'ASC']]
      });
  }
  createLeavePolicyHRLeavePolicyCreate(HRLeavePolicy, idGenerator, input) {
    return HRLeavePolicy.create({ id: idGenerator(), ...input });
  }
  listLeaveRequestsHRLeaveRequestFindAndCountAll(HRLeaveRequest, employee, status, HREmployee, HRLeavePolicy, pageOptions, page, limit) {
    return HRLeaveRequest.findAndCountAll({
        where: {
          ...(employee ? { employeeId: employee.id } : {}),
          ...(status === 'all' ? {} : { status })
        },
        include: [
          { model: HREmployee, as: 'employee', attributes: ['id', 'employeeCode', 'fullName', 'department'] },
          { model: HRLeavePolicy, as: 'policy', attributes: ['id', 'code', 'name', 'paid', 'annualQuotaDays'] }
        ],
        order: [['createdAt', 'DESC']],
        ...pageOptions({ page, limit }),
        distinct: true
      });
  }
  createLeaveRequestHRLeavePolicyFindByPk(HRLeavePolicy, input, transaction) {
    return HRLeavePolicy.findByPk(input.policyId, { transaction, lock: transaction.LOCK.UPDATE });
  }
  createLeaveRequestHRLeaveRequestFindOne(HRLeaveRequest, employee, input, transaction) {
    return HRLeaveRequest.findOne({
          where: {
            employeeId: employee.id,
            status: { [Op.in]: ['pending', 'approved'] },
            startDate: { [Op.lte]: input.endDate },
            endDate: { [Op.gte]: input.startDate }
          },
          transaction,
          lock: transaction.LOCK.UPDATE
        });
  }
  createLeaveRequestHRLeaveRequestSum(HRLeaveRequest, employee, policy, yearStart, yearEnd, transaction) {
    return HRLeaveRequest.sum('requestedDays', {
            where: {
              employeeId: employee.id,
              policyId: policy.id,
              status: 'approved',
              startDate: { [Op.gte]: yearStart, [Op.lte]: yearEnd }
            },
            transaction
          });
  }
  createLeaveRequestHRLeaveRequestCreate(HRLeaveRequest, idGenerator, employee, input, transaction) {
    return HRLeaveRequest.create({
          id: idGenerator(), employeeId: employee.id, ...input, status: 'pending'
        }, { transaction });
  }
  decideLeaveRequestHRLeaveRequestFindByPk(HRLeaveRequest, id, HREmployee, transaction) {
    return HRLeaveRequest.findByPk(id, {
          include: [{ model: HREmployee, as: 'employee' }],
          transaction,
          lock: transaction.LOCK.UPDATE
        });
  }
  createOvertimeRequestHROvertimeRequestCreate(HROvertimeRequest, idGenerator, employee, input) {
    return HROvertimeRequest.create({
        id: idGenerator(), employeeId: employee.id, ...input, status: 'pending'
      });
  }
  listOvertimeRequestsHROvertimeRequestFindAndCountAll(HROvertimeRequest, employee, status, HREmployee, pageOptions, page, limit) {
    return HROvertimeRequest.findAndCountAll({
        where: {
          ...(employee ? { employeeId: employee.id } : {}),
          ...(status === 'all' ? {} : { status })
        },
        include: [{ model: HREmployee, as: 'employee', attributes: ['id', 'employeeCode', 'fullName', 'department'] }],
        order: [['workDate', 'DESC']],
        ...pageOptions({ page, limit })
      });
  }
  decideOvertimeRequestHROvertimeRequestFindByPk(HROvertimeRequest, id, HREmployee, transaction) {
    return HROvertimeRequest.findByPk(id, {
          include: [{ model: HREmployee, as: 'employee' }],
          transaction,
          lock: transaction.LOCK.UPDATE
        });
  }
  listPayrollRulesHRPayrollRuleFindAll(HRPayrollRule) {
    return HRPayrollRule.findAll({ order: [['effectiveFrom', 'DESC']] });
  }
  createPayrollRulesHRPayrollRuleFindAll(HRPayrollRule, transaction) {
    return HRPayrollRule.findAll({ transaction, lock: transaction.LOCK.UPDATE });
  }
  createPayrollRulesHRPayrollRuleCreate(HRPayrollRule, idGenerator, input, actorId, transaction) {
    return HRPayrollRule.create({
          id: idGenerator(), ...input, createdBy: actorId
        }, { transaction });
  }
  listPayrollRunsHRPayrollRunFindAndCountAll(HRPayrollRun, pageOptions, page, limit) {
    return HRPayrollRun.findAndCountAll({
        order: [['payrollMonth', 'DESC']],
        ...pageOptions({ page, limit }),
        distinct: true
      });
  }
  getPayrollRunHRPayrollRunFindByPk(HRPayrollRun, id, HRPayrollLine, HREmployee) {
    return HRPayrollRun.findByPk(id, {
        include: [{
          model: HRPayrollLine,
          as: 'lines',
          include: [{ model: HREmployee, as: 'employee', attributes: ['id', 'employeeCode', 'fullName', 'department'] }]
        }]
      });
  }
  createPayrollRunHRPayrollRunFindOne(HRPayrollRun, payrollMonth, transaction) {
    return HRPayrollRun.findOne({ where: { payrollMonth }, transaction, lock: transaction.LOCK.UPDATE });
  }
  createPayrollRunHREmployeeFindAll(HREmployee, transaction) {
    return HREmployee.findAll({
          where: { status: 'active' },
          order: [['employeeCode', 'ASC']],
          transaction,
          lock: transaction.LOCK.UPDATE
        });
  }
  createPayrollRunCondition(HRShiftAssignment, employeeIds, startDate, endDate, transaction, HRAttendanceRecord, HRLeaveRequest, HRLeavePolicy, HROvertimeRequest, HREmployeePayrollComponent, payrollMonth) {
    return [
              HRShiftAssignment.findAll({
                where: { employeeId: { [Op.in]: employeeIds }, workDate: { [Op.between]: [startDate, endDate] } },
                transaction
              }),
              HRAttendanceRecord.findAll({
                where: { employeeId: { [Op.in]: employeeIds }, attendanceDate: { [Op.between]: [startDate, endDate] } },
                transaction
              }),
              HRLeaveRequest.findAll({
                where: {
                  employeeId: { [Op.in]: employeeIds }, status: 'approved',
                  startDate: { [Op.lte]: endDate }, endDate: { [Op.gte]: startDate }
                },
                include: [{ model: HRLeavePolicy, as: 'policy', attributes: ['paid'] }],
                transaction
              }),
              HROvertimeRequest.findAll({
                where: { employeeId: { [Op.in]: employeeIds }, status: 'approved', workDate: { [Op.between]: [startDate, endDate] } },
                transaction
              }),
              HREmployeePayrollComponent.findAll({
                where: {
                  employeeId: { [Op.in]: employeeIds },
                  active: true,
                  effectiveFrom: { [Op.lte]: payrollMonth },
                  [Op.or]: [{ effectiveTo: null }, { effectiveTo: { [Op.gte]: payrollMonth } }]
                },
                transaction
              })
            ];
  }
  createPayrollRunHRPayrollRunFindAll(HRPayrollRun, yearStart, previousMonthEnd, HRPayrollLine, employeeIds, transaction) {
    return HRPayrollRun.findAll({
              where: {
                payrollMonth: { [Op.between]: [yearStart, previousMonthEnd.toISOString().slice(0, 10)] },
                status: 'approved'
              },
              include: [{
                model: HRPayrollLine,
                as: 'lines',
                where: { employeeId: { [Op.in]: employeeIds } },
                required: true,
                attributes: ['employeeId', 'pph21', 'details']
              }],
              transaction
            });
  }
  createPayrollRunHRPayrollRunCreate(HRPayrollRun, idGenerator, payrollMonth, rules, lines, grossTotal, deductionTotal, actorId, transaction) {
    return HRPayrollRun.create({
          id: idGenerator(),
          payrollMonth,
          status: 'draft',
          rulesSnapshot: rules,
          employeeCount: lines.length,
          grossTotal,
          deductionTotal,
          netTotal: lines.reduce((sum, line) => sum + line.netPay, 0),
          preparedBy: actorId
        }, { transaction });
  }
  createPayrollRunHRPayrollLineBulkCreate(HRPayrollLine, lines, run, transaction) {
    return HRPayrollLine.bulkCreate(lines.map((line) => ({ ...line, payrollRunId: run.id })), { transaction });
  }
  createPayrollRunHRPayrollRunFindByPk(HRPayrollRun, run, HRPayrollLine, HREmployee, transaction) {
    return HRPayrollRun.findByPk(run.id, {
          include: [{
            model: HRPayrollLine,
            as: 'lines',
            include: [{ model: HREmployee, as: 'employee', attributes: ['id', 'employeeCode', 'fullName'] }]
          }],
          transaction
        });
  }
  approvePayrollRunHRPayrollRunFindByPk2(HRPayrollRun, id, transaction) {
    return HRPayrollRun.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
  }
  approvePayrollRunHRPayrollLineFindAll(HRPayrollLine, run, transaction) {
    return HRPayrollLine.findAll({ where: { payrollRunId: run.id }, transaction, lock: transaction.LOCK.UPDATE });
  }
  approvePayrollRunHRPayrollRunFindByPk3(HRPayrollRun, run, HRPayrollLine, transaction) {
    return HRPayrollRun.findByPk(run.id, {
          include: [{ model: HRPayrollLine, as: 'lines' }],
          transaction
        });
  }
  listMyPayslipsHRPayrollLineFindAndCountAll(HRPayrollLine, employee, HRPayrollRun, pageOptions, page, limit) {
    return HRPayrollLine.findAndCountAll({
        where: { employeeId: employee.id },
        include: [{
          model: HRPayrollRun,
          as: 'run',
          where: { status: 'approved' },
          attributes: ['id', 'payrollMonth', 'approvedAt']
        }],
        order: [[{ model: HRPayrollRun, as: 'run' }, 'payrollMonth', 'DESC']],
        ...pageOptions({ page, limit })
      });
  }
  listKpiReviewsHRKpiReviewFindAndCountAll(HRKpiReview, employee, status, HREmployee, pageOptions, page, limit) {
    return HRKpiReview.findAndCountAll({
        where: {
          ...(employee ? { employeeId: employee.id } : {}),
          ...(status === 'all' ? {} : { status })
        },
        include: [{ model: HREmployee, as: 'employee', attributes: ['id', 'employeeCode', 'fullName', 'department'] }],
        order: [['periodStart', 'DESC']],
        ...pageOptions({ page, limit }),
        distinct: true
      });
  }
  createKpiReviewHREmployeeFindByPk4(HREmployee, input, transaction) {
    return HREmployee.findByPk(input.employeeId, { transaction, lock: transaction.LOCK.UPDATE });
  }
  createKpiReviewHRKpiReviewCreate(HRKpiReview, idGenerator, input, weightedScore, actorId, transaction) {
    return HRKpiReview.create({
          id: idGenerator(),
          ...input,
          score: weightedScore.toFixed(2),
          status: 'submitted',
          createdBy: actorId
        }, { transaction });
  }
  approveKpiReviewHRKpiReviewFindByPk(HRKpiReview, id, HREmployee, transaction) {
    return HRKpiReview.findByPk(id, {
          include: [{ model: HREmployee, as: 'employee' }],
          transaction,
          lock: transaction.LOCK.UPDATE
        });
  }
  listJobOpeningsHRJobOpeningFindAndCountAll(HRJobOpening, status, search, pageOptions, page, limit) {
    return HRJobOpening.findAndCountAll({
        where: {
          ...(status === 'all' ? {} : { status }),
          ...(search ? {
            [Op.or]: [
              { title: { [Op.iLike]: `%${search}%` } },
              { department: { [Op.iLike]: `%${search}%` } }
            ]
          } : {})
        },
        order: [['openingDate', 'DESC'], ['createdAt', 'DESC']],
        ...pageOptions({ page, limit })
      });
  }
  createJobOpeningHRJobOpeningCreate(HRJobOpening, idGenerator, input, actorId) {
    return HRJobOpening.create({ id: idGenerator(), ...input, createdBy: actorId });
  }
  listCandidatesHRCandidateFindAndCountAll(HRCandidate, stage, openingId, search, HRJobOpening, pageOptions, page, limit) {
    return HRCandidate.findAndCountAll({
        where: {
          ...(stage === 'all' ? {} : { stage }),
          ...(openingId ? { openingId } : {}),
          ...(search ? {
            [Op.or]: [
              { fullName: { [Op.iLike]: `%${search}%` } },
              { email: { [Op.iLike]: `%${search}%` } }
            ]
          } : {})
        },
        include: [{ model: HRJobOpening, as: 'opening', attributes: ['id', 'title', 'department'], required: false }],
        order: [['appliedAt', 'DESC']],
        ...pageOptions({ page, limit }),
        distinct: true
      });
  }
  createCandidateHRJobOpeningFindByPk(HRJobOpening, input) {
    return HRJobOpening.findByPk(input.openingId);
  }
  createCandidateHRCandidateCreate(HRCandidate, idGenerator, input) {
    return HRCandidate.create({ id: idGenerator(), ...input });
  }
  updateCandidateHRCandidateFindByPk(HRCandidate, id) {
    return HRCandidate.findByPk(id);
  }
  listLifecycleTasksHRLifecycleTaskFindAndCountAll(HRLifecycleTask, lifecycleType, status, HREmployee, pageOptions, page, limit) {
    return HRLifecycleTask.findAndCountAll({
        where: {
          ...(lifecycleType === 'all' ? {} : { lifecycleType }),
          ...(status === 'all' ? {} : { status })
        },
        include: [{ model: HREmployee, as: 'employee', attributes: ['id', 'employeeCode', 'fullName', 'department'] }],
        order: [['dueDate', 'ASC'], ['createdAt', 'DESC']],
        ...pageOptions({ page, limit }),
        distinct: true
      });
  }
  createLifecycleTaskHREmployeeFindByPk(HREmployee, input) {
    return HREmployee.findByPk(input.employeeId);
  }
  createLifecycleTaskUserFindByPk(User, input) {
    return User.findByPk(input.assignedTo);
  }
  createLifecycleTaskHRLifecycleTaskCreate(HRLifecycleTask, idGenerator, input, actorId) {
    return HRLifecycleTask.create({
        id: idGenerator(), ...input, createdBy: actorId, status: 'pending'
      });
  }
  updateLifecycleTaskHRLifecycleTaskFindByPk(HRLifecycleTask, id) {
    return HRLifecycleTask.findByPk(id);
  }
  listEmployeeDocumentsHREmployeeDocumentFindAndCountAll(HREmployeeDocument, employeeId, status, HREmployee, pageOptions, page, limit) {
    return HREmployeeDocument.findAndCountAll({
        where: {
          ...(employeeId ? { employeeId } : {}),
          ...(status === 'all' ? {} : { status })
        },
        include: [{ model: HREmployee, as: 'employee', attributes: ['id', 'employeeCode', 'fullName', 'department'] }],
        order: [['expiryDate', 'ASC'], ['createdAt', 'DESC']],
        ...pageOptions({ page, limit }),
        distinct: true
      });
  }
  createEmployeeDocumentHREmployeeFindByPk(HREmployee, input) {
    return HREmployee.findByPk(input.employeeId);
  }
  createEmployeeDocumentHREmployeeDocumentCreate(HREmployeeDocument, idGenerator, input, actorId) {
    return HREmployeeDocument.create({
        id: idGenerator(), ...input, status: 'active', createdBy: actorId
      });
  }
  getEmployeeDocumentFileHREmployeeDocumentFindByPk(HREmployeeDocument, id) {
    return HREmployeeDocument.findByPk(id);
  }
  archiveEmployeeDocumentHREmployeeDocumentFindByPk(HREmployeeDocument, id) {
    return HREmployeeDocument.findByPk(id);
  }
  listTrainingProgramsHRTrainingProgramFindAndCountAll(HRTrainingProgram, active, pageOptions, page, limit) {
    return HRTrainingProgram.findAndCountAll({
        where: active === undefined ? {} : { active },
        order: [['startDate', 'DESC'], ['createdAt', 'DESC']],
        ...pageOptions({ page, limit })
      });
  }
  createTrainingProgramHRTrainingProgramCreate(HRTrainingProgram, idGenerator, input, actorId) {
    return HRTrainingProgram.create({ id: idGenerator(), ...input, createdBy: actorId });
  }
  listTrainingEnrollmentsHRTrainingEnrollmentFindAndCountAll(HRTrainingEnrollment, status, HRTrainingProgram, HREmployee, pageOptions, page, limit) {
    return HRTrainingEnrollment.findAndCountAll({
        where: status === 'all' ? {} : { status },
        include: [
          { model: HRTrainingProgram, as: 'program', attributes: ['id', 'title', 'provider'] },
          { model: HREmployee, as: 'employee', attributes: ['id', 'employeeCode', 'fullName', 'department'] }
        ],
        order: [['createdAt', 'DESC']],
        ...pageOptions({ page, limit }),
        distinct: true
      });
  }
  createTrainingEnrollmentHREmployeeFindByPk(HREmployee, input) {
    return HREmployee.findByPk(input.employeeId);
  }
  createTrainingEnrollmentHRTrainingProgramFindByPk(HRTrainingProgram, input) {
    return HRTrainingProgram.findByPk(input.programId);
  }
  createTrainingEnrollmentHRTrainingEnrollmentFindOne(HRTrainingEnrollment, employee, program) {
    return HRTrainingEnrollment.findOne({
        where: { employeeId: employee.id, programId: program.id }
      });
  }
  createTrainingEnrollmentHRTrainingEnrollmentCreate(HRTrainingEnrollment, idGenerator, input, actorId) {
    return HRTrainingEnrollment.create({
        id: idGenerator(), ...input, status: 'planned', createdBy: actorId
      });
  }
  updateTrainingEnrollmentHRTrainingEnrollmentFindByPk(HRTrainingEnrollment, id) {
    return HRTrainingEnrollment.findByPk(id);
  }
  getReportsCondition(HREmployee, HRAttendanceRecord, HRLeaveRequest, HRPayrollRun, HRCandidate, HRTrainingEnrollment) {
    return [
          HREmployee.count({ group: ['status'] }),
          HRAttendanceRecord.count({
            where: { attendanceDate: { [Op.gte]: new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10) } },
            group: ['status']
          }),
          HRLeaveRequest.count({ group: ['status'] }),
          HRPayrollRun.findAll({
            where: { status: 'approved' },
            attributes: ['payrollMonth', 'employeeCount', 'grossTotal', 'deductionTotal', 'netTotal'],
            order: [['payrollMonth', 'DESC']],
            limit: 12,
            raw: true
          }),
          HRCandidate.count({ group: ['stage'] }),
          HRTrainingEnrollment.count({ group: ['status'] })
        ];
  }
  listApprovalsHREmployeeFindOne(HREmployee, actorId) {
    return HREmployee.findOne({ where: { userId: actorId } });
  }
  listApprovalsCondition(HRLeaveRequest, actorEmployee, HREmployee, HROvertimeRequest, HRPayrollRun, actorId, HRKpiReview) {
    return [
        HRLeaveRequest.findAll({
          where: { status: 'pending', ...(actorEmployee ? { employeeId: { [Op.ne]: actorEmployee.id } } : {}) },
          include: [{ model: HREmployee, as: 'employee', attributes: ['fullName'] }],
          order: [['createdAt', 'ASC']],
          limit: 100
        }),
        HROvertimeRequest.findAll({
          where: { status: 'pending', ...(actorEmployee ? { employeeId: { [Op.ne]: actorEmployee.id } } : {}) },
          include: [{ model: HREmployee, as: 'employee', attributes: ['fullName'] }],
          order: [['createdAt', 'ASC']],
          limit: 100
        }),
        HRPayrollRun.findAll({
          where: { status: 'draft', preparedBy: { [Op.ne]: actorId } },
          order: [['payrollMonth', 'ASC']],
          limit: 100
        }),
        HRKpiReview.findAll({
          where: {
            status: 'submitted',
            createdBy: { [Op.ne]: actorId },
            ...(actorEmployee ? { employeeId: { [Op.ne]: actorEmployee.id } } : {})
          },
          include: [{ model: HREmployee, as: 'employee', attributes: ['fullName'] }],
          order: [['createdAt', 'ASC']],
          limit: 100
        })
      ];
  }
  listOrgStructureCondition(HROrgUnit, HREmployee, HRPosition, HREmployeeAssignment, today) {
    return [
        HROrgUnit.findAll({
          where: { active: true },
          include: [
            { model: HROrgUnit, as: 'parent', attributes: ['id', 'code', 'name'], required: false },
            { model: HREmployee, as: 'manager', attributes: ['id', 'employeeCode', 'fullName'], required: false }
          ],
          order: [['name', 'ASC']]
        }),
        HRPosition.findAll({ where: { active: true }, order: [['title', 'ASC']] }),
        HREmployeeAssignment.findAll({
          where: {
            effectiveFrom: { [Op.lte]: today },
            [Op.or]: [{ effectiveTo: null }, { effectiveTo: { [Op.gte]: today } }]
          },
          include: [
            { model: HREmployee, as: 'employee', attributes: ['id', 'employeeCode', 'fullName', 'department'], required: true },
            { model: HROrgUnit, as: 'orgUnit', attributes: ['id', 'code', 'name'], required: true },
            { model: HRPosition, as: 'position', attributes: ['id', 'code', 'title', 'grade'], required: true },
            { model: HREmployee, as: 'manager', attributes: ['id', 'employeeCode', 'fullName'], required: false }
          ],
          order: [['effectiveFrom', 'DESC']]
        })
      ];
  }
  createOrgUnitHROrgUnitFindByPk(HROrgUnit, input) {
    return HROrgUnit.findByPk(input.parentId);
  }
  createOrgUnitHREmployeeFindByPk(HREmployee, input) {
    return HREmployee.findByPk(input.managerEmployeeId);
  }
  createOrgUnitHROrgUnitCreate(HROrgUnit, idGenerator, input) {
    return HROrgUnit.create({ id: idGenerator(), ...input });
  }
  createPositionHRPositionCreate(HRPosition, idGenerator, input) {
    return HRPosition.create({ id: idGenerator(), ...input });
  }
  assignEmployeePositionHREmployeeFindByPk5(HREmployee, input, transaction) {
    return HREmployee.findByPk(input.employeeId, { transaction, lock: transaction.LOCK.UPDATE });
  }
  assignEmployeePositionHROrgUnitFindByPk(HROrgUnit, input, transaction) {
    return HROrgUnit.findByPk(input.orgUnitId, { transaction });
  }
  assignEmployeePositionHRPositionFindByPk(HRPosition, input, transaction) {
    return HRPosition.findByPk(input.positionId, { transaction });
  }
  assignEmployeePositionHREmployeeFindByPk6(HREmployee, input, transaction) {
    return HREmployee.findByPk(input.managerEmployeeId, { transaction });
  }
  assignEmployeePositionHREmployeeFindByPk7(HREmployee, input, transaction) {
    return HREmployee.findByPk(input.matrixManagerEmployeeId, { transaction });
  }
  assignEmployeePositionHREmployeeAssignmentFindAll(HREmployeeAssignment, employee, input, transaction) {
    return HREmployeeAssignment.findAll({
          where: {
            employeeId: employee.id,
            [Op.or]: [{ effectiveTo: null }, { effectiveTo: { [Op.gte]: input.effectiveFrom } }]
          },
          transaction,
          lock: transaction.LOCK.UPDATE
        });
  }
  assignEmployeePositionHREmployeeAssignmentCreate(HREmployeeAssignment, idGenerator, input, actorId, transaction) {
    return HREmployeeAssignment.create({
          id: idGenerator(), ...input, assignedBy: actorId
        }, { transaction });
  }
  getLeaveBalancesCondition(employee, HREmployee, HRLeavePolicy, HRLeaveRequest, yearStart, yearEnd) {
    return [
        employee ? [employee] : HREmployee.findAll({
          where: { status: 'active' },
          attributes: ['id', 'employeeCode', 'fullName', 'department', 'annualLeaveDays'],
          order: [['fullName', 'ASC']]
        }),
        HRLeavePolicy.findAll({ where: { active: true }, order: [['name', 'ASC']] }),
        HRLeaveRequest.findAll({
          where: {
            ...(employee ? { employeeId: employee.id } : {}),
            status: 'approved',
            startDate: { [Op.gte]: yearStart, [Op.lte]: yearEnd }
          },
          attributes: ['employeeId', 'policyId', 'requestedDays']
        })
      ];
  }
  getLeaveCalendarHRLeaveRequestFindAll(HRLeaveRequest, to, from, HREmployee, HRLeavePolicy) {
    return HRLeaveRequest.findAll({
        where: {
          status: 'approved',
          startDate: { [Op.lte]: to },
          endDate: { [Op.gte]: from }
        },
        include: [
          { model: HREmployee, as: 'employee', attributes: ['id', 'employeeCode', 'fullName', 'department'] },
          { model: HRLeavePolicy, as: 'policy', attributes: ['id', 'name', 'paid'] }
        ],
        order: [['startDate', 'ASC']]
      });
  }
  listExpenseClaimsHRExpenseClaimFindAndCountAll(HRExpenseClaim, employee, status, HREmployee, pageOptions, page, limit) {
    return HRExpenseClaim.findAndCountAll({
        where: {
          ...(employee ? { employeeId: employee.id } : {}),
          ...(status === 'all' ? {} : { status })
        },
        include: [{ model: HREmployee, as: 'employee', attributes: ['id', 'employeeCode', 'fullName', 'department'] }],
        order: [['createdAt', 'DESC']],
        ...pageOptions({ page, limit }),
        distinct: true
      });
  }
  createExpenseClaimHRExpenseClaimCreate(HRExpenseClaim, idGenerator, employee, input, fingerprint, transaction) {
    return HRExpenseClaim.create({ id: idGenerator(), employeeId: employee.id, ...input,
          branchCode: input.branchCode || employee.branchCode, costCenterCode: input.costCenterCode || employee.costCenterCode,
          duplicateFingerprint: fingerprint, status: 'pending' }, { transaction });
  }
  decideExpenseClaimHRExpenseClaimFindByPk(HRExpenseClaim, id, HREmployee, transaction) {
    return HRExpenseClaim.findByPk(id, {
          include: [{ model: HREmployee, as: 'employee' }],
          transaction,
          lock: transaction.LOCK.UPDATE
        });
  }
  decideExpenseClaimUserFindByPk2(User, actorId, transaction) {
    return User.findByPk(actorId, { transaction });
  }
  listKpiTemplatesHRKpiTemplateFindAll(HRKpiTemplate) {
    return HRKpiTemplate.findAll({ where: { active: true }, order: [['name', 'ASC']] });
  }
  createKpiTemplateHRKpiTemplateCreate(HRKpiTemplate, idGenerator, input, actorId) {
    return HRKpiTemplate.create({ id: idGenerator(), ...input, createdBy: actorId });
  }
  listDevelopmentPlansHRDevelopmentPlanFindAndCountAll(HRDevelopmentPlan, employee, status, HREmployee, pageOptions, page, limit) {
    return HRDevelopmentPlan.findAndCountAll({
        where: {
          ...(employee ? { employeeId: employee.id } : {}),
          ...(status === 'all' ? {} : { status })
        },
        include: [{ model: HREmployee, as: 'employee', attributes: ['id', 'employeeCode', 'fullName', 'department'] }],
        order: [['dueDate', 'ASC'], ['createdAt', 'DESC']],
        ...pageOptions({ page, limit }),
        distinct: true
      });
  }
  createDevelopmentPlanHREmployeeFindByPk(HREmployee, input) {
    return HREmployee.findByPk(input.employeeId);
  }
  createDevelopmentPlanHRDevelopmentPlanCreate(HRDevelopmentPlan, idGenerator, input, actorId) {
    return HRDevelopmentPlan.create({ id: idGenerator(), ...input, createdBy: actorId, status: 'planned' });
  }
  updateDevelopmentPlanHRDevelopmentPlanFindByPk(HRDevelopmentPlan, id) {
    return HRDevelopmentPlan.findByPk(id);
  }
  listPayrollComponentsHREmployeePayrollComponentFindAndCountAll(HREmployeePayrollComponent, employeeId, HREmployee, pageOptions, page, limit) {
    return HREmployeePayrollComponent.findAndCountAll({
        where: employeeId ? { employeeId } : {},
        include: [{ model: HREmployee, as: 'employee', attributes: ['id', 'employeeCode', 'fullName', 'department'] }],
        order: [['effectiveFrom', 'DESC'], ['createdAt', 'DESC']],
        ...pageOptions({ page, limit }),
        distinct: true
      });
  }
  createPayrollComponentHREmployeeFindByPk(HREmployee, input) {
    return HREmployee.findByPk(input.employeeId);
  }
  createPayrollComponentHREmployeePayrollComponentCreate(HREmployeePayrollComponent, idGenerator, input, actorId) {
    return HREmployeePayrollComponent.create({ id: idGenerator(), ...input, createdBy: actorId });
  }
  archivePayrollComponentHREmployeePayrollComponentFindByPk(HREmployeePayrollComponent, id) {
    return HREmployeePayrollComponent.findByPk(id);
  }
  savePayoutAccountHREmployeeFindByPk(HREmployee, employeeId, transaction) {
    return HREmployee.findByPk(employeeId, { transaction });
  }
  savePayoutAccountHREmployeePayoutAccountFindByPk(HREmployeePayoutAccount, employeeId, transaction) {
    return HREmployeePayoutAccount.findByPk(employeeId, { transaction, lock: Boolean(transaction) });
  }
  /** Creates the payout account or replaces its values; returns the stored account. */
  async savePayoutAccountHREmployeePayoutAccountFindOrCreate(HREmployeePayoutAccount, employeeId, values, transaction) {
    const [account, created] = await HREmployeePayoutAccount.findOrCreate({
        where: { employeeId },
        defaults: { employeeId, ...values }
      , transaction });
    if (!created) await account.update(values, { transaction });
    return account;
  }

  requestPayoutAccountChangeHREmployeeFindByPk(HREmployee, employeeId) {
    return HREmployee.findByPk(employeeId);
  }
  decidePayoutAccountChangeHREmployeePayoutAccountFindByPk(HREmployeePayoutAccount, request, transaction) {
    return HREmployeePayoutAccount.findByPk(request.employee_id, { transaction, lock: transaction.LOCK.UPDATE });
  }
  decidePayoutAccountChangeHREmployeePayoutAccountCreate(HREmployeePayoutAccount, request, values, transaction) {
    return HREmployeePayoutAccount.create({ employeeId: request.employee_id, ...values }, { transaction });
  }
  decidePayoutAccountChangeHREmployeeFindByPk8(HREmployee, request, transaction) {
    return HREmployee.findByPk(request.employee_id, { transaction });
  }
  decidePayoutAccountChangeUserNotificationCreate(UserNotification, idGenerator, employee, id, transaction) {
    return UserNotification.create({ id: idGenerator(), userId: employee.userId, category: 'approval',
          title: 'Rekening pembayaran diperbarui', body: 'Perubahan rekening gaji Anda telah disetujui.',
          data: { type: 'payout_account_approved', requestId: id } }, { transaction });
  }
  exportPayrollBankCsvHRPayrollRunFindByPk(HRPayrollRun, id, HRPayrollLine, HREmployee, HREmployeePayoutAccount) {
    return HRPayrollRun.findByPk(id, {
        include: [{
          model: HRPayrollLine,
          as: 'lines',
          include: [{
            model: HREmployee,
            as: 'employee',
            attributes: ['id', 'employeeCode', 'fullName', 'branchCode'],
            include: [{ model: HREmployeePayoutAccount, as: 'payoutAccount', required: false }]
          }]
        }]
      });
  }
  getPayrollTaxReportHRPayrollRunFindAll(HRPayrollRun, year, HRPayrollLine) {
    return HRPayrollRun.findAll({
        where: {
          status: 'approved',
          payrollMonth: { [Op.between]: [`${year}-01-01`, `${year}-12-01`] }
        },
        include: [{
          model: HRPayrollLine,
          as: 'lines',
          attributes: ['pph21', 'bpjsHealthEmployee', 'bpjsJhtEmployee', 'bpjsJpEmployee', 'bpjsEmployerTotal']
        }],
        order: [['payrollMonth', 'ASC']]
      });
  }
  listHrisAuditLogsAuditLogFindAndCountAll(AuditLog, pageOptions, page, limit) {
    return AuditLog.findAndCountAll({
        where: { path: { [Op.iLike]: '%/hris/%' } },
        attributes: ['id', 'userId', 'actorRole', 'action', 'resourceType', 'resourceId', 'method', 'path', 'statusCode', 'outcome', 'createdAt'],
        order: [['createdAt', 'DESC']],
        ...pageOptions({ page, limit })
      });
  }
}
