import { Body, Controller, Delete, Get, Param, Post, Query } from '@nestjs/common';
import { ReviewService } from './review.service';

@Controller('workspaces/:id')
export class ReviewController {
  constructor(private readonly svc: ReviewService) {}

  @Get('review-accounts')
  accounts(@Param('id') id: string) { return this.svc.accounts(id); }

  @Post('review-accounts')
  add(@Param('id') id: string, @Body() body: any) { return this.svc.addAccount(id, body); }

  @Delete('review-accounts/:aid')
  remove(@Param('aid') aid: string) { return this.svc.removeAccount(aid); }

  @Get('review-accounts/:aid/posts')
  posts(@Param('aid') aid: string) { return this.svc.posts(aid); }

  @Post('review-accounts/:aid/import')
  import(@Param('aid') aid: string, @Body() body: { rows: any[] }) {
    return this.svc.importPosts(aid, body.rows ?? []);
  }

  @Get('review-metrics')
  metrics(@Param('id') id: string, @Query('days') days?: string) {
    return this.svc.metrics(id, Number(days ?? 7));
  }

  @Get('review-calendar')
  calendar(@Param('id') id: string, @Query('month') month?: string) {
    return this.svc.calendar(id, month ?? new Date().toISOString().slice(0, 7));
  }

  @Get('review-accounts/plans')
  plans(@Param('id') id: string) { return this.svc.plans(id); }
}
