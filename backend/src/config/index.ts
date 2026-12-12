import dotenv from 'dotenv';
dotenv.config();

/** Business timezone: "today", day closings and charts follow local pharmacy time */
export const APP_TZ = process.env.APP_TZ || 'Asia/Kolkata';
process.env.TZ = APP_TZ;

export const config = {
  port: parseInt(process.env.PORT || '5000', 10),
  nodeEnv: process.env.NODE_ENV || 'development',
  corsOrigin: process.env.CORS_ORIGIN || 'http://localhost:5173',

  jwt: {
    secret: process.env.JWT_SECRET || 'fallback_secret_change_in_production',
    refreshSecret: process.env.JWT_REFRESH_SECRET || 'fallback_refresh_secret',
    expiresIn: process.env.JWT_EXPIRES_IN || '15m',
    refreshExpiresIn: process.env.JWT_REFRESH_EXPIRES_IN || '7d',
  },

  upload: {
    dir: process.env.UPLOAD_DIR || 'uploads',
    maxFileSize: parseInt(process.env.MAX_FILE_SIZE || '5242880', 10),
  },

  masterAdmin: {
    email: process.env.MASTER_ADMIN_EMAIL || 'admin@pharmacysaas.com',
    password: process.env.MASTER_ADMIN_PASSWORD || 'Admin@123456',
    name: process.env.MASTER_ADMIN_NAME || 'Master Admin',
  },
};
