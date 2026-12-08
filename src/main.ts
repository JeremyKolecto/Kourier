import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  await app.listen(process.env.PORT ?? 4321, '127.0.0.1');
  new Logger('Bootstrap').log(`Kourier : ${await app.getUrl()}`);
}
await bootstrap();
