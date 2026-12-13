import { IsBoolean, IsIn, IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import { SKILL_SURFACES } from '../skill.entity';

export class InstallSkillDto {
  @IsIn(['github'])
  source!: 'github';

  @IsString()
  @Matches(/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/, {
    message: 'repo 必须是 owner/repo 格式（仅字母、数字、_ . -）',
  })
  repo!: string;

  @IsOptional()
  @IsString()
  ref?: string;

  @IsOptional()
  @IsString()
  subdir?: string;
}

/** 真实联网安装：从 raw.githubusercontent.com 拉 SKILL.md */
export class InstallGithubDto {
  @IsString()
  @Matches(/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/, {
    message: 'repo 必须是 owner/repo 格式（仅字母、数字、_ . -）',
  })
  repo!: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  ref?: string;

  @IsOptional()
  @IsString()
  @MaxLength(240)
  subdir?: string;
}

export class EnableSkillDto {
  @IsBoolean()
  enabled!: boolean;
}

export class MountSkillDto {
  @IsIn(SKILL_SURFACES as unknown as string[])
  surface!: (typeof SKILL_SURFACES)[number];

  @IsBoolean()
  enabled!: boolean;
}

export class GithubSearchQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(120)
  q?: string;

  @IsOptional()
  @IsIn(['stars', 'updated'])
  sort?: 'stars' | 'updated';

  @IsOptional()
  @IsString()
  page?: string;
}
