import { Module } from '@nestjs/common';
import { CollectHub } from './collect-hub.service';
import { DirectDouyinAdapter } from './direct-douyin.adapter';
import { RedFoxAdapter } from './redfox.adapter';
import { CollectLedgerService } from './collect-ledger.service';
import { GatewayProxyService } from './gateway-proxy.service';

/**
 * 统一采集层。
 *
 * 导出 CollectHub 给 video-intel / resources / benchmark 共用——
 * 之前只有 video-intel 走抽象，另外两处各写一套直连，配置和降级都不通。
 */
@Module({
  providers: [CollectHub, DirectDouyinAdapter, RedFoxAdapter, CollectLedgerService, GatewayProxyService],
  exports: [CollectHub, DirectDouyinAdapter, RedFoxAdapter, CollectLedgerService, GatewayProxyService],
})
export class CollectModule {}
