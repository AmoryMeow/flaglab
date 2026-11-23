import { z } from 'zod';

// Lookups by these names must never hit Object.prototype members.
const RESERVED = new Set(['constructor', 'prototype']);
const notReserved = (name: string): boolean => !RESERVED.has(name);

export const keySchema = z
  .string()
  .max(64)
  .regex(/^[a-z0-9]+(?:[-_.][a-z0-9]+)*$/)
  .refine(notReserved, 'This name is reserved');

export const attributeNameSchema = z
  .string()
  .max(64)
  .regex(/^[A-Za-z][A-Za-z0-9_-]*$/)
  .refine(notReserved, 'This name is reserved');
