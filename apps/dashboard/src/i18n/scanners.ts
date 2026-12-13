import { currentLocale } from './core.ts';

/**
 * Arabic names, descriptions and risk policies of the scanners. The server sends them in
 * English (from scanner metadata, also used by the CLI and the generated docs); the
 * dashboard shows these instead in Arabic. A scanner missing here falls back to the
 * English text (a unit test requires every built-in scanner to be listed).
 */
export const SCANNER_TEXT_AR: Record<
  string,
  { name: string; description: string; riskPolicy: string }
> = {
  'node-projects': {
    name: 'مخرجات مشاريع Node.js',
    description: 'مجلدات node_modules وذاكرة بناء أطر العمل داخل مشاريع JavaScript.',
    riskPolicy:
      'node_modules مع ملف قفل منخفضة المخاطر، وبدونه متوسطة. مجلدات dist/build/out متوسطة ولا تظهر إلا إذا كانت مُتجاهَلة في Git.',
  },
  'js-build-artifacts': {
    name: 'مخرجات بناء JavaScript',
    description:
      'مخرجات Next.js وNuxt وSvelteKit وVite وParcel وAngular وAstro وDocusaurus وVercel، ومجلدات dist/build المُتجاهَلة في Git.',
    riskPolicy:
      'ذاكرة أطر العمل مع إعدادات مطابقة منخفضة المخاطر؛ مجلدات البناء العامة متوسطة ويجب أن تكون مُتجاهَلة في Git.',
  },
  'node-caches': {
    name: 'ذاكرة مديري حزم JavaScript',
    description: 'الذاكرة المؤقتة والمخازن العامة لـ npm وpnpm وYarn وBun وCorepack.',
    riskPolicy:
      'الذاكرة المؤقتة منخفضة المخاطر؛ مخزن pnpm متوسط لأن المشاريع ترتبط به بروابط صلبة.',
  },
  python: {
    name: 'Python',
    description: 'ذاكرة pip وuv وPoetry؛ والبيئات الافتراضية وذاكرة الأدوات داخل المشاريع.',
    riskPolicy:
      'الذاكرة المؤقتة منخفضة؛ البيئات الافتراضية متوسطة (وعالية بدون ملف تعريف)؛ ‎.tox متوسطة.',
  },
  jvm: {
    name: 'Gradle وMaven',
    description: 'ذاكرة Gradle وأغلفته، ومستودع Maven المحلي، ومجلدات بناء المشاريع.',
    riskPolicy:
      'ذاكرة Gradle منخفضة؛ مستودع Maven المحلي متوسط (قد يحتوي على حزم ثُبّتت محليًا بـ mvn install ولا يمكن تنزيلها مرة أخرى).',
  },
  rust: {
    name: 'Rust وCargo',
    description: 'ذاكرة سجل Cargo ومجلدات target/ في مشاريع Cargo.',
    riskPolicy:
      'منخفضة: مخرجات بناء وذاكرة تنزيل يمكن إعادة توليدها بالكامل. البرامج المثبّتة (‎~/.cargo/bin) لا تُقترح أبدًا.',
  },
  go: {
    name: 'Go',
    description: 'ذاكرة بناء Go وذاكرة تنزيل الوحدات.',
    riskPolicy:
      'ذاكرة البناء منخفضة؛ ذاكرة الوحدات متوسطة (ملفات للقراءة فقط وتحتاج الشبكة لاستعادتها).',
  },
  ruby: {
    name: 'Ruby',
    description: 'ذاكرة تنزيل Bundler ومجلدات vendor/bundle في المشاريع.',
    riskPolicy:
      'ذاكرة Bundler منخفضة؛ vendor/bundle متوسطة. الحزم المثبّتة (‎~/.gem وrbenv) لا تُقترح أبدًا.',
  },
  'more-languages': {
    name: 'لغات أخرى',
    description:
      'ذاكرة الحزم ومجلدات البناء لـ PHP (Composer) و‎.NET (NuGet) وconda وDeno وElixir وHaskell وScala وZig وC/C++‎ (ccache وsccache وBazel وCMake).',
    riskPolicy:
      'ذاكرة التنزيل والمترجمات منخفضة. حزم NuGet العامة وذاكرة conda ولقطات Haskell Stack ومخرجات Bazel متوسطة. vendor/ منخفضة فقط إذا كانت مُتجاهَلة في Git.',
  },
  xcode: {
    name: 'Xcode والمحاكيات',
    description: 'DerivedData والأرشيفات وملفات دعم الأجهزة وبيانات المحاكيات.',
    riskPolicy:
      'DerivedData وذاكرة المحاكيات منخفضة؛ دعم الأجهزة متوسط؛ الأرشيفات عالية (تحتوي على dSYM اللازمة لتحليل الأعطال)؛ أجهزة المحاكاة تُعالَج فقط عبر xcrun simctl delete unavailable.',
  },
  'mobile-tooling': {
    name: 'أدوات تطوير الجوال',
    description:
      'ذاكرة CocoaPods وCarthage وSwift Package Manager وFlutter/Dart وExpo، ومجلدات Pods/ و‎.build و‎.dart_tool وبناء Flutter داخل المشاريع.',
    riskPolicy:
      'ذاكرة التنزيل ومجلدات البناء منخفضة. Pods/ منخفضة فقط إذا كانت مُتجاهَلة في Git وإلا فمتوسطة. مستودعات مواصفات CocoaPods متوسطة.',
  },
  homebrew: {
    name: 'ذاكرة Homebrew',
    description: 'الحزم الجاهزة وأرشيفات المصدر المنزّلة في ذاكرة Homebrew.',
    riskPolicy: 'منخفضة المخاطر: تنزيلات فقط، والحزم المثبّتة لا تُمس.',
  },
  'ide-caches': {
    name: 'ذاكرة بيئات التطوير والمحررات',
    description:
      'ذاكرة VS Code (وInsiders) وCursor وWindsurf وVSCodium وZed وSublime Text وJetBrains وAndroid Studio. حالة مساحات عمل المحرر تُعرض كمخاطر عالية.',
    riskPolicy:
      'مجلدات الذاكرة المؤقتة منخفضة؛ workspaceStorage (حالة كل مساحة عمل وسجلها المحلي) عالية؛ الإعدادات والإضافات لا تُقترح أبدًا.',
  },
  android: {
    name: 'أدوات Android',
    description: 'صور نظام Android SDK وأجهزة المحاكاة (AVD) وذاكرة البناء.',
    riskPolicy: 'ذاكرة البناء منخفضة؛ صور النظام متوسطة؛ أجهزة AVD عالية (بيانات مستخدم المحاكي).',
  },
  'test-tools': {
    name: 'المتصفحات وأدوات الاختبار',
    description:
      'المتصفحات التي ينزّلها Playwright وCypress وPuppeteer، وذاكرة Electron وelectron-builder وnode-gyp وTypeScript.',
    riskPolicy: 'منخفضة المخاطر: كل عنصر تنزّله الأداة مرة أخرى عند الحاجة.',
  },
  'browser-caches': {
    name: 'ذاكرة المتصفحات المؤقتة',
    description:
      'الذاكرة المؤقتة على القرص لـ Chrome (Beta وDev وCanary) وChromium وEdge وBrave وArc وFirefox: ذاكرة HTTP والشيفرة المترجمة وGPU فقط. الملفات الشخصية والكوكيز والسجل وكلمات المرور والإضافات وتخزين المواقع لا تُمس أبدًا.',
    riskPolicy:
      'ذاكرة HTTP والشيفرة وGPU منخفضة المخاطر؛ ذاكرة Service Worker متوسطة (قد تحفظ بيانات المواقع دون اتصال). المتصفح المفتوح يرفع ذاكرته إلى متوسطة. لا تُحدَّد ولا يُوصى بها تلقائيًا أبدًا.',
  },
  docker: {
    name: 'Docker',
    description: 'ذاكرة البناء والصور المعلّقة والحاويات المتوقفة ووحدات التخزين عبر Docker CLI.',
    riskPolicy: 'ذاكرة البناء والصور المعلّقة منخفضة؛ الحاويات المتوقفة عالية؛ وحدات التخزين محمية.',
  },
  devops: {
    name: 'DevOps والأجهزة الافتراضية',
    description:
      'ذاكرة Terraform/Terragrunt وHelm وminikube وVagrant وPulumi، ومساحة أجهزة الحاويات المحلية (Podman وColima وLima) والأجهزة الافتراضية المكتبية.',
    riskPolicy:
      'ذاكرة الإضافات والمخططات منخفضة. ‎.terraform في المشاريع وصناديق Vagrant وإضافات Pulumi متوسطة. أقراص الأجهزة الافتراضية وأجهزة minikube وتخزين Podman ومجلدات ‎.vagrant للعرض فقط.',
  },
  'ai-tools': {
    name: 'أدوات ونماذج الذكاء الاصطناعي',
    description:
      'نماذج Ollama وذاكرة Hugging Face ومجموعات بياناته وLM Studio وPyTorch وWhisper وKeras وGPT4All، ومساحة مساعدي البرمجة بالذكاء الاصطناعي.',
    riskPolicy:
      'أوزان النماذج عالية المخاطر ولا تُحدَّد تلقائيًا أبدًا؛ بيانات المساعدين (المحادثات وبيانات الدخول) محمية.',
  },
  'design-tools': {
    name: 'أدوات التصميم والإبداع',
    description:
      'ذاكرة الوسائط وCamera Raw من Adobe، وذاكرة Figma وSketch، وذاكرة العرض في DaVinci Resolve. المستندات والمكتبات لا تُمس أبدًا.',
    riskPolicy:
      'الذاكرة المؤقتة منخفضة المخاطر؛ فهي تحتوي فقط على معاينات وصوت مُهيّأ وملفات عرض تعيد التطبيقات بناءها.',
  },
  runtimes: {
    name: 'حزم التطوير وبيئات التشغيل',
    description:
      'إصدارات Node.js (nvm وfnm) وPython (pyenv) وJava (SDKMAN وJDK المستخدم) وRust (rustup) المثبّتة، وتثبيتات Xcode، مع أدلة الاستخدام.',
    riskPolicy:
      'الإصدارات الافتراضية أو المثبّتة في المشاريع محمية. الأخرى للمراجعة فقط ما لم تكن درجة الثقة بعدم الاستخدام عالية (≥80)، وحتى حينها تبقى عالية المخاطر ولا تُحدَّد تلقائيًا. تثبيتات Xcode للعرض فقط.',
  },
  'app-leftovers': {
    name: 'بقايا التطبيقات',
    description: 'مجلدات في ‎~/Library يبدو أنها لتطبيقات لم تعد مثبّتة، ولكل منها درجة دليل.',
    riskPolicy:
      'عالية المخاطر دائمًا ولا تُحدَّد تلقائيًا. المؤهلة فقط ذات درجة الدليل العالية (≥80)؛ ولا يكفي تشابه الاسم وحده للوصول إليها. مجلدات Apple والمورّدين المشتركة والمجموعات مستبعدة.',
  },
  'device-backups': {
    name: 'نسخ الأجهزة الاحتياطية',
    description:
      'اختياري: نسخ iPhone/iPad الاحتياطية المحلية (للعرض فقط) وملفات البرامج الثابتة المنزّلة.',
    riskPolicy:
      'النسخ الاحتياطية محمية وللعرض فقط (لا يمكن تحديدها). ملفات البرامج الثابتة متوسطة المخاطر، بيانات شخصية، وتُنقل إلى سلة المهملات فقط.',
  },
  'large-files': {
    name: 'الوسائط والملفات الكبيرة',
    description:
      'اختياري: الفيديوهات والصور ولقطات الشاشة والتسجيلات والصوتيات والمستندات والأرشيفات والمثبّتات والملفات الكبيرة الأخرى في مواقع الوسائط التي تسمح بها.',
    riskPolicy:
      'بيانات شخصية: عالية المخاطر دائمًا، لا تُحدَّد تلقائيًا أو جماعيًا، وتُنقل إلى سلة المهملات فقط (الحذف النهائي مرفوض).',
  },
};

type ScannerLike = { id: string; name: string; description: string; riskPolicy: string };

/** Name, description and risk policy of a scanner in the active language. */
export function scannerText(s: ScannerLike): {
  name: string;
  description: string;
  riskPolicy: string;
} {
  const ar = currentLocale() === 'ar' ? SCANNER_TEXT_AR[s.id] : undefined;
  return ar ?? { name: s.name, description: s.description, riskPolicy: s.riskPolicy };
}
