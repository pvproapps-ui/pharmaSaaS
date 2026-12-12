import { Router } from 'express';
import {
  myHr, checkIn, checkOut, getPayslip,
  dayAttendance, monthAttendance, markAttendance,
  hrEmployees, saveProfile,
  listAdvances, createAdvance, deleteAdvance, listAdjustments, createAdjustment, deleteAdjustment,
  listPayroll, generatePayroll, finalizePayslip, revertPayslip, payPayslip, deletePayslip,
} from '../controllers/hr.controller';
import { authorize, requireBranch, MANAGER_ROLES, ADMIN_ROLES } from '../middleware/auth.middleware';

/**
 * Mounted at /hr. Every employee: own attendance (check in/out) and payslips.
 * Managers: mark attendance. Admins: salary structure, advances, payroll.
 */
const router = Router();
router.use(requireBranch);

router.get('/me', myHr);
router.post('/me/check-in', checkIn);
router.post('/me/check-out', checkOut);
router.get('/payslips/:id', getPayslip);

router.get('/attendance', authorize(...MANAGER_ROLES), dayAttendance);
router.get('/attendance/month', authorize(...MANAGER_ROLES), monthAttendance);
router.put('/attendance', authorize(...MANAGER_ROLES), markAttendance);

const admin = authorize(...ADMIN_ROLES);
router.get('/employees', admin, hrEmployees);
router.put('/employees/:userId/profile', admin, saveProfile);
router.get('/advances', admin, listAdvances);
router.post('/advances', admin, createAdvance);
router.delete('/advances/:id', admin, deleteAdvance);
router.get('/adjustments', admin, listAdjustments);
router.post('/adjustments', admin, createAdjustment);
router.delete('/adjustments/:id', admin, deleteAdjustment);
router.get('/payroll', admin, listPayroll);
router.post('/payroll/generate', admin, generatePayroll);
router.post('/payslips/:id/finalize', admin, finalizePayslip);
router.post('/payslips/:id/revert', admin, revertPayslip);
router.post('/payslips/:id/pay', admin, payPayslip);
router.delete('/payslips/:id', admin, deletePayslip);

export default router;
