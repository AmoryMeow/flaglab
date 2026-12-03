import { drizzle } from 'drizzle-orm/node-postgres';
import { DatabaseError, Pool } from 'pg';
import { describe, expect, it } from 'vitest';
import { ProblemException } from '#src/errors/problem.js';
import { ProjectsService } from '#src/projects/projects.service.js';

function uniqueViolation(constraint: string): DatabaseError {
  return Object.assign(new DatabaseError('duplicate key value', 0, 'error'), {
    code: '23505',
    constraint,
  });
}

// A pool whose connection fails the insert into projects; Drizzle runs the transaction on it.
function serviceFailingWith(error: Error): ProjectsService {
  const client = {
    query: (query: { text: string } | string) => {
      const text = typeof query === 'string' ? query : query.text;
      return text.startsWith('insert into "projects"')
        ? Promise.reject(error)
        : Promise.resolve({ rows: [], fields: [] });
    },
    release: () => undefined,
  };
  const pool = Object.assign(new Pool(), { connect: () => Promise.resolve(client) });
  return new ProjectsService(drizzle(pool));
}

describe('creating a project', () => {
  it('answers 409 PROJECT_KEY_TAKEN when the insert violates projects_key_unique', async () => {
    const service = serviceFailingWith(uniqueViolation('projects_key_unique'));
    await expect(service.create({ key: 'cartly', name: 'Cartly' })).rejects.toEqual(
      new ProblemException(409, 'PROJECT_KEY_TAKEN'),
    );
  });

  it('lets any other unique violation through as an unexpected error', async () => {
    const service = serviceFailingWith(uniqueViolation('environments_project_id_key_unique'));
    await expect(service.create({ key: 'cartly', name: 'Cartly' })).rejects.toMatchObject({
      cause: expect.objectContaining({ constraint: 'environments_project_id_key_unique' }),
    });
  });
});
