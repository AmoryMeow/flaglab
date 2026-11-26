import { readFile } from 'node:fs/promises';
import { PostgreSqlContainer } from '@testcontainers/postgresql';
import { ValkeyContainer } from '@testcontainers/valkey';
import type { TestProject } from 'vitest/node';
import { parse } from 'yaml';
import { z } from 'zod';
// Vitest runs global setup outside the test environment, where Node resolves #src without the
// source condition and so to dist/, which may be missing or stale.
// oxlint-disable-next-line import/no-relative-parent-imports
import { runMigrations } from '../../db/migrations.js';

export type IntegrationServices = {
  postgres: { adminUrl: string; templateDatabase: string; image: string; containerId: string };
  valkey: { url: string; image: string; containerId: string };
};

declare module 'vitest' {
  export interface ProvidedContext {
    services: IntegrationServices;
  }
}

const TEMPLATE_DATABASE = 'flaglab_template';

const composeSchema = z.object({
  services: z.object({
    postgres: z.object({ image: z.string() }),
    valkey: z.object({ image: z.string() }),
  }),
});

// The images are pinned by digest in compose.yaml, so an update there reaches the tests too.
export async function composeImages(): Promise<{ postgres: string; valkey: string }> {
  const text = await readFile(new URL('../../../../../compose.yaml', import.meta.url), 'utf8');
  const { services } = composeSchema.parse(parse(text));
  return { postgres: services.postgres.image, valkey: services.valkey.image };
}

// Pinned like the images in compose.yaml: the container that removes the others mounts the Docker
// socket. Update the digest when Testcontainers moves to a new Ryuk version.
const RYUK_IMAGE =
  'testcontainers/ryuk:0.14.0@sha256:7c1a8a9a47c780ed0f983770a662f80deb115d95cce3e2daa3d12115b8cd28f0';

export default async function setup(project: TestProject): Promise<() => Promise<void>> {
  process.env['RYUK_CONTAINER_IMAGE'] ??= RYUK_IMAGE;
  const images = await composeImages();
  const [postgres, valkey] = await Promise.all([
    new PostgreSqlContainer(images.postgres).withDatabase(TEMPLATE_DATABASE).start(),
    new ValkeyContainer(images.valkey).start(),
  ]);
  await runMigrations(postgres.getConnectionUri());

  // CREATE DATABASE ... TEMPLATE fails while anyone is connected to the template.
  const adminUrl = new URL(postgres.getConnectionUri());
  adminUrl.pathname = '/postgres';
  project.provide('services', {
    postgres: {
      adminUrl: adminUrl.href,
      templateDatabase: TEMPLATE_DATABASE,
      image: images.postgres,
      containerId: postgres.getId(),
    },
    valkey: { url: valkey.getConnectionUrl(), image: images.valkey, containerId: valkey.getId() },
  });

  return async () => {
    await Promise.all([postgres.stop(), valkey.stop()]);
  };
}
