import jwt from 'jsonwebtoken';
import { randomUUID } from 'crypto';
import { config } from '../config';

export interface JwtPayload {
  userId: string;
  email: string;
  role: string;
  branchId: string | null;
}

export const signAccessToken = (payload: JwtPayload): string => {
  return jwt.sign(payload, config.jwt.secret, {
    expiresIn: config.jwt.expiresIn as jwt.SignOptions['expiresIn'],
    jwtid: randomUUID(),
  });
};

export const signRefreshToken = (payload: JwtPayload): string => {
  // A unique id per token: two sign-ins by one user in the same second must not produce the same
  // (unique, stored) refresh token
  return jwt.sign(payload, config.jwt.refreshSecret, {
    expiresIn: config.jwt.refreshExpiresIn as jwt.SignOptions['expiresIn'],
    jwtid: randomUUID(),
  });
};

export const verifyAccessToken = (token: string): JwtPayload => {
  return jwt.verify(token, config.jwt.secret) as JwtPayload;
};

export const verifyRefreshToken = (token: string): JwtPayload => {
  return jwt.verify(token, config.jwt.refreshSecret) as JwtPayload;
};
