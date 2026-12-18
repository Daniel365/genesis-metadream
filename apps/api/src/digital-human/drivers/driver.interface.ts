/**
 * 数字人驱动层（可插拔）。
 *
 * 为什么是这个形状：现有成片脚本 `scripts/production_render.py` 的循环里，
 * 每一段是「一段文本 → 一段音轨 → 一段画面 → 一段 mp4」，最后统一 concat。
 * 数字人只需要替换其中的「一段画面」，所以驱动接口就卡在这里：
 *
 *   (形象图, 该段音轨, 目标尺寸) → 该段 mp4
 *
 * 这样 TTS、字幕、拼接、总装、进度、result.json 全部不用动，
 * 而 A 档（即梦云）/ B 档（MuseTalk）/ 本地降级 只是同一个接口的不同实现。
 *
 * 云端 API（即梦快速模式）本来就限制音频 <15 秒、并发 1，
 * 逐段驱动天然对齐这个约束，不需要另外做切片。
 */

export interface DriverRenderInput {
  /** 形象图绝对路径 */
  image: string;
  /** 该段音轨绝对路径（wav，22050Hz 单声道） */
  audio: string;
  /** 输出 mp4 绝对路径 */
  output: string;
  /** 目标尺寸（由画幅决定：9:16 → 1080×1920） */
  width: number;
  height: number;
  /** 该段字幕文本；部分驱动（字幕对齐型）会用 */
  text: string;
  /** 工作目录，驱动可以往里写临时文件 */
  workdir: string;
  /** 该段序号，便于驱动生成临时文件名 */
  index: number;
}

export interface DriverResult {
  ok: boolean;
  /** 驱动实际做了什么，写进 result.json 便于排查 */
  detail?: string;
  error?: string;
  /** 该段是否属于「降级近似」，上层据此追加 warning */
  degraded?: boolean;
}

export interface DriverAvailability {
  ok: boolean;
  /** 不可用时的原因，前端直接展示（缺密钥 / 缺 GPU / 缺依赖） */
  reason?: string;
}

export interface DigitalHumanDriver {
  /** 存进 digital_humans.driver 的 key */
  readonly key: string;
  readonly label: string;
  /** 一段驱动的定位说明，给前端展示 */
  readonly summary: string;
  /** 当前环境是否可用；不可用不影响接口存在，只是不让选 */
  available(): DriverAvailability;
  render(input: DriverRenderInput): Promise<DriverResult>;
}
