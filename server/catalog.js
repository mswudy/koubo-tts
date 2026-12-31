'use strict';
/**
 * 静态目录：语言、模型、情绪
 * 音色列表不写死，运行时从 MiniMax 账号拉取（见 minimax.js listVoices）
 */

const LANGUAGES = [
  { id: 'auto', name: '自动识别', boost: 'auto', flag: '🌐' },
  { id: 'zh', name: '中文（普通话）', boost: 'Chinese', flag: '🇨🇳' },
  { id: 'yue', name: '粤语', boost: 'Chinese,Yue', flag: '🇭🇰' },
  { id: 'en', name: '英语 English', boost: 'English', flag: '🇬🇧' },
  { id: 'ja', name: '日语 日本語', boost: 'Japanese', flag: '🇯🇵' },
  { id: 'ko', name: '韩语 한국어', boost: 'Korean', flag: '🇰🇷' },
  { id: 'es', name: '西班牙语', boost: 'Spanish', flag: '🇪🇸' },
  { id: 'pt', name: '葡萄牙语', boost: 'Portuguese', flag: '🇵🇹' },
  { id: 'fr', name: '法语', boost: 'French', flag: '🇫🇷' },
  { id: 'de', name: '德语', boost: 'German', flag: '🇩🇪' },
  { id: 'it', name: '意大利语', boost: 'Italian', flag: '🇮🇹' },
  { id: 'ru', name: '俄语', boost: 'Russian', flag: '🇷🇺' },
  { id: 'ar', name: '阿拉伯语', boost: 'Arabic', flag: '🇸🇦' },
  { id: 'tr', name: '土耳其语', boost: 'Turkish', flag: '🇹🇷' },
  { id: 'nl', name: '荷兰语', boost: 'Dutch', flag: '🇳🇱' },
  { id: 'uk', name: '乌克兰语', boost: 'Ukrainian', flag: '🇺🇦' },
  { id: 'vi', name: '越南语', boost: 'Vietnamese', flag: '🇻🇳' },
  { id: 'id', name: '印尼语', boost: 'Indonesian', flag: '🇮🇩' },
  { id: 'th', name: '泰语', boost: 'Thai', flag: '🇹🇭' },
  { id: 'pl', name: '波兰语', boost: 'Polish', flag: '🇵🇱' },
  { id: 'ro', name: '罗马尼亚语', boost: 'Romanian', flag: '🇷🇴' },
  { id: 'el', name: '希腊语', boost: 'Greek', flag: '🇬🇷' },
  { id: 'cs', name: '捷克语', boost: 'Czech', flag: '🇨🇿' },
  { id: 'fi', name: '芬兰语', boost: 'Finnish', flag: '🇫🇮' },
  { id: 'hi', name: '印地语', boost: 'Hindi', flag: '🇮🇳' }
];

const MODEL_LIST = [
  {
    id: 'speech-2.6-hd',
    name: 'Speech 2.6 HD',
    desc: '最新旗舰，口播最自然',
    recommended: true
  },
  { id: 'speech-2.6-turbo', name: 'Speech 2.6 Turbo', desc: '速度快，适合长文案批量' },
  { id: 'speech-2.5-hd-preview', name: 'Speech 2.5 HD', desc: '上一代高清音质' },
  { id: 'speech-02-hd', name: 'Speech 02 HD', desc: '经典稳定版' },
  { id: 'speech-02-turbo', name: 'Speech 02 Turbo', desc: '经典快速版' },
  { id: 'speech-01-hd', name: 'Speech 01 HD', desc: '早期高清版' },
  { id: 'speech-01-turbo', name: 'Speech 01 Turbo', desc: '早期快速版' }
];

const EMOTIONS = [
  { id: '', name: '默认（跟随文本）' },
  { id: 'happy', name: '开心' },
  { id: 'sad', name: '悲伤' },
  { id: 'angry', name: '生气' },
  { id: 'fearful', name: '恐惧' },
  { id: 'disgusted', name: '厌恶' },
  { id: 'surprised', name: '惊讶' },
  { id: 'neutral', name: '平静' }
];

/** 系统音色 id 前缀 → 语言 */
const VOICE_PREFIX_LANG = [
  ['Chinese (Mandarin)_', 'zh'],
  ['Cantonese_', 'yue'],
  ['English_', 'en'],
  ['Japanese_', 'ja'],
  ['Korean_', 'ko'],
  ['Spanish_', 'es'],
  ['Portuguese_', 'pt'],
  ['French_', 'fr'],
  ['German_', 'de'],
  ['Russian_', 'ru'],
  ['Italian_', 'it'],
  ['Arabic_', 'ar'],
  ['Turkish_', 'tr'],
  ['Dutch_', 'nl'],
  ['Ukrainian_', 'uk'],
  ['Vietnamese_', 'vi'],
  ['Indonesian_', 'id'],
  ['Thai_', 'th'],
  ['Polish_', 'pl'],
  ['Romanian_', 'ro'],
  ['Greek_', 'el'],
  ['greek_', 'el'],
  ['czech_', 'cs'],
  ['finnish_', 'fi'],
  ['hindi_', 'hi']
];

function detectVoiceLang(voiceId) {
  for (const [prefix, lang] of VOICE_PREFIX_LANG) {
    if (voiceId.startsWith(prefix)) return lang;
  }
  return 'zh';
}

function languageById(id) {
  return LANGUAGES.find((l) => l.id === id) || LANGUAGES[1];
}

module.exports = {
  LANGUAGES,
  MODEL_LIST,
  EMOTIONS,
  detectVoiceLang,
  languageById
};
