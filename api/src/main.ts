import 'dotenv/config';
import 'reflect-metadata';
import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import cookieParser from 'cookie-parser';
import { AppModule } from './app.module';

async function bootstrap() {
  if (!process.env.JWT_SECRET) throw new Error('JWT_SECRET is not set (see .env.example)');

  const app = await NestFactory.create(AppModule);
  app.setGlobalPrefix('api');
  app.use(cookieParser());
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));

  const port = Number(process.env.PORT ?? 4000);
  // HOST=127.0.0.1 on the server: only the web front end (same machine) may reach the API; unset = all interfaces (dev/LAN).
  if (process.env.HOST) await app.listen(port, process.env.HOST);
  else await app.listen(port);
  console.log(`API listening on http://localhost:${port}/api`);
}
bootstrap();
