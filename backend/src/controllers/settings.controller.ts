import { Prisma } from '@prisma/client';
import { sanitizeSlabs, readSlabs, DEFAULT_DISCOUNT_SLABS } from '../utils/discountSlabs';
import { Response, NextFunction } from 'express';
import { prisma } from '../lib/prisma';
import { AppError } from '../middleware/error.middleware';
import { AuthRequest } from '../middleware/auth.middleware';
import { getBranchId } from '../utils/branch.utils';


export const getSettings = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const [settings, branch] = await Promise.all([
      prisma.branchSettings.findUnique({ where: { branchId } }),
      prisma.branch.findUnique({ where: { id: branchId }, select: { gstNumber: true, drugLicenseNo: true, stateCode: true, panNumber: true } }),
    ]);
    if (!settings) return next(new AppError(404, 'Settings not found'));
    // Merge branch compliance fields into settings response so frontend gets them in one call
    const data = { ...settings, ...branch, discountSlabs: readSlabs(settings.discountSlabs), defaultDiscountSlabs: DEFAULT_DISCOUNT_SLABS };
    return res.json({ success: true, data });
  } catch (err) {
    return next(err);
  }
};

export const updateSettings = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const {
      siteName, siteTitle, description, copyright, contact, email, address, currency, symbol,
      gstNumber, drugLicenseNo, stateCode, panNumber,
    } = req.body;

    const logoFilename = req.file ? req.file.filename : undefined;

    const settings = await prisma.branchSettings.upsert({
      where: { branchId },
      update: {
        siteName,
        siteTitle,
        description,
        copyright,
        contact,
        email,
        address,
        currency,
        symbol,
        ...(logoFilename && { logo: logoFilename }),
      },
      create: {
        branchId,
        siteName: siteName || 'Pharmacy',
        siteTitle,
        description,
        copyright,
        contact,
        email,
        address,
        currency: currency || 'INR',
        symbol: symbol || '₹',
        logo: logoFilename ?? null,
      },
    });

    // Sync logo + compliance fields to Branch record
    const branchUpdate: Record<string, unknown> = {};
    if (logoFilename) branchUpdate.logo = logoFilename;
    if (gstNumber !== undefined) branchUpdate.gstNumber = gstNumber || null;
    if (drugLicenseNo !== undefined) branchUpdate.drugLicenseNo = drugLicenseNo || null;
    if (stateCode !== undefined) branchUpdate.stateCode = stateCode || null;
    if (panNumber !== undefined) branchUpdate.panNumber = panNumber || null;
    if (Object.keys(branchUpdate).length > 0) {
      await prisma.branch.update({ where: { id: branchId }, data: branchUpdate });
    }

    return res.json({ success: true, data: settings });
  } catch (err) {
    return next(err);
  }
};

export const updateReceiptSettings = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const {
      receiptPaperSize, receiptShowLogo, receiptShowAddress, receiptShowContact,
      receiptShowEmail, receiptShowMRP, receiptShowDiscount, receiptShowTax,
      receiptTaxLabel, receiptShowPatient, receiptShowDoctor, receiptHeaderText,
      receiptFooterText, receiptShowSignature, receiptSignatureLabel, receiptCopies,
      // GST settings
      enableGst, gstType, gstNumber,
      // Notification settings
      notifyLowStock, notifyExpiry, lowStockThreshold, expiryAlertDays, notifyEmail,
      // Controls
      maxDiscountPercent, requirePrescription,
      // Purchase planning
      purchaseBudget, safetyStockDays, coverDays,
      // Loyalty and reminders
      loyaltyEnabled, loyaltyEarnPer100, loyaltyPointValue, loyaltyMinRedeem, reminderMaxPerWeek,
      // Category discount slabs
      autoDiscountEnabled, discountSlabs,
    } = req.body;

    let slabs: ReturnType<typeof sanitizeSlabs> | null | undefined;
    if (discountSlabs === null) slabs = null;
    else if (discountSlabs !== undefined) {
      try { slabs = sanitizeSlabs(discountSlabs); } catch (e) { return next(new AppError(400, (e as Error).message)); }
    }

    const toBool = (v: unknown) => v === true || v === 'true' || v === 1 || v === '1';

    const settings = await prisma.branchSettings.upsert({
      where: { branchId },
      update: {
        ...(receiptPaperSize !== undefined && { receiptPaperSize }),
        ...(receiptShowLogo !== undefined && { receiptShowLogo: toBool(receiptShowLogo) }),
        ...(receiptShowAddress !== undefined && { receiptShowAddress: toBool(receiptShowAddress) }),
        ...(receiptShowContact !== undefined && { receiptShowContact: toBool(receiptShowContact) }),
        ...(receiptShowEmail !== undefined && { receiptShowEmail: toBool(receiptShowEmail) }),
        ...(receiptShowMRP !== undefined && { receiptShowMRP: toBool(receiptShowMRP) }),
        ...(receiptShowDiscount !== undefined && { receiptShowDiscount: toBool(receiptShowDiscount) }),
        ...(receiptShowTax !== undefined && { receiptShowTax: toBool(receiptShowTax) }),
        ...(receiptTaxLabel !== undefined && { receiptTaxLabel }),
        ...(receiptShowPatient !== undefined && { receiptShowPatient: toBool(receiptShowPatient) }),
        ...(receiptShowDoctor !== undefined && { receiptShowDoctor: toBool(receiptShowDoctor) }),
        ...(receiptHeaderText !== undefined && { receiptHeaderText }),
        ...(receiptFooterText !== undefined && { receiptFooterText }),
        ...(receiptShowSignature !== undefined && { receiptShowSignature: toBool(receiptShowSignature) }),
        ...(receiptSignatureLabel !== undefined && { receiptSignatureLabel }),
        ...(receiptCopies !== undefined && { receiptCopies: parseInt(receiptCopies) || 1 }),
        // GST
        ...(enableGst !== undefined && { enableGst: toBool(enableGst) }),
        ...(gstType !== undefined && { gstType }),
        ...(gstNumber !== undefined && { gstNumber: gstNumber || null }),
        // Notifications
        ...(notifyLowStock !== undefined && { notifyLowStock: toBool(notifyLowStock) }),
        ...(notifyExpiry !== undefined && { notifyExpiry: toBool(notifyExpiry) }),
        ...(lowStockThreshold !== undefined && { lowStockThreshold: parseInt(lowStockThreshold) || 10 }),
        ...(expiryAlertDays !== undefined && { expiryAlertDays: parseInt(expiryAlertDays) || 30 }),
        ...(notifyEmail !== undefined && { notifyEmail: notifyEmail || null }),
        // Controls
        ...(maxDiscountPercent !== undefined && {
          maxDiscountPercent: maxDiscountPercent === '' || maxDiscountPercent === null ? null : Math.min(100, Math.max(0, Number(maxDiscountPercent) || 0)),
        }),
        ...(requirePrescription !== undefined && { requirePrescription: toBool(requirePrescription) }),
        ...(purchaseBudget !== undefined && { purchaseBudget: purchaseBudget === '' || purchaseBudget === null ? null : Math.max(0, Number(purchaseBudget) || 0) }),
        ...(safetyStockDays !== undefined && { safetyStockDays: Math.min(90, Math.max(0, parseInt(safetyStockDays) || 0)) }),
        ...(coverDays !== undefined && { coverDays: Math.min(180, Math.max(7, parseInt(coverDays) || 30)) }),
        ...(loyaltyEnabled !== undefined && { loyaltyEnabled: toBool(loyaltyEnabled) }),
        ...(loyaltyEarnPer100 !== undefined && { loyaltyEarnPer100: Math.min(100, Math.max(0, Number(loyaltyEarnPer100) || 0)) }),
        ...(loyaltyPointValue !== undefined && { loyaltyPointValue: Math.min(100, Math.max(0, Number(loyaltyPointValue) || 0)) }),
        ...(loyaltyMinRedeem !== undefined && { loyaltyMinRedeem: Math.max(1, parseInt(loyaltyMinRedeem) || 1) }),
        ...(reminderMaxPerWeek !== undefined && { reminderMaxPerWeek: Math.min(7, Math.max(0, parseInt(reminderMaxPerWeek) || 0)) }),
        ...(autoDiscountEnabled !== undefined && { autoDiscountEnabled: toBool(autoDiscountEnabled) }),
        ...(slabs !== undefined && { discountSlabs: slabs === null ? Prisma.DbNull : (slabs as unknown as Prisma.InputJsonValue) }),
      },
      create: {
        branchId,
        siteName: 'Pharmacy',
        currency: 'INR',
        symbol: '₹',
        receiptPaperSize: receiptPaperSize || '80mm',
      },
    });

    return res.json({ success: true, data: settings });
  } catch (err) {
    return next(err);
  }
};

// Banks
export const getBanks = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const banks = await prisma.bank.findMany({ where: { branchId }, orderBy: { name: 'asc' } });
    return res.json({ success: true, data: banks });
  } catch (err) {
    return next(err);
  }
};

export const createBank = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const { name, accountName, accountNumber, bankBranch } = req.body;
    const bank = await prisma.bank.create({ data: { branchId, name, accountName, accountNumber, bankBranch } });
    return res.status(201).json({ success: true, data: bank });
  } catch (err) {
    return next(err);
  }
};

export const updateBank = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const existing = await prisma.bank.findFirst({ where: { id: req.params.id, branchId } });
    if (!existing) return next(new AppError(404, 'Bank not found'));
    const bank = await prisma.bank.update({ where: { id: req.params.id }, data: req.body });
    return res.json({ success: true, data: bank });
  } catch (err) {
    return next(err);
  }
};

export const deleteBank = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const existing = await prisma.bank.findFirst({ where: { id: req.params.id, branchId } });
    if (!existing) return next(new AppError(404, 'Bank not found'));
    await prisma.bank.delete({ where: { id: req.params.id } });
    return res.json({ success: true, message: 'Bank deleted' });
  } catch (err) {
    return next(err);
  }
};

// Racks
export const getRacks = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const racks = await prisma.rack.findMany({
      where: { branchId },
      include: { _count: { select: { medicines: true } } },
      orderBy: { rowName: 'asc' },
    });
    return res.json({ success: true, data: racks });
  } catch (err) {
    return next(err);
  }
};

export const createRack = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const rack = await prisma.rack.create({ data: { ...req.body, branchId } });
    return res.status(201).json({ success: true, data: rack });
  } catch (err) {
    return next(err);
  }
};

export const deleteRack = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const existing = await prisma.rack.findFirst({ where: { id: req.params.id, branchId } });
    if (!existing) return next(new AppError(404, 'Rack not found'));
    await prisma.rack.delete({ where: { id: req.params.id } });
    return res.json({ success: true, message: 'Rack deleted' });
  } catch (err) {
    return next(err);
  }
};

// Doctors & Emergency Contacts
export const getDoctors = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const doctors = await prisma.doctor.findMany({ where: { branchId }, orderBy: { name: 'asc' } });
    return res.json({ success: true, data: doctors });
  } catch (err) {
    return next(err);
  }
};

export const createDoctor = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const doctor = await prisma.doctor.create({ data: { ...req.body, branchId } });
    return res.status(201).json({ success: true, data: doctor });
  } catch (err) {
    return next(err);
  }
};

export const getEmergencyContacts = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const { type } = req.query;
    const where: Record<string, unknown> = { branchId };
    if (type) where.type = type;
    const contacts = await prisma.emergencyContact.findMany({ where, orderBy: { type: 'asc' } });
    return res.json({ success: true, data: contacts });
  } catch (err) {
    return next(err);
  }
};

export const createEmergencyContact = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const contact = await prisma.emergencyContact.create({ data: { ...req.body, branchId } });
    return res.status(201).json({ success: true, data: contact });
  } catch (err) {
    return next(err);
  }
};

// Branch-scoped update/delete for simple sub-records (doctors, emergency contacts)
type ScopedModel = {
  findFirst: (args: { where: { id: string; branchId: string } }) => Promise<unknown>;
  update: (args: { where: { id: string }; data: Record<string, unknown> }) => Promise<unknown>;
  delete: (args: { where: { id: string } }) => Promise<unknown>;
};

const scopedUpdate = (model: () => ScopedModel, label: string) =>
  async (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
      const branchId = getBranchId(req);
      const existing = await model().findFirst({ where: { id: req.params.id, branchId } });
      if (!existing) return next(new AppError(404, `${label} not found`));
      const data = await model().update({ where: { id: req.params.id }, data: req.body });
      return res.json({ success: true, data });
    } catch (err) {
      return next(err);
    }
  };

const scopedDelete = (model: () => ScopedModel, label: string) =>
  async (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
      const branchId = getBranchId(req);
      const existing = await model().findFirst({ where: { id: req.params.id, branchId } });
      if (!existing) return next(new AppError(404, `${label} not found`));
      await model().delete({ where: { id: req.params.id } });
      return res.json({ success: true, message: `${label} deleted` });
    } catch (err) {
      return next(err);
    }
  };

export const updateDoctor = scopedUpdate(() => prisma.doctor as unknown as ScopedModel, 'Doctor');
export const deleteDoctor = scopedDelete(() => prisma.doctor as unknown as ScopedModel, 'Doctor');
export const updateEmergencyContact = scopedUpdate(() => prisma.emergencyContact as unknown as ScopedModel, 'Contact');
export const deleteEmergencyContact = scopedDelete(() => prisma.emergencyContact as unknown as ScopedModel, 'Contact');

/** GET /settings/onboarding — first-run checklist for a new pharmacy */
export const getOnboarding = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const [branch, settings, medicines, staff, sales] = await Promise.all([
      prisma.branch.findUnique({ where: { id: branchId }, select: { name: true, address: true, contact: true, gstNumber: true, drugLicenseNo: true } }),
      prisma.branchSettings.findUnique({ where: { branchId }, select: { address: true, contact: true, enableGst: true, gstNumber: true, onboardedAt: true } }),
      prisma.medicine.count({ where: { branchId } }),
      prisma.user.count({ where: { branchId } }),
      prisma.sale.count({ where: { branchId } }),
    ]);
    const steps = [
      { key: 'shop', done: !!((settings?.address || branch?.address) && (settings?.contact || branch?.contact)), link: '/settings?tab=general' },
      { key: 'licence', done: !!(branch?.drugLicenseNo && (branch?.gstNumber || settings?.gstNumber || settings?.enableGst === false)), link: '/settings?tab=compliance' },
      { key: 'medicines', done: medicines > 0, link: '/inventory' },
      { key: 'staff', done: staff > 1, link: '/employees', optional: true },
      { key: 'firstSale', done: sales > 0, link: '/sales/new' },
    ];
    return res.json({ success: true, data: { completedAt: settings?.onboardedAt ?? null, steps, counts: { medicines, staff, sales } } });
  } catch (err) {
    return next(err);
  }
};

/** POST /settings/onboarding/complete — hide the checklist */
export const completeOnboarding = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    await prisma.branchSettings.updateMany({ where: { branchId }, data: { onboardedAt: new Date() } });
    return res.json({ success: true });
  } catch (err) {
    return next(err);
  }
};
