// Nuxt app.config：供组件通过 useAppConfig() 读取的品牌配置，唯一数据源为 app/constants/brand.ts。
import { BRAND_NAME } from './constants/brand';

export default defineAppConfig({
  brand: {
    name: BRAND_NAME,
  },
});
