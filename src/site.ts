// `npm run build:page` makes a copy for a claude.ai page, which can't reach other
// sites: it carries its own prices, sample scans and a few card pictures.
export const PAGE = import.meta.env.MODE === 'page';
export const PAGE_LANGUAGES = ['english', 'japanese', 'zh-hans'];
export const file = (path: string) => `${import.meta.env.BASE_URL}${path}`;
