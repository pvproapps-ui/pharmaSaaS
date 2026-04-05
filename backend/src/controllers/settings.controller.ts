import { Response, NextFunction } from 'express';
import { prisma } from '../lib/prisma';
import { AppError } from '../middleware/error.middleware';
import { AuthRequest } from '../middleware/auth.middleware';

const getBranchId = (req: AuthRequest): string => {
  if (req.user?.role === 'MASTER_ADMIN' && req.query.branchId) return req.query.branchId as string;
  return req.user!.branchId!;
};

export const getSettings = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const [settings, branch] = await Promise.all([
      prisma.branchSettings.findUnique({ where: { branchId } }),
      prisma.branch.findUnique({ where: { id: branchId }, select: { gstNumber: true, drugLicenseNo: true, stateCode: true, panNumber: true } }),
    ]);
    if (!settings) return next(new AppError(404, 'Settings not found'));
    // Merge branch compliance fields into settings response so frontend gets them in one call
    const data = { ...settings, ...branch };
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
    } = req.body;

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
    const rack = await prisma.rack.create({ data: { branchId, ...req.body } });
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
    const doctor = await prisma.doctor.create({ data: { branchId, ...req.body } });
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
    const contact = await prisma.emergencyContact.create({ data: { branchId, ...req.body } });
    return res.status(201).json({ success: true, data: contact });
  } catch (err) {
    return next(err);
  }
};
