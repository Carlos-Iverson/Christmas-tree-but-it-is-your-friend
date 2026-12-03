/* TREE ME — 3D 挂饰图鉴
   模型在 assets/ornaments/ORN_<id>.glb，缩略图在 assets/ornaments/thumbs/<id>.png
   全部由 Blender 减面生成：每件 400–1200 面、1 材质、512 贴图、原点在挂点。 */

const ORNAMENT_CATALOG = [
  { id: 'bell',      name: '金铃铛',  en: 'BELL',        note: '摇一摇，把好运摇到明年。' },
  { id: 'candy',     name: '拐杖糖',  en: 'CANDY CANE',  note: '薄荷味，甜得有一点不讲道理。' },
  { id: 'gift',      name: '星愿礼盒', en: 'GIFT',        note: '里面装的不是礼物，是你没说完的话。' },
  { id: 'hat',       name: '圣诞帽',  en: 'SANTA HAT',   note: '戴上它，树就是圣诞老人了。' },
  { id: 'holly',     name: '冬青',    en: 'HOLLY',       note: '一点点就好，多了会显得刻意。' },
  { id: 'wreath',    name: '花环',    en: 'WREATH',      note: '挂在门口是仪式，挂在树上也是。' },
  { id: 'mitten',    name: '小手套',  en: 'MITTEN',      note: '天冷了，树也要暖手。' },
  { id: 'poop',      name: '屎',      en: 'POOP',        note: '有些祝福，不必说得太体面。' },
  { id: 'jikuai',    name: '帅哥鸡块', en: 'NUGGET',     note: '一张看谁都不太服气的脸。' },
  { id: 'kapibala',  name: '水豚',    en: 'CAPYBARA',    note: '全世界最不着急的动物。' },
  { id: 'laowu',     name: '橘猫',    en: 'CAT',         note: '它已经在树上睡着了。' },
  { id: 'nailong',   name: '奶龙',    en: 'NAILONG',     note: '它在喊，但没人知道在喊什么。' },
  { id: 'nailong2',  name: '奶龙大笑', en: 'NAILONG!',    note: '开心得有点吵。' },
  /* ---- 朋友头像系列（Tripo 扫描头，减面到 1200 面 / 512 贴图） ---- */
  { id: 'wangba',    name: '王八',    en: 'WANGBA',      note: '朋友的头，挂上来陪你过年。', egg: true },
  { id: 'abei',      name: '阿贝',    en: 'ABEI',        note: '戴着眼镜，看得比谁都清楚。', egg: true },
  { id: 'dj',        name: 'DJ',      en: 'DJ',          note: '全场节奏由他负责。', egg: true },
  { id: 'maoge',     name: '毛哥',    en: 'MAOGE',       note: '眼神已经飘到隔壁树上了。', egg: true },
  { id: 'peargod',   name: '梨神',    en: 'PEARGOD',     note: '笑得像刚听到一个不能说的笑话。', egg: true },
];

const ORNAMENT_BY_ID = Object.fromEntries(ORNAMENT_CATALOG.map((o) => [o.id, o]));
// 彩蛋：默认不出现在货架上，寄语里写 12138 再点「i」才解锁
const ORNAMENT_EGG = ORNAMENT_CATALOG.filter((o) => o.egg);
const ORNAMENT_NORMAL = ORNAMENT_CATALOG.filter((o) => !o.egg);
const ORNAMENT_MAX = 24;
