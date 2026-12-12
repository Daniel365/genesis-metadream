import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { StorageService, DEMO_USER_ID } from '../storage/storage.service';

/**
 * 工作台归属守卫（全局）。
 *
 * 系统里绝大多数业务路由形如 /api/workspaces/:id/...，service 层虽然按
 * workspace_id 过滤了明细，但「当前用户是否有权访问这个 id」之前没人校验，
 * 拿到任意 id 就能读写别的工作台。本守卫在路由入口统一校验 :id 是否属于
 * 当前用户，属于则放行，否则 403。
 *
 * 单用户演示系统里所有工作台都归 DEMO_USER_ID；多用户接入后只需把
 * DEMO_USER_ID 换成 req 里的真实身份即可，无需改各业务模块。
 */
@Injectable()
export class WorkspaceGuard implements CanActivate {
  constructor(private readonly db: StorageService) {}

  canActivate(ctx: ExecutionContext): boolean {
    const req = ctx.switchToHttp().getRequest();
    if (req?.method === 'OPTIONS') return true;

    const url = String(req?.originalUrl ?? req?.url ?? '').split('?')[0];
    // 只管 /api/workspaces/:id 形式；auth / billing / referral 等由各自逻辑负责
    const m = url.match(/\/api\/workspaces\/([^/]+)/);
    if (!m) return true;

    const id = decodeURIComponent(m[1]);
    // 无 :id 的工作台级路由：workspaces 列表 / 建台 / 模板目录
    if (id === 'templates') return true;

    const owned = this.db.get(
      'SELECT 1 FROM members WHERE workspace_id = ? AND user_id = ? LIMIT 1',
      id,
      DEMO_USER_ID,
    );
    if (!owned) throw new ForbiddenException('无权访问该工作台');
    return true;
  }
}
