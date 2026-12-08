import { Controller } from '@nestjs/common';
import { Implement, implement } from '@orpc/nest';
import { contract } from '../contract.js';
import { ReleasesService } from './releases.service.js';

@Controller()
export class ReleasesController {
  constructor(private readonly releases: ReleasesService) {}

  @Implement(contract.state)
  state() {
    return implement(contract.state).handler(() => this.releases.state());
  }

  @Implement(contract.pending)
  pending() {
    return implement(contract.pending).handler(({ input }) => this.releases.pending(input.base));
  }

  @Implement(contract.diff)
  diff() {
    return implement(contract.diff).handler(({ input }) => this.releases.diff(input.base, input.head));
  }

  @Implement(contract.createRelease)
  create() {
    return implement(contract.createRelease).handler(({ input }) => this.releases.create(input));
  }
}
