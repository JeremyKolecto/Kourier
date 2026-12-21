import { Controller } from '@nestjs/common';
import { Implement, implement } from '@orpc/nest';
import { contract } from '../contract.js';
import { JiraService } from './jira.service.js';

@Controller()
export class JiraController {
  constructor(private readonly jira: JiraService) {}

  @Implement(contract.jiraTickets)
  tickets() {
    return implement(contract.jiraTickets).handler(({ input }) => this.jira.tickets(input.base, input.head));
  }

  @Implement(contract.jiraRelease)
  release() {
    return implement(contract.jiraRelease).handler(({ input }) => this.jira.release(input.base, input.head));
  }
}
