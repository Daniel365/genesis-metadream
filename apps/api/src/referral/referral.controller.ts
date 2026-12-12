import { Body, Controller, Get, Post } from '@nestjs/common';
import { ReferralService } from './referral.service';
import { DEMO_USER_ID } from '../storage/storage.service';

@Controller('billing/referral')
export class ReferralController {
  constructor(private readonly svc: ReferralService) {}

  @Get()
  snapshot() { return this.svc.snapshot(); }

  @Post('bind')
  bind(@Body() body: { code: string }) {
    return this.svc.bind(DEMO_USER_ID, (body.code ?? '').trim());
  }
}
