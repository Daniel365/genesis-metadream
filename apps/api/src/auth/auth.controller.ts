import { Body, Controller, Get, Post, Req, Res } from '@nestjs/common';
import { AuthService } from './auth.service';

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  /**
   * 当前身份 + 当前工作台。
   * 优先读 cookie wsid（前端切换工作台时写入），再读 ?ws=，最后回落到默认台。
   */
  @Get('me')
  me(@Req() req: any) {
    const preferred = req.query?.ws || req.cookies?.wsid;
    return this.auth.me(req.cookies?.sid, preferred);
  }

  /** 切换工作台：把选择记进 cookie，刷新后仍然是它 */
  @Post('workspace')
  switchWorkspace(@Body() body: { workspace_id: string }, @Res({ passthrough: true }) res: any) {
    const id = String(body?.workspace_id ?? '');
    res.cookie?.('wsid', id, { httpOnly: false, sameSite: 'lax', path: '/' });
    return { ok: true, workspace_id: id };
  }

  @Get('status')
  status() {
    return this.auth.status();
  }

  @Post('login')
  login(@Body() body: { email: string; password?: string }) {
    return this.auth.login(body.email);
  }

  @Post('logout')
  logout() {
    return this.auth.logout();
  }

  @Get('wechat/status')
  wechatStatus() {
    return { bound: true, nickname: '微信用户' };
  }
}
