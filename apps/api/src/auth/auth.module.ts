import { Module } from '@nestjs/common';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { TranscribeGuard } from './transcribe.guard';

@Module({
  controllers: [AuthController],
  providers: [AuthService, TranscribeGuard],
  exports: [AuthService, TranscribeGuard],
})
export class AuthModule {}
