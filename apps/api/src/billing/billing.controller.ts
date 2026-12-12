import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { BillingService } from './billing.service';

@Controller('billing')
export class BillingController {
  constructor(private readonly svc: BillingService) {}

  @Get()
  snapshot(@Query('workspace_id') ws?: string) { return this.svc.snapshot(ws); }

  @Post('quote')
  quote(@Body() body: { kind: string; params?: any }) { return this.svc.quote(body); }

  @Post('orders')
  createOrder(@Body() body: { sku: string; catalog_revision?: number }) { return this.svc.createOrder(body); }

  @Get('orders/:id')
  order(@Param('id') id: string) { return this.svc.orderStatus(id); }

  @Post('orders/:id/pay')
  pay(@Param('id') id: string) { return this.svc.payOrder(id); }

  @Get('ledger')
  ledger(@Query('kind') kind?: string, @Query('workspace_id') ws?: string) {
    return this.svc.ledger(kind, ws);
  }
}
