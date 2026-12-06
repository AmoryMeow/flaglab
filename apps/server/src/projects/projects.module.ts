import { Module } from '@nestjs/common';
import { DatabaseModule } from '#src/db/database.module.js';
import { ProjectsController } from '#src/projects/projects.controller.js';
import { ProjectsService } from '#src/projects/projects.service.js';

@Module({
  imports: [DatabaseModule],
  controllers: [ProjectsController],
  providers: [ProjectsService],
  exports: [ProjectsService],
})
export class ProjectsModule {}
