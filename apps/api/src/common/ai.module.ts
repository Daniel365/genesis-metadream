import { Global, Module } from '@nestjs/common';
import { SkillModule } from '../skills/skill.module';
import { AiService } from './ai.service';
import { AiController } from './ai.controller';

@Global()
@Module({ imports: [SkillModule], controllers: [AiController], providers: [AiService], exports: [AiService] })
export class AiModule {}
