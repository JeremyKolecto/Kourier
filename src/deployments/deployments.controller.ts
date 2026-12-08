import { Controller } from '@nestjs/common';
import { Implement, implement } from '@orpc/nest';
import { contract } from '../contract.js';
import { DeploymentsService } from './deployments.service.js';

@Controller()
export class DeploymentsController {
  constructor(private readonly deployments: DeploymentsService) {}

  @Implement(contract.deploy)
  deploy() {
    return implement(contract.deploy).handler(({ input }) => this.deployments.deploy(input));
  }
}
