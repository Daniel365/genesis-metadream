import { Body, Controller, Get, Post, Req } from '@nestjs/common';
import { AuthService } from './auth.service';

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Get('me')
  me(@Req() req: any) {
    return this.auth.me(req.cookies?.sid);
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
