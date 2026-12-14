import { Global, Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { SkillModule } from '../skills/skill.module';
import { AiService } from './ai.service';
import { AiController } from './ai.controller';
import { TranscribeService } from './transcribe.service';
import { StreamTranscribeService } from './stream-transcribe.service';
import { TranscribeController } from './transcribe.controller';

@Global()
@Module({
  imports: [SkillModule, AuthModule],
  controllers: [AiController, TranscribeController],
  providers: [AiService, TranscribeService, StreamTranscribeService],
  exports: [AiService, TranscribeService, StreamTranscribeService],
})
export class AiModule {}
