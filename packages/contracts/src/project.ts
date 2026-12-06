import { z } from 'zod';

// The admin's routes (/projects/new, /projects/settings) and object lookups need these names, and
// reserving one later would break the projects that already use it.
const RESERVED_PROJECT_KEYS = new Set([
  'api',
  'constructor',
  'new',
  'prototype',
  'sdk',
  'settings',
]);

const keyFormat = z
  .string()
  .max(32)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);

export const projectKeySchema = keyFormat
  .refine((key) => !RESERVED_PROJECT_KEYS.has(key), 'This name is reserved')
  .meta({
    id: 'ProjectKey',
    // JSON Schema cannot express the refinement, so the document lists the names.
    description: `Not one of: ${[...RESERVED_PROJECT_KEYS].join(', ')}.`,
  });

// The reserved names exist for the admin's project routes, so they do not apply to environments.
export const environmentKeySchema = keyFormat.meta({ id: 'EnvironmentKey' });

// A name people give to a project or an API key.
export const nameSchema = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .regex(/^\P{Cc}*$/u, 'Control characters are not allowed');

export const createProjectSchema = z
  .strictObject({ key: projectKeySchema, name: nameSchema })
  .meta({ id: 'CreateProject' });

export const projectSchema = z
  .object({ key: projectKeySchema, name: z.string(), createdAt: z.iso.datetime() })
  .meta({ id: 'Project' });

export const projectListSchema = z
  .object({ items: z.array(projectSchema) })
  .meta({ id: 'ProjectList' });

// The key is a string, not an enum of the three fixed environments, so custom environments can be
// added without changing the type that clients generate.
export const environmentSchema = z
  .object({
    key: environmentKeySchema,
    production: z.boolean(),
    createdAt: z.iso.datetime(),
  })
  .meta({ id: 'Environment' });

export const environmentListSchema = z
  .object({ items: z.array(environmentSchema) })
  .meta({ id: 'EnvironmentList' });
