import { z } from 'zod';
import { nameSchema } from '#src/project.js';

// The prefix names the product and the type, so a leaked key is recognisable (ADR 0006).
export const API_KEY_PREFIXES = {
  client: 'flaglab_client_',
  server: 'flaglab_server_',
} as const;

export const apiKeyTypeSchema = z.enum(['client', 'server']).meta({ id: 'ApiKeyType' });

export const createApiKeySchema = z
  .strictObject({ type: apiKeyTypeSchema, name: nameSchema })
  .meta({ id: 'CreateApiKey' });

export const apiKeySchema = z
  .object({
    id: z.uuid(),
    // A string, not the enum of the request, so a key type added later does not break the types
    // that clients generate.
    type: z.string().meta({
      description: 'client or server. New types may be added: handle a type you do not know.',
    }),
    name: z.string(),
    hint: z.string().meta({ description: 'The last 4 characters of the key.' }),
    createdAt: z.iso.datetime(),
    revokedAt: z.iso.datetime().nullable().meta({ description: 'null until the key is revoked.' }),
  })
  .meta({ id: 'ApiKey' });

export const createdApiKeySchema = apiKeySchema
  .extend({
    key: z.string().meta({ description: 'The key in plaintext, shown only in this response.' }),
  })
  .meta({ id: 'CreatedApiKey' });

export const apiKeyListSchema = z
  .object({ items: z.array(apiKeySchema) })
  .meta({ id: 'ApiKeyList' });
