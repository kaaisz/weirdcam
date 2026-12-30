'use strict';

// Languages in menu order. English is the primary (default) language.
const LANGS = [
  { code: 'en', name: 'English' },
  { code: 'zh-Hans', name: '简体中文' },
  { code: 'zh-Hant', name: '繁體中文' },
  { code: 'ko', name: '한국어' },
  { code: 'ja', name: '日本語' },
];

// Column order of every array in STRINGS (independent of the menu order above)
const STRING_COLUMNS = ['en', 'ko', 'zh-Hant', 'zh-Hans', 'ja'];

const STRINGS = {
  'mode.none': ['Normal', '일반', '一般', '普通', '通常'],
  'mode.pixel': ['Pixel', '픽셀', '像素', '像素', 'ピクセル'],
  'mode.ascii': ['ASCII', 'ASCII', 'ASCII', 'ASCII', 'ASCII'],
  'mode.bit': ['1bit', '1bit', '1bit', '1bit', '1bit'],
  'mode.blur': ['Blur', '블러', '模糊', '模糊', 'Blur'],
  'mode.crt': ['CRT', 'CRT', 'CRT', 'CRT', 'CRT'],
  'mode.tape': ['8mm', '8mm', '8mm', '8mm', '8mm'],
  'mode.thermal': ['Thermal', '감열지', '感熱紙', '热敏纸', '感熱紙'],
  wear: ['Print fade', '인쇄 흐림', '列印斑駁', '打印斑驳', '印字のかすれ'],
  scanlines: ['Scanline size', '주사선 크기', '掃描線粗細', '扫描线粗细', '走査線の太さ'],
  glitch: ['Glitch', '글리치', '故障效果', '故障效果', 'グリッチ'],
  size: ['Size', '크기', '大小', '大小', 'サイズ'],
  blurStrength: ['Blur strength', '블러 강도', '模糊強度', '模糊强度', 'ぼかしの強さ'],
  charset: ['Character set', '문자 세트', '字元集', '字符集', '文字セット'],
  'cs.standard': ['Standard', '표준', '標準', '标准', '標準'],
  'cs.detailed': ['Detailed (70 levels)', '상세 (70단계)', '精細（70 階）', '精细（70 级）', '詳細 (70階調)'],
  'cs.block': ['Blocks', '블록', '方塊', '方块', 'ブロック'],
  'cs.binary': ['Binary', '바이너리', '二進位', '二进制', 'バイナリ'],
  'cs.kanji': ['Kanji', '한자', '漢字', '汉字', '漢字'],
  dither: ['Dither', '디더', '抖色', '抖动', 'ディザ'],
  'dither.pattern': ['Pattern (lines & dots)', '패턴 (선·망점)', '圖樣（線條・網點）', '图案（线条・网点）', 'パターン（線・網点）'],
  'color.color': ['Color', '컬러', '彩色', '彩色', 'カラー'],
  'color.mono': ['Mono', '흑백', '黑白', '黑白', 'モノクロ'],
  'color.duo': ['Duotone', '2색', '雙色', '双色', '2色'],
  dark: ['Dark', '어두운 색', '暗部', '暗部', '暗'],
  light: ['Light', '밝은 색', '亮部', '亮部', '明'],
  bg: ['Background', '배경', '背景', '背景', '背景'],
  brightness: ['Brightness', '밝기', '亮度', '亮度', '明るさ'],
  contrast: ['Contrast', '대비', '對比', '对比度', 'コントラスト'],
  saturation: ['Saturation', '채도', '飽和度', '饱和度', '彩度'],
  hue: ['Hue', '색조', '色相', '色相', '色相'],
  noise: ['Noise', '노이즈', '雜訊', '噪点', 'ノイズ'],
  invert: ['Invert', '반전', '反轉', '反转', '反転'],
  colorNoise: ['Color noise', '컬러 노이즈', '彩色雜訊', '彩色噪点', 'カラーノイズ'],
  reset: ['Reset', '초기화', '重設', '重置', 'リセット'],
  aspect: ['Aspect ratio', '화면 비율', '長寬比', '长宽比', '縦横比'],
  'aspect.fit': ['Fit', '화면에 맞춤', '符合螢幕', '适合屏幕', '画面にフィット'],
  'aspect.full': ['Full', '원본 전체', '完整畫面', '完整画面', '全体を表示'],
  language: ['Language', '언어', '語言', '语言', '言語'],
  filter: ['Filter', '필터', '濾鏡', '滤镜', 'フィルター'],
  'tab.color': ['Color', '색상', '色彩', '色彩', '色'],
  'tab.other': ['More', '기타', '其他', '其他', 'その他'],
  close: ['Close', '닫기', '關閉', '关闭', '閉じる'],
  settings: ['Settings', '설정', '設定', '设置', '設定'],
  'btn.camera': ['Camera', '카메라', '相機', '相机', 'カメラ'],
  'btn.flip': ['Flip', '전환', '翻轉', '切换', '切替'],
  'btn.open': ['Open', '열기', '開啟', '打开', '開く'],
  'btn.shutter': ['Take photo', '촬영', '拍照', '拍照', '撮影'],
  'btn.pause': ['Pause', '일시정지', '暫停', '暂停', '一時停止'],
  'btn.play': ['Play', '재생', '播放', '播放', '再生'],
  'btn.settings': ['Settings', '설정', '設定', '设置', '設定'],
  drop: ['Drop here', '여기에 놓기', '拖放到這裡', '拖放到这里', 'ここにドロップ'],
  'hint.start': [
    'Start the camera or open an image or video',
    '카메라를 켜거나 이미지·동영상을 여세요',
    '請開啟相機，或開啟圖片・影片',
    '请打开相机，或打开图片・视频',
    'カメラを起動するか、画像・動画を開いてください',
  ],
  'hint.camError': [
    "Couldn't start the camera:",
    '카메라를 시작할 수 없습니다:',
    '無法啟動相機：',
    '无法启动相机：',
    'カメラを起動できませんでした:',
  ],
  'hint.noCamera': [
    "This browser can't use the camera. Open an image or video instead.",
    '이 브라우저에서는 카메라를 사용할 수 없습니다. 이미지·동영상을 열어 주세요.',
    '此瀏覽器無法使用相機，請改為開啟圖片或影片。',
    '此浏览器无法使用相机，请改为打开图片或视频。',
    'このブラウザではカメラが使えません。画像・動画を開いてください',
  ],
  'hint.badImage': [
    "This image format can't be opened",
    '이 이미지 형식은 열 수 없습니다',
    '無法開啟此圖片格式',
    '无法打开此图片格式',
    'この画像形式は開けませんでした',
  ],
};

let currentLang = 'en';

function t(key) {
  const i = STRING_COLUMNS.indexOf(currentLang);
  const s = STRINGS[key];
  return s ? s[i < 0 ? 0 : i] : key;
}

/** Fills every [data-i18n] (text) and [data-i18n-title] (title + aria-label). */
function applyI18n(lang) {
  currentLang = LANGS.some((l) => l.code === lang) ? lang : 'en';
  document.documentElement.lang = currentLang;
  document.querySelectorAll('[data-i18n]').forEach((el) => { el.textContent = t(el.dataset.i18n) + (el.dataset.suffix || ''); });
  document.querySelectorAll('[data-i18n-title]').forEach((el) => {
    el.title = t(el.dataset.i18nTitle);
    el.setAttribute('aria-label', el.title);
  });
}
