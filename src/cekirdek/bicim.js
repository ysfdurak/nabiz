// İstek diline göre biçim (metin değil): yüzde işareti Türkçede başta (%36), İngilizcede sonda (36%).
import '../../server/i18n.js';

const ingilizce = () => globalThis.I18N_DIL?.() === 'en';
export const yuzde = (x) => (ingilizce() ? `${Math.round(x * 100)}%` : `%${Math.round(x * 100)}`);
