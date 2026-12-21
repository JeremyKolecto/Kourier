import { Module } from '@nestjs/common';
import { DeploymentsModule } from '../deployments/deployments.module.js';
import { GitModule } from '../git/git.module.js';
import { JiraClient } from './jira.client.js';
import { JiraController } from './jira.controller.js';
import { JiraService } from './jira.service.js';

@Module({
  imports: [GitModule, DeploymentsModule],
  controllers: [JiraController],
  providers: [JiraService, JiraClient],
})
export class JiraModule {}
