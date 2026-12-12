'use strict';
// Query expansion. Values are English words skill descriptions tend to use.
// Phrases are matched first; word keys are matched after stemming.

const PHRASES = {
  'kaj korche na': 'bug fail debug', 'kaj kortese na': 'bug fail debug', 'kaj kore na': 'bug fail debug',
  'kaj korchena': 'bug fail debug', 'hocche na': 'bug fail debug', 'hoitese na': 'bug fail debug',
  'khuje ber': 'search find', 'dam koto': 'price pricing charge', 'koto taka': 'price pricing charge',
  'how much should i charge': 'price pricing', 'pull request': 'pr pull request diff', 'pitch deck': 'slide presentation',
  'screen reader': 'accessibility', 'play store': 'android submission store', 'app store': 'ios submission store',
  'red green': 'tdd', 'test first': 'tdd development', 'tests first': 'tdd development', 'unit test': 'tdd test', 'integration test': 'tdd test', 'new skill': 'skill creator', 'ad copy': 'copywriting ads marketing', 'sales copy': 'copywriting marketing', 'marketing copy': 'copywriting marketing', 'create a skill': 'skill creator', 'clean it up': 'refactor simplify', 'clean up': 'refactor simplify', 'find out why': 'debug diagnosis',
  'google search': 'seo search ranking', 'word document': 'docx word', 'landing page': 'landing web design',
  'social media': 'marketing campaign', 'business idea': 'business idea board', 'business plan': 'business plan',
};

const WORDS = {
  // Banglish (romanised Bangla)
  thik: 'fix', shomossha: 'problem bug', somossa: 'problem bug', somosya: 'problem bug', vul: 'bug error', bhul: 'bug error',
  bujhte: 'explain diagnosis', sundor: 'design ui polished', shundor: 'design ui polished', dhir: 'slow performance',
  taratari: 'fast performance', druto: 'fast performance', khuje: 'find search', khojo: 'find search', khuja: 'find search',
  onubad: 'translate translation', anubad: 'translate translation', translate: 'translation', bangla: 'language translate', dam: 'price pricing', khoroch: 'cost expense', hisab: 'spreadsheet calculate',
  protijogi: 'competitor', bebsha: 'business', bebosha: 'business', bikri: 'sale marketing', customer: 'customer buyer', kinbe: 'buyer buy',
  porikkha: 'test', porikha: 'test', nirapotta: 'security', nirapod: 'security', gobeshona: 'research', chobi: 'image', chhobi: 'image',
  lekha: 'copy text', upostapon: 'presentation', bigyapon: 'ads marketing', biggapon: 'ads marketing', prochar: 'marketing campaign',
  naam: 'name brand', chukti: 'contract document', cholche: 'run', chalao: 'run launch', chalaw: 'run launch',
  // English and mixed shorthand
  crash: 'bug debug', error: 'bug debug', hang: 'debug', broken: 'bug debug', fail: 'debug', failing: 'debug', bug: 'debug diagnosis',
  throw: 'bug debug', diagnose: 'debug diagnosis', debug: 'bug diagnosis', slow: 'optimise performance', laggy: 'performance slow',
  ui: 'design web frontend', homepage: 'landing web design', modern: 'design', beautiful: 'design polished', pretty: 'design polished', redesign: 'design ui',
  contrast: 'accessibility', keyboard: 'accessibility', a11y: 'accessibility', wcag: 'accessibility',
  vulnerability: 'security', xss: 'security', secret: 'security leaked', hack: 'security', injection: 'security',
  query: 'sql', postgre: 'sql postgres', postgres: 'sql', mysql: 'sql', db: 'database', column: 'schema migration', downtime: 'migration',
  msg: 'message', pr: 'pull request', excel: 'xlsx spreadsheet', spreadsheet: 'xlsx excel', csv: 'xlsx spreadsheet',
  word: 'docx', ppt: 'pptx presentation', powerpoint: 'pptx', presentation: 'pptx slide', slide: 'pptx presentation', deck: 'pptx slide',
  graph: 'chart', plot: 'chart graph', diagram: 'chart diagram', vps: 'server deploy linux', host: 'deploy server', ssl: 'deploy certificate', hosting: 'deploy server',
  sitemap: 'seo', ranking: 'seo', scrape: 'scraping extract website', crawl: 'scraping crawler', screenshot: 'browser',
  readme: 'documentation docs', documentation: 'docs reference', docs: 'documentation', ad: 'ads marketing copy', email: 'email campaign',
  charge: 'price pricing', price: 'pricing', cost: 'pricing cost', competitor: 'market positioning', rival: 'competitor',
  duplicate: 'duplication refactor', cleanup: 'refactor', refactor: 'restructure simplify', localise: 'translate', localize: 'translate',
  apple: 'ios app store', reject: 'rejection', rejected: 'rejection submission', apk: 'android release', aab: 'android release', compose: 'docker',
  cite: 'research cited', source: 'research', golden: 'flutter golden', pipeline: 'ci', workflow: 'ci',
  endpoint: 'api', logo: 'brand logo', profit: 'margin cfo', qa: 'test quality', animation: 'motion animation',
};

// Too common to pick a skill on their own.
const GENERIC = new Set(('write create make build fix check add use run code app file project help need want new update change work set get show page data '
  + 'system tool user text read edit test image name product website site web find search open task agent support good look '
  + 'problem fast copy explain buy calculate language message start plan document move type size line step time function return push pull branch first phase first day form button screen claude ai model ask full name link real device session connect chat instruction access turn report proper level team launch run theme mode computer google usage limit speak mobile server draft word length student section board import engineer plugin').split(' '));

const STOP = new Set(('a an the is are was were be been to for with and or in of that it on at by from this these those will can could should would when as if but not no all any '
  + 'your you my me i we our us its do does did have has had so then than there here what which who whom how why some just please also into out up down over only more most very too '
  + 'one two ten before after about let lets go okay ok yes yeah hi hello hey thank thanks really am until while using used uses '
  + 'sometimes morning afternoon evening night today tomorrow '
  + 'ta ti er e ke te ei oi ki kina to na hae ha ar o r ami amar tumi tomar apni apnar amader diye dao daw koro korbo korte kore kora korben korsi korchi hobe hoy holo hoye theke jonno jonne '
  + 'sob shob ekta ekti gula gulo dekho dekhao dekhte likho likhe likhte lekho banao banaw banate ber moto kivabe kibhabe keno kothay ache achhe ase nai lagbe lagao parchi pari parbo '
  + 'eta seta oita sei tai jodi tahole ekhon pore age bolo bolte dhonnobad bhai vai ashche asche upore kemon acho suru shuru jao jabo aaj aj other another rakhbo rakhar anbo').split(/\s+/));

module.exports = { PHRASES, WORDS, GENERIC, STOP };
