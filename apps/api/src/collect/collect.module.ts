import { Module } from '@nestjs/common';
import { CollectHub } from './collect-hub.service';
import { CollectLedgerService } from './collect-ledger.service';
import { GatewayProxyService } from './gateway-proxy.service';

/**
 * 统一采集层。
 *
 * 采集出口已收口到 genesis-gateway：旧的 direct_douyin / redfox 适配器
 * 不再注册（回滚路径的旧文件仍在仓库里，见 docs/COLLECT_GATEWAY_MIGRATION.md §5）。
 */
@Module({
  providers: [CollectHub, CollectLedgerService, GatewayProxyService],
  exports: [CollectHub, CollectLedgerService, GatewayProxyService],
})
export class CollectModule {}
