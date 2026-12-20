/**
 * Arabic names for the generic words in item names the scanners send in English
 * ("Simulator logs", "Corepack cache"). Technology names, commands, paths and file names
 * stay as they are: only the generic words around them are translated, by exact name
 * first and then by a few safe patterns. Anything else is shown unchanged.
 */
const EXACT: Record<string, string> = {
  'Xcode DerivedData': 'DerivedData الخاص بـ Xcode',
  'Xcode Archives': 'أرشيفات Xcode',
  'Unavailable simulators': 'محاكيات غير متاحة',
  'Simulator logs': 'سجلات المحاكي',
  'Simulator caches': 'ذاكرة المحاكي المؤقتة',
  'SwiftUI Previews data': 'بيانات معاينات SwiftUI',
  'iOS DeviceSupport': 'ملفات دعم أجهزة iOS (DeviceSupport)',
  'watchOS DeviceSupport': 'ملفات دعم أجهزة watchOS (DeviceSupport)',
  'tvOS DeviceSupport': 'ملفات دعم أجهزة tvOS (DeviceSupport)',
  'visionOS DeviceSupport': 'ملفات دعم أجهزة visionOS (DeviceSupport)',
  'Android virtual devices': 'أجهزة Android الافتراضية',
  'Android system images': 'صور نظام Android',
  'Android build cache': 'ذاكرة بناء Android المؤقتة',
  'Ollama models': 'نماذج Ollama',
  'LM Studio models': 'نماذج LM Studio',
  'Vagrant boxes': 'صناديق Vagrant',
  'Pulumi plugins': 'إضافات Pulumi',
  'Maven local repository': 'مستودع Maven المحلي',
  'NuGet global packages': 'حزم NuGet العامة',
  'Haskell Stack snapshots': 'لقطات Haskell Stack',
  'Gradle wrapper distributions': 'توزيعات Gradle wrapper',
  'Gradle caches': 'ذاكرة Gradle المؤقتة',
  'Gradle daemon logs': 'سجلات Gradle daemon',
  'CocoaPods spec repositories': 'مستودعات مواصفات CocoaPods',
  'Cargo registry sources': 'مصادر سجل Cargo',
  'Cargo git checkouts': 'نسخ Git الخاصة بـ Cargo',
  'Bazel output base': 'مجلد مخرجات Bazel',
  'Docker Desktop disk image': 'صورة قرص Docker Desktop',
  'pre-commit hook environments': 'بيئات خطافات pre-commit',
  'pnpm store': 'مخزن pnpm',
  'pnpm store (legacy location)': 'مخزن pnpm (الموقع القديم)',
  sccache: 'sccache',
  ccache: 'ccache',
  'ccache (legacy location)': 'ccache (الموقع القديم)',
};

const WORDS: Record<string, string> = {
  'legacy location': 'الموقع القديم',
  hosted: 'المستضافة',
  git: 'git',
};

const KIND: Record<string, string> = {
  download: 'للتنزيلات',
  HTTP: 'لـ HTTP',
  package: 'للحزم',
  global: 'العامة',
  build: 'للبناء',
  plugin: 'للإضافات',
  boot: 'للإقلاع',
  module: 'للوحدات',
  install: 'للتثبيت',
  'compiled script': 'للنصوص المُصرَّفة',
  GPU: 'لـ GPU',
  WebGPU: 'لـ WebGPU',
};

const PATTERNS: Array<[RegExp, (m: RegExpMatchArray) => string]> = [
  // "<X> [kind] cache (<detail>)": the kind stays as a short qualifier after the word.
  [
    /^(.+?) (?:(download|HTTP|package|global|build|plugin|boot|module|install|compiled script|GPU|WebGPU) )?cache(?: \((.+)\))?$/,
    (m) =>
      `ذاكرة ${m[1]} المؤقتة${m[2] ? ` ${KIND[m[2]] ?? m[2]}` : ''}${m[3] ? ` (${WORDS[m[3]] ?? m[3]})` : ''}`,
  ],
  [/^(.+) logs$/, (m) => `سجلات ${m[1]}`],
  [/^(.+) models$/, (m) => `نماذج ${m[1]}`],
  [/^Ollama model (.+)$/, (m) => `نموذج Ollama ‏${m[1]}`],
  [
    /^Hugging Face (model|dataset|space) (.+)$/,
    (m) =>
      `${m[1] === 'model' ? 'نموذج' : m[1] === 'dataset' ? 'مجموعة بيانات' : 'مساحة'} Hugging Face ‏${m[2]}`,
  ],
  [/^Device backup (.+)$/, (m) => `نسخة احتياطية لجهاز ${m[1]}`],
  [/^(.+) data$/, (m) => `بيانات ${m[1]}`],
];

/** The item name in Arabic where its generic words can be translated safely. */
export function arabicItemName(name: string): string {
  const exact = EXACT[name];
  if (exact) return exact;
  for (const [re, f] of PATTERNS) {
    const m = name.match(re);
    if (m) return f(m);
  }
  return name;
}
