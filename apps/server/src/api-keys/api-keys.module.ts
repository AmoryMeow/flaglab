import { Module } from '@nestjs/common';
import { ApiKeysController } from '#src/api-keys/api-keys.controller.js';
import { ApiKeysService } from '#src/api-keys/api-keys.service.js';
import { DatabaseModule } from '#src/db/database.module.js';
import { ProjectsModule } from '#src/projects/projects.module.js';
import { RevisionsModule } from '#src/revisions/revisions.module.js';

@Module({
  imports: [DatabaseModule, ProjectsModule, RevisionsModule],
  controllers: [ApiKeysController],
  providers: [ApiKeysService],
  exports: [ApiKeysService],
})
export class ApiKeysModule {}
