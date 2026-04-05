import bcrypt from 'bcryptjs';
import { prisma } from './lib/prisma';
import { config } from './config';

export const seedMasterAdmin = async () => {
  const existing = await prisma.user.findFirst({ where: { role: 'MASTER_ADMIN' } });
  if (existing) return;

  const hashed = await bcrypt.hash(config.masterAdmin.password, 12);
  await prisma.user.create({
    data: {
      empId: 'MASTER-001',
      name: config.masterAdmin.name,
      email: config.masterAdmin.email,
      password: hashed,
      role: 'MASTER_ADMIN',
      branchId: null,
      status: true,
    },
  });

  console.log(`✅ Master admin created: ${config.masterAdmin.email}`);
};
