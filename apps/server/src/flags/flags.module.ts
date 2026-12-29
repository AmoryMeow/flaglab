import { Module } from '@nestjs/common';
import { DatabaseModule } from '#src/db/database.module.js';
import { FlagsController } from '#src/flags/flags.controller.js';
import { FlagsService } from '#src/flags/flags.service.js';
import { ProjectsModule } from '#src/projects/projects.module.js';
import { RevisionsModule } from '#src/revisions/revisions.module.js';

@Module({
  imports: [DatabaseModule, ProjectsModule, RevisionsModule],
  controllers: [FlagsController],
  providers: [FlagsService],
})
export class FlagsModule {}
