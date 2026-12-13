import { Module } from '@nestjs/common';
import { SkillController } from './skill.controller';
import { SkillService } from './skill.service';

/** 由主代理在 app.module.ts imports 中注册；本模块不依赖 StorageService，内存 store 即可。 */
@Module({
  controllers: [SkillController],
  providers: [SkillService],
  exports: [SkillService],
})
export class SkillModule {}
