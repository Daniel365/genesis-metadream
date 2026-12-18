import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Query,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { IntakeService } from './intake.service';

/**
 * multipart 的内存上限。
 *
 * 160MB 的上限在 service 里再判一次（那里是真正的防线，报中文错误）；
 * 这里只挡「明显超限」的请求，避免把 2GB 的文件整个读进内存。
 * 给 200MB 余量是因为 multipart 边界和表单字段也要算进 body 长度。
 */
const MULTIPART_LIMIT = 200 * 1024 * 1024;
/** 本地文稿是纯文本，2MB 上限；给一点余量免得 UTF-8 边界把正好 2MB 的文件挡掉 */
const FILE_MULTIPART_LIMIT = 4 * 1024 * 1024;

/**
 * 导入素材（PRD §3.5）。
 *
 * 挂在 /workspaces/:id/intake 下而不是塞进 sources：sources 的接口是「素材库」的账，
 * 这里是「导入流水」的账，两者生命周期不同（记录可删、素材不跟着删）。
 */
@Controller('workspaces/:id/intake')
export class IntakeController {
  constructor(private readonly svc: IntakeService) {}

  /** 公开链接：一条或多条（换行/逗号/顿号分隔），返回 job_id + record_id 供前端轮询 */
  @Post('url')
  importUrl(@Param('id') id: string, @Body() body: { url?: string }) {
    return this.svc.importUrl(id, body ?? {});
  }

  /** 粘贴文稿：直接入库，同步返回 */
  @Post('text')
  saveText(@Param('id') id: string, @Body() body: { title?: string; body?: string; note?: string }) {
    return this.svc.saveText(id, body ?? {});
  }

  /**
   * 本地文稿：multipart(file, title?) 或 JSON({ title, body }) 都收。
   *
   * PRD §3.5 定的是 multipart，前端也确实按这个发；JSON 这条留着是因为
   * 旧调用方和脚本直接传文本更方便，两条都收的成本只是多读一个字段。
   * 大小防线在 service（按字节二次校验），不依赖调用方先转文本。
   */
  @Post('file')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: FILE_MULTIPART_LIMIT } }))
  importFile(
    @Param('id') id: string,
    @UploadedFile() file: any,
    @Body() body: { title?: string; body?: string },
  ) {
    return this.svc.importFile(id, file, body ?? {});
  }

  /** 上传音视频：multipart(file, url?, title?) → 临时文件 → job 转写 */
  @Post('media')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MULTIPART_LIMIT } }))
  importMedia(
    @Param('id') id: string,
    @UploadedFile() file: any,
    @Body() body: { url?: string; title?: string },
  ) {
    // multer 在超限时直接拒绝并抛 413，文案是英文的；换成 PRD 要求的中文口径
    if ((file as any)?.size > MULTIPART_LIMIT) {
      throw new BadRequestException('视频上限 60 分钟 / 160 MB，超限不会截断冒充全文');
    }
    return this.svc.importMedia(id, file, body ?? {});
  }

  /** 提取记录列表：kind / status / q 筛选 + cursor 分页 */
  @Get('records')
  records(
    @Param('id') id: string,
    @Query() q: { kind?: string; status?: string; q?: string; limit?: string; cursor?: string },
  ) {
    return this.svc.list(id, q ?? {});
  }

  @Get('records/:rid')
  record(@Param('id') id: string, @Param('rid') rid: string) {
    return this.svc.detail(id, rid);
  }

  @Post('records/:rid/retry')
  retry(@Param('id') id: string, @Param('rid') rid: string) {
    return this.svc.retry(id, rid);
  }

  @Delete('records/:rid')
  remove(@Param('id') id: string, @Param('rid') rid: string) {
    return this.svc.remove(id, rid);
  }
}
