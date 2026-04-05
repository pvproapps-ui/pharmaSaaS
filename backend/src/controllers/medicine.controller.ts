import { Response, NextFunction } from 'express';
import { prisma } from '../lib/prisma';
import { AppError } from '../middleware/error.middleware';
import { AuthRequest } from '../middleware/auth.middleware';
import bwipjs from 'bwip-js';

const getBranchId = (req: AuthRequest): string => {
  if (req.user?.role === 'MASTER_ADMIN' && req.query.branchId) {
    return req.query.branchId as string;
  }
  return req.user!.branchId!;
};

export const getMedicines = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const { search, form, supplierId, status, page = '1', limit = '20', sortBy = 'productName', order = 'asc' } = req.query;

    const where: Record<string, unknown> = { branchId };
    if (search) {
      where.OR = [
        { productName: { contains: String(search), mode: 'insensitive' } },
        { genericName: { contains: String(search), mode: 'insensitive' } },
        { productId: { contains: String(search), mode: 'insensitive' } },
      ];
    }
    if (form) where.form = form;
    if (supplierId) where.supplierId = supplierId;
    if (status === 'low') where.instock = { lte: 10 };
    if (status === 'out') where.instock = 0;
    if (status === 'expired') where.expireDate = { lt: new Date() };
    if (status === 'expiring') where.expireDate = { lte: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000), gte: new Date() };

    const skip = (parseInt(String(page)) - 1) * parseInt(String(limit));
    const [medicines, total] = await Promise.all([
      prisma.medicine.findMany({
        where,
        include: { supplier: { select: { id: true, name: true } }, rack: true },
        orderBy: { [String(sortBy)]: order },
        skip,
        take: parseInt(String(limit)),
      }),
      prisma.medicine.count({ where }),
    ]);

    return res.json({
      success: true,
      data: medicines,
      meta: { total, page: parseInt(String(page)), limit: parseInt(String(limit)), totalPages: Math.ceil(total / parseInt(String(limit))) },
    });
  } catch (err) {
    return next(err);
  }
};

export const getMedicineById = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const medicine = await prisma.medicine.findFirst({
      where: { id: req.params.id, branchId },
      include: { supplier: true, rack: true },
    });
    if (!medicine) return next(new AppError(404, 'Medicine not found'));
    return res.json({ success: true, data: medicine });
  } catch (err) {
    return next(err);
  }
};

export const createMedicine = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const { productId, supplierId, rackId, batchNo, productName, genericName, strength, form, boxSize,
      tradePrice, mrp, boxPrice, productDetails, sideEffect, expireDate, instock, wDiscount,
      shortStock, favourite, discount } = req.body;

    const medicine = await prisma.medicine.create({
      data: {
        productId: productId || `MED-${Date.now()}`,
        branchId,
        supplierId: supplierId || null,
        rackId: rackId || null,
        batchNo,
        productName,
        genericName,
        strength,
        form,
        boxSize: boxSize ? parseInt(boxSize) : null,
        tradePrice,
        mrp,
        boxPrice,
        productDetails,
        sideEffect,
        expireDate: expireDate ? new Date(expireDate) : null,
        instock: parseInt(instock) || 0,
        wDiscount,
        shortStock: parseInt(shortStock) || 10,
        favourite: favourite === 'true' || favourite === true,
        discount,
        productImage: req.file ? req.file.filename : null,
      },
    });

    return res.status(201).json({ success: true, data: medicine });
  } catch (err) {
    return next(err);
  }
};

export const updateMedicine = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const existing = await prisma.medicine.findFirst({ where: { id: req.params.id, branchId } });
    if (!existing) return next(new AppError(404, 'Medicine not found'));

    const updateData = { ...req.body };
    if (req.file) updateData.productImage = req.file.filename;
    if (updateData.expireDate) updateData.expireDate = new Date(updateData.expireDate);
    if (updateData.boxSize) updateData.boxSize = parseInt(updateData.boxSize);
    if (updateData.instock) updateData.instock = parseInt(updateData.instock);
    if (updateData.shortStock) updateData.shortStock = parseInt(updateData.shortStock);

    const medicine = await prisma.medicine.update({ where: { id: req.params.id }, data: updateData });
    return res.json({ success: true, data: medicine });
  } catch (err) {
    return next(err);
  }
};

export const deleteMedicine = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const existing = await prisma.medicine.findFirst({ where: { id: req.params.id, branchId } });
    if (!existing) return next(new AppError(404, 'Medicine not found'));
    await prisma.medicine.delete({ where: { id: req.params.id } });
    return res.json({ success: true, message: 'Medicine deleted' });
  } catch (err) {
    return next(err);
  }
};

export const generateBarcode = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    // No auth required — barcode images are not sensitive and browsers can't send auth headers
    const medicine = await prisma.medicine.findUnique({ where: { id: req.params.id } });
    if (!medicine) return next(new AppError(404, 'Medicine not found'));

    const png = await bwipjs.toBuffer({
      bcid: 'code128',
      text: medicine.productId,
      scale: 3,
      height: 10,
      includetext: true,
      textxalign: 'center',
    });

    res.set('Content-Type', 'image/png');
    return res.send(png);
  } catch (err) {
    return next(err);
  }
};

export const getStockSummary = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const [total, inStock, outOfStock, shortStock, expired, expiringSoon] = await Promise.all([
      prisma.medicine.count({ where: { branchId } }),
      prisma.medicine.count({ where: { branchId, instock: { gt: 10 } } }),
      prisma.medicine.count({ where: { branchId, instock: 0 } }),
      prisma.medicine.count({ where: { branchId, instock: { gt: 0, lte: 10 } } }),
      prisma.medicine.count({ where: { branchId, expireDate: { lt: new Date() } } }),
      prisma.medicine.count({
        where: { branchId, expireDate: { lte: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000), gte: new Date() } },
      }),
    ]);
    return res.json({ success: true, data: { total, inStock, outOfStock, shortStock, expired, expiringSoon } });
  } catch (err) {
    return next(err);
  }
};
