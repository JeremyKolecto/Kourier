import { BadRequestException, Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { ServeStaticModule } from '@nestjs/serve-static';
import { onError, ORPCError, ORPCModule } from '@orpc/nest';
import { ValidationError } from '@orpc/server';
import { experimental_RethrowHandlerPlugin as RethrowHandlerPlugin } from '@orpc/server/plugins';
import { join } from 'node:path';
import { appConfig } from './config.js';
import { DeploymentsModule } from './deployments/deployments.module.js';
import { JiraModule } from './jira/jira.module.js';
import { ReleasesModule } from './releases/releases.module.js';
import { SameOriginGuard } from './same-origin.guard.js';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, load: [appConfig] }),
    ServeStaticModule.forRoot({
      rootPath: join(import.meta.dirname, '..', 'web', 'dist'),
      exclude: ['/api/{*path}'],
    }),
    ORPCModule.forRoot({
      interceptors: [
        onError((error) => {
          if (error instanceof ORPCError && error.code === 'BAD_REQUEST' && error.cause instanceof ValidationError) {
            throw new BadRequestException(error.cause.issues.map((issue) => issue.message));
          }
        }),
      ],
      plugins: [new RethrowHandlerPlugin({ filter: (error) => !(error instanceof ORPCError) })],
    }),
    ReleasesModule,
    DeploymentsModule,
    JiraModule,
  ],
  providers: [{ provide: APP_GUARD, useClass: SameOriginGuard }],
})
export class AppModule {}
