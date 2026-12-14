import 'reflect-metadata';
// 本机 homebrew node 内置 CA 不信任 ai.shunchi.vip 的 Let's Encrypt YE1 中间证书，
// 显式挂系统证书链，否则服务端 fetch 上游封面/流会 UNABLE_TO_GET_ISSUER_CERT_LOCALLY。
process.env.NODE_EXTRA_CA_CERTS ||= '/etc/ssl/cert.pem';
import { NestFactory } from '@nestjs/core';
import { ValidationPipe, Logger } from '@nestjs/common';
import cookieParser from 'cookie-parser';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { AppModule } from './app.module';

// 轻量 .env 加载：apps/api/.env 覆盖进程已有环境变量
function loadEnv() {
  const file = path.resolve(__dirname, '../.env');
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
  }
}
loadEnv();

async function bootstrap() {
  const app = await NestFactory.create(AppModule, {
    logger: ['error', 'warn', 'log'],
    // MCP JSON-RPC 入站需对原始 body 字节验签（签名覆盖 HTTP body 原文），
    // 保留 rawBody；普通业务路由不受影响。
    rawBody: true,
  });
  app.setGlobalPrefix('api');
  app.use(cookieParser());
  app.enableCors({
    origin: [/^http:\/\/localhost:\d+$/, /^http:\/\/127\.0\.0\.1:\d+$/],
    credentials: true,
  });
  app.useGlobalPipes(new ValidationPipe({ whitelist: false, transform: true }));
  const port = Number(process.env.PORT ?? 3101);
  await app.listen(port);
  new Logger('API').log(`listening on http://localhost:${port}/api`);
}
bootstrap();
