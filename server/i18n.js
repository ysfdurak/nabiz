// Sunucuda __(), __n(), __d(): tarayıcıyla aynı çevirmen ve katalog (web/i18n.js, web/i18n-en.js). Bunu içe aktaran her
// modül, kendi gövdesi çalışmadan önce çevirmenin kurulmuş olmasını garanti eder (modül düzeyindeki __n() için).
import { i18nKur } from './i18n-sunucu.mjs';

await i18nKur(new URL('../web/i18n-en.js', import.meta.url), new URL('../web/i18n.js', import.meta.url));
export { dilleCalistir, dilde } from './i18n-sunucu.mjs';
